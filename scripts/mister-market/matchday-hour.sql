-- Additive installation for Primera. Activate after the compatible reader is on main.
-- No participant data, calendar edits, or changes to the existing evening cron.
create table private.matchday_clocks (
  generation uuid not null,
  day int not null check(day between 17 and 38),
  home text not null, away text not null, kickoff timestamptz not null,
  request_id bigint, checked_at timestamptz, next_check timestamptz not null default now(),
  ended_at timestamptz, observed boolean not null default false, published_at timestamptz,
  primary key(generation,day,home,away,kickoff),
  check(ended_at is null or ended_at>=kickoff),
  check(published_at is null or (ended_at is not null and published_at>=ended_at+interval '1 hour'))
);
alter table private.matchday_clocks enable row level security;
revoke all on private.matchday_clocks from public,anon,authenticated;

-- Canonical LaLiga match slugs, distinct from team slugs for four clubs.
create function private.matchday_slug(h text,a text,d int) returns text
language sql immutable strict set search_path='' as $$
 with clubs(id,slug) as (values
 ('athletic-club','athletic-club'),('atletico-madrid','atletico-de-madrid'),
 ('fc-barcelona','fc-barcelona'),('real-betis','real-betis'),('celta-vigo','rc-celta'),
 ('elche','elche-cf'),('espanyol','rcd-espanyol-de-barcelona'),('getafe','getafe-cf'),
 ('levante','levante-ud'),('malaga','malaga-cf'),('osasuna','ca-osasuna'),
 ('rayo-vallecano','rayo-vallecano'),('real-madrid','real-madrid'),
 ('real-sociedad','real-sociedad'),('sevilla','sevilla-fc'),('valencia','valencia-cf'),
 ('villarreal','villarreal-cf'),('alaves','deportivo-alaves'),
 ('deportivo-la-coruna','rc-deportivo'),('racing-santander','r-racing-club'))
 select 'temporada-2026-2027-laliga-ea-sports-'||x.slug||'-'||y.slug||'-'||d
 from clubs x,clubs y where x.id=h and y.id=a and h<>a and d between 17 and 38
$$;
revoke all on function private.matchday_slug(text,text,int) from public,anon,authenticated;

-- Read the official final whistle, never an inferred match length or the last goal.
create function private.matchday_stop(html text,slug text,d int,ko timestamptz,seen timestamptz)
returns timestamptz language plpgsql immutable strict set search_path='' as $$
declare page jsonb; m jsonb; fragment text; stop_at timestamptz;
begin
 if octet_length(html)>4500000 or strpos(html,'id="__NEXT_DATA__"')=0 then return null;end if;
 fragment:=split_part(split_part(html,'id="__NEXT_DATA__"',2),'</script>',1);
 page:=substr(fragment,strpos(fragment,'>')+1)::jsonb#>'{props,pageProps}';
 m:=page->'match';
 if (page->>'statusCode'='200' and m->>'slug'=slug and m#>>'{subscription,slug}'='laliga-easports-2026'
     and m#>>'{gameweek,week}'=d::text and (m->>'time')::timestamptz=ko
     and m->>'status'='FullTime' and m->>'home_score' ~ '^[0-9]+$' and m->>'away_score' ~ '^[0-9]+$') is not true
 then return null;end if;
 stop_at:=(m#>>'{period_started,SecondHalf,stop}')::timestamptz;
 if stop_at>=ko and stop_at<=seen and stop_at<=ko+interval '8 hours' then return stop_at;end if;
 -- If FullTime is explicit but the source omits the stop, start the hour at observation.
 if stop_at is null and ko<=seen then return seen;end if;
 return null;
exception when data_exception then return null;
end $$;
revoke all on function private.matchday_stop(text,text,int,timestamptz,timestamptz) from public,anon,authenticated;

create view private.matchday_windows with (security_invoker=true) as
 select w.day,w.generation,w.phase,w.failures,w.next_at,g.home,g.away,g.kickoff,g.status,
   c.request_id,c.checked_at,c.next_check,c.ended_at,c.observed,c.ended_at+interval '1 hour' as due,c.published_at
 from private.matchday_watch w
 cross join lateral jsonb_to_recordset(w.fixtures) g(home text,away text,kickoff timestamptz,status text)
 left join private.matchday_clocks c on c.day=w.day and c.generation=w.generation
   and c.home=g.home and c.away=g.away and c.kickoff=g.kickoff
 where w.phase<>'closed' and g.kickoff is not null;
revoke all on private.matchday_windows from public,anon,authenticated;

create function private.matchday_eligible(d int,at_time timestamptz) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('home',home,'away',away,'kickoff',kickoff) order by kickoff,home),'[]')
 from private.matchday_windows where day=d and (status='finished' or (status<>'postponed' and due<=at_time))
