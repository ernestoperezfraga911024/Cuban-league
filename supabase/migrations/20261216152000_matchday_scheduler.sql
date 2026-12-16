-- All timestamps and award boundaries come from the league, never a browser.
begin;
create or replace function public.matchday_phase(s public.matchday_stats)
returns text language sql stable security definer set search_path='' as $$
 select case when not s.published then null when s.has_postponed_matches is false then 'closed'
 else (select w.phase from private.matchday_watch w
 join private.matchday_write_state v on v.season=s.season and v.matchday=w.day and v.write_revision=w.revision
 join private.league_backup_state b on b.state_key='league' and b.restore_generation=w.generation
 where s.season='2026/27' and s.matchday=w.day and w.phase in ('playing','verifying','postponed','advanced')) end
$$;
revoke all on function public.matchday_phase(public.matchday_stats) from public;
grant execute on function public.matchday_phase(public.matchday_stats) to anon,authenticated,service_role;

create function private.process_matchday_reports(p_days integer[],p_data jsonb) returns jsonb
 language plpgsql security invoker set search_path='' as $$
declare
 local_time timestamp:=now() at time zone 'America/New_York';
 today date:=local_time::date;
 evening timestamptz:=((today+case when local_time::time>=time '18:30' then 1 else 0 end)+time '18:30') at time zone 'America/New_York';
 report jsonb; games jsonb; w private.matchday_watch; done integer; last_game date;
 selected int:=(p_data->>'day')::int; capture jsonb:=p_data->'capture';
 stamp text; closing boolean; progress text; stage text:='idle'; changed boolean:=false;
 received boolean:=false; receipt jsonb; new_time timestamptz; month_cut boolean;
