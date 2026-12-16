-- Primera 2026/27. A dispatch can only consume a server-created, one-use job.
begin;
create table private.matchday_settings(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into private.matchday_settings default values;
create table private.matchday_watch(
 day integer primary key check(day between 17 and 38), nominal date not null,
 phase text not null default 'waiting' check(phase in ('waiting','playing','advanced','postponed','verifying','closed')),
 played integer not null default 0 check(played between 0 and 10), confirmed_on date,
 digest text, candidate text, candidate_at timestamptz, next_at timestamptz not null default now(),
 revision uuid, generation uuid not null, failures int not null default 0,
 last_error text, last_checked timestamptz, fixtures jsonb
);
insert into private.matchday_watch(day,nominal,phase,played,generation,revision)
select d.i+16,d.dt,case when d.i=7 then 'advanced' else 'waiting' end,case when d.i=7 then 2 else 0 end,
 b.restore_generation,w.write_revision
from unnest(array['2026-12-20','2027-01-03','2027-01-10','2027-01-17','2027-01-24','2027-01-31',
 '2027-02-07','2027-02-14','2027-02-21','2027-02-28','2027-03-07','2027-03-14','2027-03-21',
 '2027-04-04','2027-04-11','2027-04-18','2027-04-21','2027-05-02','2027-05-09','2027-05-16',
 '2027-05-23','2027-05-30']::date[]) with ordinality d(dt,i)
 cross join private.league_backup_state b
 left join private.matchday_write_state w on w.season='2026/27' and w.matchday=d.i+16
where b.state_key='league';
create table private.matchday_jobs(
 id uuid primary key default gen_random_uuid(),test_day integer check(test_day in (16,23)), days int[] not null,
 requested_at timestamptz not null default now(), request_id bigint, run_id text unique,
 started_at timestamptz, completed_at timestamptz, sha text, outcome jsonb, error_code text
);
revoke all on private.matchday_settings, private.matchday_watch, private.matchday_jobs from public,anon,authenticated,service_role;
alter table private.matchday_settings enable row level security;
alter table private.matchday_watch enable row level security;
alter table private.matchday_jobs enable row level security;

create function private.request_matchday(p_test integer default null) returns text
 language plpgsql security invoker set search_path='' as $$
declare ticket uuid; req bigint; targets int[]; kind text;
begin
 if not pg_try_advisory_xact_lock(649733,202617) then return 'busy'; end if;
 if now()>='2027-07-01T00:00Z'::timestamptz then return 'season_over'; end if;
 if p_test is null then
  if not exists(select from private.matchday_settings where enabled) then return 'off'; end if;
  select array_agg(day order by next_at,day) into targets from private.matchday_watch where phase<>'closed' and next_at<=now();
  if targets is null then return 'not_due';end if;
  kind:='sync';
 elsif p_test in (16,23) then targets:=array[p_test];kind:='test';
 else raise exception 'unsupported_pilot'; end if;
 if exists(select from mister_market.worker_config where singleton and active_run is not null and lease_until>now())
  then return 'worker_busy';end if;
 update private.matchday_jobs set completed_at=now(),error_code='lease_expired'
 where completed_at is null and coalesce(started_at,requested_at)<now()-interval '30 minutes';
 if exists(select from private.matchday_jobs where completed_at is null) then return 'in_progress';end if;
 if p_test is null and (select count(*) from private.matchday_jobs where test_day is null and requested_at>now()-interval '1 hour')>=6
 then return 'backoff';end if;
 insert into private.matchday_jobs(test_day,days) values(p_test,targets) returning id into ticket;
 select net.http_post(
   url:='https://api.github.com/repos/ernestoperezfraga911024/Cuban-league/actions/workflows/mister-market-sync.yml/dispatches',
   body:=jsonb_build_object('ref','main','inputs',jsonb_build_object('mode',kind,'dispatch_id','matchday-'||ticket::text)),
   headers:=jsonb_build_object('Accept','application/vnd.github+json','Content-Type','application/json',
     'Authorization','Bearer '||decrypted_secret,'User-Agent','Cuban-League-Market-Scheduler',
     'X-GitHub-Api-Version','2026-03-10'),timeout_milliseconds:=15000)
 into req from vault.decrypted_secrets where name='mister_market_github_dispatch_token';
 if req is null then raise exception 'dispatch_unavailable';end if;
 update private.matchday_jobs set request_id=req where id=ticket;
 return 'requested';
end $$;
revoke all on function private.request_matchday(integer) from public,anon,authenticated,service_role;

-- Reuse the exact OIDC boundary, enrollment and lease. No new public endpoint.
-- All pre-existing market and Director modes are delegated without modification.
alter function mister_market.worker_core(text,text,text,jsonb) rename to worker_before_matchdays;
revoke all on function mister_market.worker_before_matchdays(text,text,text,jsonb) from public,anon,authenticated,service_role;
create function mister_market.worker_core(p_action text,p_run text,p_sha text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare job private.matchday_jobs; result jsonb; target jsonb; packet jsonb; err text; state text;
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
  select jsonb_agg(jsonb_build_object('day',d.day,'phase',w.phase,'played',coalesce(w.played,0),'confirmedOn',w.confirmed_on) order by d.i)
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
    update private.matchday_watch set next_at=now()+case when failures<3 then interval '30 minutes' else interval '3 hours' end,
      failures=failures+1,last_error=err,candidate_at=null,candidate=null
      where day=any(job.days) and phase<>'closed';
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
   metrics=jsonb_build_object('methodology','matchday-v1','aiCalls',0,'outcome',result) where run_id=p_run;
 update mister_market.worker_config set active_run=null,lease_until=null where singleton;
 return result;
end $$;
revoke all on function mister_market.worker_core(text,text,text,jsonb) from public,anon,authenticated,service_role;
commit;
