-- Independent, pre-kickoff snapshot. No updates to daily reports, points or trials.
create table public.director_last_xi (
  day integer not null check(day between 17 and 38),
  kickoff timestamptz not null,
  participant_id integer not null check(participant_id between 1 and 19),
  frozen_at timestamptz not null check(frozen_at<kickoff),
  daily jsonb not null,
  primary key(day,kickoff,participant_id)
);
alter table public.director_last_xi enable row level security;
revoke all on public.director_last_xi from public,anon,authenticated,service_role;
grant select on public.director_last_xi to anon,authenticated;
create policy league_after_lock on public.director_last_xi for select to anon,authenticated using(
  participant_id between 2 and 19 and kickoff<=now() and exists(
    select from public.director_league_sports s, jsonb_array_elements(s.calendar) c
    where s.season='2026-27' and (c->>'day')::int=director_last_xi.day
      and (c->>'kickoff')::timestamptz=director_last_xi.kickoff));
create policy owner_after_lock on public.director_last_xi for select to authenticated using(
  participant_id=1 and kickoff<=now() and exists(
    select from private.director_calendar c where c.day=director_last_xi.day and c.kickoff=director_last_xi.kickoff));

create table private.director_lock_jobs (
  id uuid primary key default gen_random_uuid(),
  day int not null, kickoff timestamptz not null, dry boolean not null,
  requested_at timestamptz not null, request_id bigint, started_at timestamptz,
  digest text, finished_at timestamptz, saved int
);
revoke all on private.director_lock_jobs from public,anon,authenticated,service_role;

-- Only send sports data. Order arrays deterministically for a second check at commit.
create function private.director_lock_inputs(j int,k timestamptz) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'market',jsonb_build_object('season',m.payload->'season','capturedAt',m.payload->'capturedAt',
      'managers',m.payload->'managers','players',(select jsonb_agg(p-array['photo','clause'] order by i)
        from jsonb_array_elements(m.payload->'players') with ordinality a(p,i))),
    'calendar',s.calendar,'scoring',s.scoring,
    'rows',(select jsonb_agg(jsonb_build_object('participant_name',r.participant_name,'matchday',r.matchday,
      'lineup',(select jsonb_agg(jsonb_build_object('position',p->'position','player_id',p->'player_id',
          'player_name',case when lower(trim(p->>'player_name'))='posición vacía' then 'posición vacía' end) order by i)
        from jsonb_array_elements(r.lineup) with ordinality a(p,i))) order by r.matchday,r.participant_name)
      from public.matchday_stats r where r.season='2026/27' and r.published and r.matchday<j
        and not coalesce(r.has_postponed_matches,false) and not coalesce(r.negative_balance_no_score,false)
        and jsonb_typeof(r.lineup)='array'),
    'forecasts',(select jsonb_agg(jsonb_build_object('team',f.team,'status',f.status,
      'matchday',f.payload->'matchday','season',f.payload->'season','home',f.payload->'home',
      'away',f.payload->'away','kickoff_at',f.payload->'kickoff_at','players',f.payload->'players',
      'candidates',f.payload->'candidates') order by f.team)
      from public.forecast_season_public f where f.status='published'),
    'health',coalesce((select jsonb_agg(jsonb_build_object('team',h.team,'player_id',h.player_id,
      'matchday',h.payload->'matchday','season',h.payload->'season','status',h.payload->'status')
      order by h.team,h.player_id) from public.forecast_health_public h),'[]'),
    'past',coalesce((select jsonb_agg(to_jsonb(g) order by g.kickoff_at desc,g.team)
      from (select matchday,team,home,away,kickoff_at,status,official_starters
        from public.forecast_history_public where season='2026-27' and visible and status='evaluated'
        order by kickoff_at desc,team limit 120) g),'[]'),
    'daily',(select to_jsonb(d) from public.director_daily d where d.season='2026-27' and d.day=j and d.kickoff=k),
    'preview',(select jsonb_build_object('stage',48,'day',j,'kickoff',k,'createdAt',r.created_at,
      'status',r.report->'status','version',r.report->'version','marketAt',r.report->'marketAt',
      'model',r.report->'model','pick',r.report->'pick') from private.director_reports r
      where r.day=j and r.kickoff=k and r.stage=48))
  from public.mister_market_public m cross join public.director_league_sports s
  where m.league_id='649733' and m.season='2026-27' and m.visible and s.season=m.season
    and exists(select from private.director_calendar c where c.day=j and c.kickoff=k)
    and exists(select from jsonb_array_elements(s.calendar) c
      where (c->>'day')::int=j and (c->>'kickoff')::timestamptz=k)
    and not exists(select from public.matchday_stats r where r.season='2026/27' and r.matchday=j and r.published)
$$;
revoke all on function private.director_lock_inputs(int,timestamptz) from public,anon,authenticated,service_role;

-- The timer is local. Only four HTTP requests per matchday, with a backup at T-15.
-- No reusable API keys or participant data in cron commands, headers or request bodies.
create function private.director_queue_last(test_only boolean default false) returns bigint
language plpgsql security invoker set search_path='' as $$
declare
  j int; k timestamptz; t timestamptz:=clock_timestamp(); token uuid; req bigint;