$$;
revoke all on function private.matchday_eligible(int,timestamptz) from public,anon,authenticated;

-- A calendar and an authenticated import are separate. Only matches near their end
-- generate public GETs. A single job can cover several clocks at once.
create function private.matchday_clock_tick() returns text language plpgsql set search_path='' as $$
declare x record; t timestamptz:=now(); slug text; response net._http_response; stop_at timestamptz; req bigint;
begin
 if not pg_try_advisory_xact_lock(649733,262718) then return 'busy';end if;
 if t>='2027-07-01T00:00Z'::timestamptz or not exists(select from private.matchday_settings where enabled)
    then return 'off';end if;
 for x in select * from private.matchday_windows where status in ('live','scheduled','cooling')
   and kickoff<=t-interval '95 minutes' and kickoff>=t-interval '2 days'
   and (ended_at is null or (observed and due>t)) and coalesce(next_check,t)<=t
   order by kickoff,home limit 12 loop
   slug:=private.matchday_slug(x.home,x.away,x.day);
   if slug is null then continue;end if;
   stop_at:=null;
   if x.request_id is not null then
     select * into response from net._http_response where id=x.request_id;
     if not found and x.checked_at>t-interval '3 minutes' then continue;end if;
     if response.status_code=200 and not coalesce(response.timed_out,false) then
       stop_at:=private.matchday_stop(response.content,slug,x.day,x.kickoff,response.created);
     end if;
   end if;
   if stop_at is not null then
     update private.matchday_clocks set ended_at=least(ended_at,stop_at),observed=stop_at=response.created,
       request_id=null, next_check='infinity'
     where generation=x.generation and day=x.day and home=x.home and away=x.away and kickoff=x.kickoff;
     continue;
   end if;
   -- Space out unfinished matches and failed responses. No HTTP while a prior read is pending.
   if x.request_id is not null then
     update private.matchday_clocks set request_id=null,
      next_check=t+case when t>x.kickoff+interval '4 hours' then interval '30 minutes'
                         when t>x.kickoff+interval '155 minutes' then interval '10 minutes'
                         else interval '2 minutes' end
     where generation=x.generation and day=x.day and home=x.home and away=x.away and kickoff=x.kickoff;
     continue;
   end if;
   select net.http_get(url:='https://www.laliga.com/partido/'||slug,
     headers:='{"Accept-Language":"es-ES","Cache-Control":"no-cache"}'::jsonb,timeout_milliseconds:=14000) into req;
   insert into private.matchday_clocks (generation,day,home,away,kickoff,request_id,checked_at,next_check)
     values (x.generation,x.day,x.home,x.away,x.kickoff,req,t,t+interval '45 seconds')
     on conflict(generation,day,home,away,kickoff) do update
       set request_id=excluded.request_id,checked_at=t,next_check=excluded.next_check;
 end loop;
 -- Match the existing lease, job guard, backoff, manual-write and restore checks.
 if exists(select from private.matchday_windows where due<=t and published_at is null
    and status not in ('finished','postponed') and (failures=0 or next_at<=t)) then
   update private.matchday_watch w set next_at=t where w.next_at>t and w.failures=0 and w.day in
     (select day from private.matchday_windows where due<=t and published_at is null and status not in ('finished','postponed'));
   return private.request_matchday();
 end if;
 return 'watching';
