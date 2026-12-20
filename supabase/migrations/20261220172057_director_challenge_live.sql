-- Extends the pre-kickoff writer installed by docs/automation/director-last-xi.sql.
create or replace function public.director_lock_finish(ticket uuid,records jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare
  job record; packet jsonb; market jsonb; item jsonb; pid int;
  manager text; roster jsonb; baseline jsonb; pick jsonb; styles jsonb; t timestamptz:=clock_timestamp();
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
    -- Older deployments can finish a two-plan lock during rollout. Never mix in the daily plans.
    styles:='{}'::jsonb;
    if item ? 'safe' or item ? 'bold' then
      styles:=jsonb_build_object(
        'safe',private.director_history_xi(item->'safe',roster,item->'info'),
        'bold',private.director_history_xi(item->'bold',roster,item->'info'));
      if jsonb_array_length(styles#>'{safe,xi}')<>jsonb_array_length(baseline->'xi') or
         jsonb_array_length(styles#>'{bold,xi}')<>jsonb_array_length(baseline->'xi')
        then raise exception 'inconsistent_styles'; end if;
    end if;
    if not job.dry then
      insert into public.director_last_xi as old(day,kickoff,participant_id,frozen_at,daily)
        values(job.day,job.kickoff,pid,job.started_at,jsonb_build_object('model',baseline,'pick',pick)||styles)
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

-- Wake the existing verified reader for unused squad players after a publication.
-- Its own per-club three-hour cutoff, single-worker guard and validation still apply.
create table private.challenge_card_runs (
  day int primary key check(day between 17 and 38), revision uuid not null,
  generation uuid not null, published_at timestamptz not null,
  requested_at timestamptz not null, attempts int not null check(attempts between 1 and 3),
  request_id bigint not null
);
alter table private.challenge_card_runs enable row level security;
revoke all on private.challenge_card_runs from public,anon,authenticated,service_role;

create function private.dispatch_challenge_cards() returns bigint
language plpgsql security invoker set search_path='' as $$
declare
  pending record; req bigint; due jsonb;
begin
  if now()>='2027-07-01T00:00Z'::timestamptz or not exists(select from private.matchday_settings where enabled)
     or not pg_try_advisory_xact_lock(649733,338) then return null; end if;
  for pending in
    select w.day,w.revision,w.generation,p.at,
      case when r.published_at=p.at and r.generation=w.generation and r.revision=w.revision
        then r.attempts else 0 end as tried
    from private.matchday_watch w
    join private.matchday_write_state v on v.matchday=w.day and v.season='2026/27' and v.write_revision=w.revision
    join private.league_backup_state b on b.state_key='league' and b.restore_generation=w.generation
    cross join lateral (select max(updated_at) as at from public.matchday_stats s
      where s.matchday=w.day and s.season='2026/27' and s.published and s.has_postponed_matches
      having count(*)=19) p
    left join private.challenge_card_runs r on r.day=w.day
    where w.played>0 and w.phase in ('playing','verifying','postponed','advanced')
      and p.at>now()-interval '6 hours' and (r.requested_at is null or r.requested_at<now()-interval '12 minutes')
    order by p.at desc
  loop
    if pending.tried>=3 then continue; end if;
    due:=private.director_due_regular_cards();
    if due is null or not exists(
      select from public.director_last_xi l join private.director_calendar c using(day,kickoff)
        cross join lateral jsonb_each(l.daily) choice
        cross join lateral jsonb_array_elements(choice.value->'xi') player
      where l.day=pending.day and l.kickoff<=now() and l.frozen_at<l.kickoff
        and due ? (player->>'id')
    ) then continue; end if;
    req:=private.dispatch_director_scores();
    if req is null then return null; end if;
    insert into private.challenge_card_runs(day,revision,generation,published_at,requested_at,attempts,request_id)
      values(pending.day,pending.revision,pending.generation,pending.at,now(),pending.tried+1,req)
      on conflict(day) do update set revision=excluded.revision,generation=excluded.generation,
        published_at=excluded.published_at,requested_at=excluded.requested_at,
        attempts=excluded.attempts,request_id=excluded.request_id;
    return req;
  end loop;
  return null;
end $$;
revoke all on function private.dispatch_challenge_cards() from public,anon,authenticated,service_role;
select cron.schedule('cuban-league-challenge-cards','2-59/5 * * * *','select private.dispatch_challenge_cards()');