begin
  select day,kickoff into j,k from private.director_calendar where kickoff>t and day between 17 and 38
    order by kickoff limit 1;
  if k is null or (not test_only and ceil(extract(epoch from k-t)/60) not in (15,5,2,1))
    or not pg_try_advisory_xact_lock(649733,312) then return null; end if;
  if not exists(select from public.director_league_sports s,jsonb_array_elements(s.calendar) c
        where s.season='2026-27' and (c->>'day')::int=j and (c->>'kickoff')::timestamptz=k)
     or (not test_only and exists(select from private.director_lock_jobs
        where not dry and day=j and kickoff=k and requested_at>t-interval '45 seconds'))
    then return null; end if;
  insert into private.director_lock_jobs(day,kickoff,dry,requested_at)
    values(j,k,test_only,t) returning id into token;
  select net.http_post(url:='https://pyahosamoisqcbpvzwka.supabase.co/functions/v1/director-last-xi',
    body:=jsonb_build_object('ticket',token),timeout_milliseconds:=35000) into req;
  update private.director_lock_jobs set request_id=req where id=token;
  return req;
end $$;
revoke all on function private.director_queue_last(boolean) from public,anon,authenticated,service_role;

create function public.director_lock_claim(ticket uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  job private.director_lock_jobs; packet jsonb; t timestamptz:=clock_timestamp();
begin
  update private.director_lock_jobs set started_at=t where id=ticket and started_at is null
    and requested_at>t-interval '45 seconds' and kickoff>t returning * into job;
  if not found then return null; end if;
  packet:=private.director_lock_inputs(job.day,job.kickoff);
  if packet is null then return null; end if;
  update private.director_lock_jobs set digest=md5(packet::text) where id=ticket;
  return jsonb_build_object('day',job.day,'kickoff',job.kickoff,'at',t,'data',packet);
end $$;
revoke all on function public.director_lock_claim(uuid) from public,anon,authenticated;
grant execute on function public.director_lock_claim(uuid) to service_role;

create function public.director_lock_finish(ticket uuid,records jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare
  job private.director_lock_jobs; packet jsonb; market jsonb; item jsonb; pid int;
  manager text; roster jsonb; baseline jsonb; pick jsonb; t timestamptz:=clock_timestamp();
begin
  select * into strict job from private.director_lock_jobs where id=ticket for update;
  if job.digest is null or job.finished_at is not null or t>=job.kickoff or job.requested_at<=t-interval '55 seconds'
     or (not job.dry and job.started_at<job.kickoff-interval '15 minutes')
  then raise exception 'lock_expired'; end if;
  if jsonb_typeof(records) is distinct from 'array' or jsonb_array_length(records)<>19 or
     (select count(distinct (x->>'id')::int) from jsonb_array_elements(records) x)<>19
  then raise exception 'invalid_batch'; end if;
  packet:=private.director_lock_inputs(job.day,job.kickoff);
  if job.digest is distinct from md5(packet::text) then raise exception 'inputs_changed'; end if;
  market:=packet->'market';
  for item in select value from jsonb_array_elements(records) order by (value->>'id')::int loop
    pid:=(item->>'id')::int;
    select m->>'id' into strict manager from jsonb_array_elements(market->'managers') m
      where m->>'participantId'=pid::text;
    if pid not between 1 and 19 or manager is null or (pid=1) is distinct from (manager='4776132')
      then raise exception 'manager_mismatch'; end if;
    select jsonb_object_agg(p->>'id',jsonb_build_array(p->>'position',
      case when (p->>'value')::bigint<5000000 then 3 when (p->>'value')::bigint<=10000000 then 2 else 1.5 end,
      item->'clubs'->>(p->>'id')))
      into roster from jsonb_array_elements(market->'players') p where p->>'ownerId'=manager
      and p->>'id' ~ '^[0-9]{1,12}$' and p->>'position' in ('PT','DF','MC','DL') and p->>'value' is not null;
    if roster is null then raise exception 'missing_squad'; end if;
    baseline:=private.director_history_xi(item->'model',roster,item->'info');
    pick:=private.director_history_xi(item->'pick',roster,item->'info');
    if jsonb_array_length(pick->'xi')<>jsonb_array_length(baseline->'xi')
      then raise exception 'inconsistent_size'; end if;
    if not job.dry then
      insert into public.director_last_xi as old(day,kickoff,participant_id,frozen_at,daily)
        values(job.day,job.kickoff,pid,job.started_at,jsonb_build_object('model',baseline,'pick',pick))
        on conflict(day,kickoff,participant_id) do update set frozen_at=excluded.frozen_at,daily=excluded.daily
        where old.frozen_at<excluded.frozen_at and old.kickoff>clock_timestamp();
      if not found then raise exception 'already_locked'; end if;
    end if;
  end loop;
  update private.director_lock_jobs set finished_at=clock_timestamp(),saved=case when dry then 0 else 19 end
    where id=ticket;
  if clock_timestamp()>=job.kickoff then raise exception 'late_write'; end if;
  return 19;
end $$;
revoke all on function public.director_lock_finish(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.director_lock_finish(uuid,jsonb) to service_role;

select cron.schedule('cuban-league-director-last-xi','* * * * *','select private.director_queue_last(false)');
