-- Private read job using the existing manual OIDC entry, exclusive worker lease
-- and encrypted session. Never replace the current market or its archive.
create table private.director_point_reads(
 run_id text primary key references mister_market.worker_runs(run_id),
 kind text not null check(kind in ('score_sample','scores')),
 completed_at timestamptz,
 profiles jsonb
);
alter table private.director_point_reads enable row level security;
revoke all on private.director_point_reads from public,anon,authenticated,service_role;
alter function mister_market.worker_core(text,text,text,jsonb) rename to worker_with_balance;
revoke all on function mister_market.worker_with_balance(text,text,text,jsonb) from public,anon,authenticated,service_role;
create function mister_market.worker_core(p_action text,p_run text,p_sha text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare res jsonb; k text; n integer; moment timestamptz;
begin
 if p_action='begin' and p_data ? 'points' then
   k:=p_data->>'points';
   if k is distinct from 'score_sample' or p_data->>'event' is distinct from 'workflow_dispatch'
      or p_data->>'mode' is distinct from 'test' or coalesce(p_data->>'dispatchId','')<>''
     then raise exception 'score_mode_denied'; end if;
   res:=mister_market.worker_with_balance(p_action,p_run,p_sha,p_data-'points');
   insert into private.director_point_reads(run_id,kind) values(p_run,k);
   return res||jsonb_build_object('pointMode',k);
 end if;
 if p_action='finish' then
   select kind into k from private.director_point_reads where run_id=p_run;
   if k is not null or p_data ? 'points' then
     if k is null or p_data->>'points' is distinct from k then raise exception 'score_mode_denied'; end if;
     perform 1 from mister_market.worker_config c join mister_market.worker_runs r on c.active_run=r.run_id
       where c.singleton and c.lease_until>clock_timestamp() and r.run_id=p_run and r.sha=p_sha and
        r.status='running' and r.mode='test' and r.scheduler_slot is null for update of c,r;
     if not found then raise exception 'worker_fence_rejected'; end if;
     if not coalesce(p_data->'sealedSession' @> '{"version":1,"algorithm":"RSA-OAEP-256+A256GCM"}'::jsonb,false)
       or not coalesce((p_data->'sealedSession') ?& array['key','iv','body'],false) then raise exception 'invalid_sealed_session';end if;
     n:=jsonb_array_length(p_data->'profiles');
     if n is null or n not between 1 and 3 or octet_length((p_data->'profiles')::text)>250000
       or (select count(distinct x->>'id') from jsonb_array_elements(p_data->'profiles') x
           where (x->>'id') ~ '^[1-9][0-9]{0,8}$' and x-array['id','labels','segments','classes']='{}'::jsonb
           and jsonb_typeof(x->'segments')='array')<>n then raise exception 'invalid_score_packet'; end if;
     moment:=clock_timestamp();
     update private.director_point_reads set profiles=p_data->'profiles',completed_at=moment where run_id=p_run;
     update mister_market.worker_runs set status='tested',completed_at=moment,
       metrics=jsonb_build_object('scoreProfiles',n,'aiCalls',0) where run_id=p_run;
     update mister_market.worker_config set sealed_session=p_data->'sealedSession',active_run=null,lease_until=null where singleton;
     return jsonb_build_object('outcome','tested','count',n);
   end if;
 end if;
 return mister_market.worker_with_balance(p_action,p_run,p_sha,p_data);
end $$;
revoke all on function mister_market.worker_core(text,text,text,jsonb) from public,anon,authenticated,service_role;
