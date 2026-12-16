-- A failure after selecting a particular round must not delay another round
-- queued in the same calendar scan. Keep the market worker, lease checks and
-- private pilot handling from 20261216151000. No new permissions or RPCs.
begin;
create or replace function mister_market.worker_core(p_action text,p_run text,p_sha text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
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
    -- A calendar/transport failure before selection still affects the whole
    -- batch. A selected day must be an integer in this server-issued ticket.
    if p_data->>'day' is not null then
      select d into failed_day from unnest(job.days) d
        where jsonb_typeof(p_data->'day')='number' and d::text=p_data->>'day';
      if failed_day is null then raise exception 'invalid_matchday_failure_day';end if;
    end if;
    update private.matchday_watch set next_at=now()+case when failures<3 then interval '30 minutes' else interval '3 hours' end,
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
   metrics=jsonb_build_object('methodology','matchday-v1','aiCalls',0,'outcome',result) where run_id=p_run;
 update mister_market.worker_config set active_run=null,lease_until=null where singleton;
 return result;
end $$;
revoke all on function mister_market.worker_core(text,text,text,jsonb) from public,anon,authenticated,service_role;
commit;