begin
 if not exists (select from private.matchday_settings where enabled for share)
   or today>date '2027-06-30' then raise exception 'matchday_disabled';end if;
 if jsonb_typeof(p_data->'reports') is distinct from 'array' or cardinality(p_days) not between 1 and 22
   or (select array_agg((r->>'day')::int order by (r->>'day')::int) from jsonb_array_elements(p_data->'reports') r)
    is distinct from (select array_agg(n order by n) from unnest(p_days) n)
   or (select count(distinct n) from unnest(p_days) n) <> cardinality(p_days)
 then raise exception 'invalid_round_plan';end if;
 for report in select value from jsonb_array_elements(p_data->'reports') loop
  select * into strict w from private.matchday_watch where day=(report->>'day')::int for update;
  if w.phase='closed' then raise exception 'round_already_closed';end if;
  progress:=report->>'phase';
  if progress='retry' then
   update private.matchday_watch set next_at=now()+case when failures<4 then interval '30 minutes' else interval '3 hours' end,
    last_error='calendar_incomplete',failures=failures+1,last_checked=now(),candidate=null,candidate_at=null where day=w.day;
   continue;
  end if;
  games:=report->'games';
  if jsonb_typeof(games) is distinct from 'array' or jsonb_array_length(games)<>10
    or (select count(distinct team) from jsonb_array_elements(games) g
        cross join lateral (values(nullif(g->>'home','')),(nullif(g->>'away',''))) clubs(team))<>20
    or exists(select from jsonb_array_elements(games) g
       where coalesce(g->>'status','') not in ('finished','scheduled','postponed')
       or (g->>'status'='finished' and (g->>'kickoff' is null or (g->>'kickoff')::timestamptz>now()))
       or (g->>'status'='scheduled' and ((g->>'kickoff')::timestamptz at time zone 'America/New_York')::date<=today))
   then raise exception 'matchday_bad_fixtures';end if;
  select count(*), max(((g->>'kickoff')::timestamptz at time zone 'America/New_York')::date)
   into done,last_game from jsonb_array_elements(games) g where g->>'status'='finished';
  if done<w.played or progress is null or (done=10 and progress<>'verifying')
    or (done between 1 and 9 and progress not in ('playing','postponed','advanced'))
    or (done=0 and progress<>'waiting') then raise exception 'matchday_phase_mismatch'; end if;
  if selected is distinct from w.day then
   -- A single browser reads one complete round per run. Leave a second
   -- changed round queued for the following dispatch, not the following week.
   update private.matchday_watch set last_checked=now(),fixtures=games,failures=0,last_error=null,
     next_at=case when done>played or phase<>progress or done=10 then now()+interval '5 minutes' else evening end
    where day=w.day;
   continue;
  end if;
  received:=true;
  closing:=coalesce((report->>'final')::boolean,false);
  if done=0 or jsonb_typeof(capture) is distinct from 'object' or coalesce(capture->>'digest','')!~'^[0-9a-f]{64}$'
   or (capture#>>'{rows,0,has_postponed_matches}')::boolean is distinct from (not closing)
   or (capture#>>'{playerGoals,matchday}')::integer is distinct from w.day
   then raise exception 'invalid_matchday_capture';end if;
  stamp:=encode(sha256(convert_to((capture-'digest')::text||':'||(capture->>'digest')||':'||games::text,'UTF8')),'hex');
  if closing then
   if done<>10 or w.played<>10 or w.phase<>'verifying' or w.confirmed_on is null
    or greatest(last_game,w.confirmed_on)>=today or local_time::time<time '06:30'
    or capture->>'pending' is distinct from '0' or jsonb_typeof(capture->'officialXi') is distinct from 'object'
    then raise exception 'closure_not_due';end if;
   if w.candidate is distinct from stamp or w.candidate_at is null or w.candidate_at<now()-interval '3 hours'
       or (w.candidate_at at time zone 'America/New_York')::date<>today then
    update private.matchday_watch set candidate=stamp,candidate_at=now(),next_at=now()+interval '30 minutes',
      last_checked=now(),failures=0,last_error=null where day=w.day;
    stage:='confirming';continue;
   end if;
   if w.candidate_at>now()-interval '30 minutes' then
    update private.matchday_watch set next_at=w.candidate_at+interval '30 minutes' where day=w.day;
    stage:='confirming';continue;
   end if;
   progress:='closed'; new_time:='infinity'::timestamptz;
  else
   if w.confirmed_on is not null or (done=w.played and progress=w.phase) then raise exception 'stale_provisional';end if;
   new_time:=case when done=10 then ((today+1)+time '06:30') at time zone 'America/New_York' else evening end;
  end if;
  month_cut:=closing and w.day in(17,22,26,29,33,38);
  -- Manual saves, undo and restore rotate a version even when totals stay the same.
  receipt:=private.publish_automatic_matchday(w.day,capture,w.nominal,month_cut,closing and w.day=17,w.generation,w.revision);
  update private.matchday_watch set played=done,phase=progress,digest=stamp,fixtures=games,
    confirmed_on=case when done=10 then coalesce(confirmed_on,today) end, candidate=null,candidate_at=null,
    next_at=new_time,last_checked=now(),failures=0,last_error=null,revision=(receipt->>'writeRevision')::uuid where day=w.day;
  stage:=progress;changed:=true;
 end loop;
 if received is distinct from (selected is not null) then raise exception 'wrong_matchday';end if;
 return jsonb_build_object('status',stage,'published',changed,'day',selected);
end $$;
revoke all on function private.process_matchday_reports(integer[],jsonb) from public,anon,authenticated,service_role;

-- Disabled until both the complete and partial live pilots match the manual imports.
create function private.activate_matchdays() returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if (select count(*) from (select distinct on(test_day) * from private.matchday_jobs
     where test_day in(16,23) order by test_day,requested_at desc,completed_at desc) latest
     where error_code is null and outcome->>'matched'='true'
     and completed_at>now()-interval '48 hours')<>2 then raise exception 'pilot_required';end if;
 if (select count(*) from private.matchday_watch)<>22 or exists(select from private.matchday_settings where enabled)
   then raise exception 'activation_unavailable';end if;
 update private.matchday_settings set enabled=true where singleton;
 return true;
end $$;
revoke all on function private.activate_matchdays() from public,anon,authenticated,service_role;
select cron.schedule('cuban-league-matchdays-2627','*/5 * * * *','select private.request_matchday();');
notify pgrst,'reload schema';
commit;