end $$;
revoke all on function private.matchday_clock_tick() from public,anon,authenticated;

create function private.matchday_review_due(w private.matchday_watch,at_time timestamptz) returns boolean
language sql stable set search_path='' as $$
 select exists(select from private.matchday_windows x where x.day=w.day and x.status='finished'
      and (x.kickoff at time zone 'America/New_York')::date=(at_time at time zone 'America/New_York')::date)
    and at_time>=cut and (w.last_checked is null or w.last_checked<cut) and
    (w.confirmed_on is null or w.confirmed_on=(at_time at time zone 'America/New_York')::date)
 from (select (((at_time at time zone 'America/New_York')::date+cl_monitor.day_rule('time')::time)
     at time zone 'America/New_York') as cut) v
$$;
revoke all on function private.matchday_review_due(private.matchday_watch,timestamptz) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION mister_market.worker_core(p_action text, p_run text, p_sha text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare job private.matchday_jobs; result jsonb; target jsonb; packet jsonb; err text; state text; failed_day integer;
begin
 if not (p_data ? 'matchJob') then
  if p_action<>'begin' and exists(select from private.matchday_jobs where run_id=p_run) then raise exception 'wrong_job';end if;
  return mister_market.worker_before_matchdays(p_action,p_run,p_sha,p_data);
 end if;
 select * into job from private.matchday_jobs where id=(p_data->>'matchJob')::uuid for update;
 if job.id is null or job.completed_at is not null then raise exception 'invalid_matchday_job';end if;
 if p_action='begin' then
  if p_data->>'event' is distinct from 'workflow_dispatch' or job.started_at is not null or job.requested_at<now()-interval '30 minutes'
     or p_data->>'mode' is distinct from (case when job.test_day is null then 'sync' else 'test' end)
     or (job.test_day is null and not exists(select from private.matchday_settings where enabled))
  then raise exception 'invalid_matchday_dispatch';end if;
  packet:=mister_market.worker_market_only('begin',p_run,p_sha,'{"mode":"test"}'::jsonb);
  if (packet->>'skipped')::boolean then return packet;end if;
  update private.matchday_jobs set run_id=p_run,sha=p_sha,started_at=now() where id=job.id;
  select jsonb_agg(jsonb_build_object('day',d.day,'phase',w.phase,'played',coalesce(w.played,0),'confirmedOn',w.confirmed_on)
    || case when job.test_day is null then jsonb_build_object(
      'eligible',private.matchday_eligible(d.day,now()),
      'review',private.matchday_review_due(w,now()))
      else '{}'::jsonb end order by d.i)
   into target from unnest(job.days) with ordinality d(day,i) left join private.matchday_watch w on w.day=d.day;
  return (packet-'archive'-'expectedRevision')||jsonb_build_object('targets',target,'test',job.test_day is not null,'at',now(),
    'managers',(select payload->'managers' from public.mister_market_public where visible and league_id='649733' and season='2026-27'));
 end if;
 if job.run_id is distinct from p_run or job.sha is distinct from p_sha or job.started_at is null or
    not exists(select from mister_market.worker_config where singleton and active_run=p_run and lease_until>now() for update)
    or not exists(select from mister_market.worker_runs where run_id=p_run and sha=p_sha and status='running' and mode='test')
 then raise exception 'stale_matchday_worker';end if;
 if p_action='fail' then
   err:=case when p_data->>'code' ~ '^[a-z_]{1,80}$' then p_data->>'code' else 'capture_failed' end;
   result:=jsonb_build_object('failed',true);
   if job.test_day is null then
    -- A calendar/transport failure before selection still affects the whole
    -- batch. A selected day must be an integer in this server-issued ticket.
    if p_data->>'day' is not null then
      select d into failed_day from unnest(job.days) d
        where jsonb_typeof(p_data->'day')='number' and d::text=p_data->>'day';
      if failed_day is null then raise exception 'invalid_matchday_failure_day';end if;
    end if;
    update private.matchday_watch set next_at=now()+case when failures<3 then make_interval(mins=>cl_monitor.day_rule('retry')::integer) else interval '3 hours' end,
      failures=failures+1,last_error=err,candidate_at=null,candidate=null
      where day=any(job.days) and phase<>'closed' and (failed_day is null or day=failed_day);
   end if;
 elsif p_action='finish' and job.test_day is not null then
   if p_data->>'day' is distinct from job.test_day::text then raise exception 'pilot_day_mismatch';end if;
   result:=private.compare_matchday_capture(job.test_day,p_data->'capture');
   if (result->>'matched') is distinct from 'true' then err:='pilot_mismatch';end if;
 elsif p_action='finish' and job.test_day is null and exists(select from private.matchday_settings where enabled) then
   result:=private.process_matchday_reports(job.days,p_data);
 else raise exception 'matchday_disabled';end if;
 state:=case when err is not null then 'failed' else 'tested' end;
 update private.matchday_jobs set outcome=result,completed_at=now(),error_code=err where id=job.id;
 update mister_market.worker_runs set completed_at=now(),status=state,error_code=err,
   metrics=jsonb_build_object('methodology','matchday-v2','aiCalls',0,'outcome',result) where run_id=p_run;
 update mister_market.worker_config set active_run=null,lease_until=null where singleton;
 return result;
end $function$
;

CREATE OR REPLACE FUNCTION private.process_matchday_without_actions(p_days integer[], p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 local_time timestamp:=now() at time zone 'America/New_York';
 today date:=local_time::date;
 evening timestamptz:=cl_monitor.next_review(local_time);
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
   update private.matchday_watch set next_at=now()+case when failures<4 then make_interval(mins=>cl_monitor.day_rule('retry')::integer) else interval '3 hours' end,
    last_error='calendar_incomplete',failures=failures+1,last_checked=now(),candidate=null,candidate_at=null where day=w.day;
   continue;
  end if;
  games:=report->'games';
  if jsonb_typeof(games) is distinct from 'array' or jsonb_array_length(games)<>10
    or (select count(distinct team) from jsonb_array_elements(games) g
        cross join lateral (values(nullif(g->>'home','')),(nullif(g->>'away',''))) clubs(team))<>20
    or exists(select from jsonb_array_elements(games) g
       where coalesce(g->>'status','') not in ('finished','scheduled','postponed','live','cooling')
       or (g->>'status' in ('finished','live','cooling') and (g->>'kickoff' is null or (g->>'kickoff')::timestamptz>now()))
       or (g->>'status'='scheduled' and (g->>'kickoff')::timestamptz<=now()))
   then raise exception 'matchday_bad_fixtures';end if;
  -- Verify the exact fixture independently of the reader. Do not accept a
  -- future, live, moved or newly completed match as an eligible game.
  if exists(select from jsonb_array_elements(games) g where g->>'status'='finished' and not exists(
    select from private.matchday_windows x where x.day=w.day and x.home=g->>'home' and x.away=g->>'away'
      and x.kickoff=(g->>'kickoff')::timestamptz and (x.status='finished' or (x.status<>'postponed' and x.due<=now()))))
    then raise exception 'matchday_before_hour';end if;
  -- A full-time report is a conservative fallback when the individual page is unavailable.
  insert into private.matchday_clocks(generation,day,home,away,kickoff,ended_at,observed)
  select w.generation,w.day,g->>'home',g->>'away',(g->>'kickoff')::timestamptz,now(),true
    from jsonb_array_elements(games) g where g->>'status'='cooling'
  on conflict(generation,day,home,away,kickoff) do update set ended_at=excluded.ended_at,observed=true
    where private.matchday_clocks.ended_at is null;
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
   if (w.confirmed_on is not null and w.confirmed_on<>today)
      or (done=w.played and progress=w.phase and not private.matchday_review_due(w,now()))
      then raise exception 'stale_provisional';end if;
   new_time:=case when done=10 then least(evening,((today+1)+time '06:30') at time zone 'America/New_York') else evening end;
   -- The evening safety check also runs after all ten provisional scores are in.
   -- Identical readings must not generate a new publication or duplicate awards.
   if done=w.played and progress=w.phase and w.digest=stamp then
     update private.matchday_watch set next_at=new_time,last_checked=now(),failures=0,last_error=null where day=w.day;
     stage:='unchanged';continue;
   end if;
   if exists(select from jsonb_array_elements(capture->'rows') r
      cross join lateral jsonb_array_elements(r->'lineup') slot
      where slot->>'player_id' not like 'empty-slot-%' and not exists(
        select from jsonb_array_elements(games) g where g->>'status'='finished'
          and slot->>'club_id' in (g->>'home',g->>'away'))
      and ((slot->>'displayed_points')::numeric<>0 or (capture#>'{playerGoals,players}') ? (slot->>'player_id')))
     then raise exception 'matchday_unfinished_points';end if;
  end if;
  month_cut:=closing and w.day in(17,22,26,29,33,38);
  -- Manual saves, undo and restore rotate a version even when totals stay the same.
  receipt:=private.publish_automatic_matchday(w.day,capture,w.nominal,month_cut,closing and w.day=17,w.generation,w.revision);
  update private.matchday_watch set played=done,phase=progress,digest=stamp,fixtures=games,
    confirmed_on=case when done=10 then coalesce(confirmed_on,today) end, candidate=null,candidate_at=null,
    next_at=new_time,last_checked=now(),failures=0,last_error=null,revision=(receipt->>'writeRevision')::uuid where day=w.day;
  update private.matchday_clocks c set published_at=now()
   from jsonb_to_recordset(games) g(home text,away text,kickoff timestamptz,status text)
   where g.status='finished' and c.generation=w.generation and c.day=w.day and c.home=g.home and c.away=g.away
     and c.kickoff=g.kickoff and c.ended_at<=now()-interval '1 hour' and c.published_at is null;
  stage:=progress;changed:=true;
 end loop;
 if received is distinct from (selected is not null) then raise exception 'wrong_matchday';end if;
 return jsonb_build_object('status',stage,'published',changed,'day',selected);
end $function$
;

create function cl_monitor.matchday_clocks() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
   'active',coalesce((select enabled from private.matchday_settings where singleton),false)
     and exists(select from cron.job where jobname='cuban-league-postmatch-2627' and active),
   'games',coalesce((select jsonb_agg(jsonb_build_array(day,home,away,extract(epoch from kickoff)::bigint,
       status,extract(epoch from ended_at)::bigint,extract(epoch from due)::bigint,
       extract(epoch from published_at)::bigint,coalesce(observed,false))
       order by kickoff,home)
     from private.matchday_windows where kickoff between now()-interval '5 days' and now()+interval '7 days'),'[]'::jsonb))
$$;
revoke all on function cl_monitor.matchday_clocks() from public,anon,authenticated;
CREATE OR REPLACE FUNCTION cl_monitor.overview_v4()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare base jsonb; ext jsonb; actions jsonb;
begin
 if auth.uid() is not null then raise insufficient_privilege;end if;
 base:=cl_monitor.read_aggregate();
 select v.extra into ext from (
with config as (select now()-interval '91 days' since),
events as (
 select 'market' k,scheduled_for ts,started_at a,completed_at b,status::text state,0 n,0 m from mister_market.scheduler_slots,config where mode='sync' and scheduled_for between since and now()
 union all select 'line',scheduled_for,first_recorded_at,updated_at,status::text,coalesce((report#>>'{flows,forecasts,published}')::int,0),coalesce((report#>>'{flows,forecasts,expected}')::int,0) from automation_ops.run_log,config where scheduled_for between since and now() and report->'flows' ?|array['forecasts','health']
 union all select backup_kind::text,created_at,null,created_at,'saved',1,0 from private.league_backups,config where created_at>=since and backup_kind in ('daily','weekly')
 union all select 'points',d.start_time,d.start_time,d.end_time,d.status::text,coalesce((select sum(jsonb_array_length(profiles::jsonb))::int from private.director_point_reads where kind='scores' and completed_at between d.start_time and d.start_time+interval '20 minutes'),0),0 from cron.job_run_details d join cron.job j using(jobid),config where j.jobname='cuban-league-director-scorecards' and d.start_time>=since
 union all select 'day',requested_at,started_at,completed_at,case when error_code is not null then 'failed' when outcome->>'published'='true' then 'published' else coalesce(outcome->>'status','running') end,coalesce((outcome->>'day')::int,0),0 from private.matchday_jobs,config where test_day is null and requested_at>=since
 union all select 'lock',requested_at,started_at,finished_at,case when dry then 'test' when saved>0 then 'saved' when finished_at is null then 'running' else 'empty' end,coalesce(saved,0),day from private.director_lock_jobs,config where requested_at>=since
 union all select 'xi',kickoff_at,null,max(verified_at),'evaluated',count(*)::int,matchday from public.forecast_history_public,config where season='2026-27' and visible and status='evaluated' and verified_at>=since group by kickoff_at,matchday
),
health as (
 select (report#>>'{flows,health,status}') as state,scheduled_for, regexp_match(report->>'checks','([0-9]{1,4})/([0-9]{1,4}) jugadores') pair
 from automation_ops.run_log where scheduled_for between now()-interval '7 days' and now()
 and report#>>'{flows,health,status}' in ('completed','partial','failed','blocked','running','published')
 order by scheduled_for desc limit 1
)
select jsonb_build_object(
 'history',(select coalesce(jsonb_agg(jsonb_build_array(k,extract(epoch from ts)::bigint,extract(epoch from a)::bigint,extract(epoch from b)::bigint,state,n,m) order by ts desc),'[]'::jsonb) from events where ts is not null),
 'forecasts',(select coalesce(jsonb_agg(jsonb_build_array(round_no,total)), '[]') from (select (payload->>'matchday')::int round_no, count(distinct team) total from public.forecast_season_public where status='published' and payload->>'season'='2026-27' and jsonb_array_length(payload->'players')=11 and payload->>'matchday' ~ '^[0-9]{1,2}$' group by 1)x),
 'health',(select jsonb_build_array(state,extract(epoch from scheduled_for)::bigint,pair[1]::integer,pair[2]::integer) from health),
 'manual',(select jsonb_build_array(count(*),extract(epoch from max(created_at))::bigint) from private.league_backups where backup_kind='manual')
) as extra
 ) v;
 select coalesce(jsonb_agg(jsonb_build_array(c.action,extract(epoch from c.stamp)::bigint,c.outcome,
 case when r.timed_out or r.error_msg is not null then 0 else r.status_code end) order by c.stamp desc),'[]'::jsonb)
 into actions from (select action,stamp,outcome,job from cl_monitor.panel_commands order by stamp desc limit 16)c
 left join net._http_response r on r.id=c.job;
 begin
   ext:=ext || jsonb_build_object('actionLog',cl_monitor.action_summary());
 exception when others then
   raise warning 'action summary unavailable (%)',sqlstate;
 end;
 begin
   ext:=ext || jsonb_build_object('matchClock',cl_monitor.matchday_clocks());
 exception when others then
   raise warning 'matchday clocks unavailable (%)',sqlstate;
 end;
 return base || ext || jsonb_build_object('commands',actions);
end;$function$
;

select cron.schedule('cuban-league-postmatch-2627','* * * * *','select private.matchday_clock_tick();');
