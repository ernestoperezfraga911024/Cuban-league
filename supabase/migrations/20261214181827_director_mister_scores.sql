-- Separate, idempotent sports-only cache. Keep immutable raw receipts in the
-- private read ledger. No grants to the application or public market here.
create table private.director_scorecards(
 id text primary key,club text not null,card jsonb not null,read_at timestamptz not null,
 run_id text not null references private.director_point_reads(run_id)
);
alter table private.director_scorecards enable row level security;
revoke all on private.director_scorecards from public,anon,authenticated,service_role;
create or replace function mister_market.worker_core(p_action text,p_run text,p_sha text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare res jsonb; k text; n integer; moment timestamptz; targets jsonb;
begin
 if p_action='begin' and p_data ? 'points' then
   k:=p_data->>'points';
   if coalesce(k,'') not in ('score_sample','scores') or p_data->>'event' is distinct from 'workflow_dispatch'
      or p_data->>'mode' is distinct from 'test' or coalesce(p_data->>'dispatchId','')<>''
     then raise exception 'score_mode_denied'; end if;
   if k='scores' then
     select jsonb_agg(p->>'id' order by p->>'id') into targets
     from public.mister_market_public m cross join lateral jsonb_array_elements(m.payload->'players') p
     left join private.director_scorecards h on h.id=p->>'id'
     where m.league_id='649733' and m.season='2026-27' and m.visible
       and (h.id is null or h.read_at<now()-interval '36 hours' or h.club<>p->>'club');
     if targets is null then return jsonb_build_object('skipped',true,'reason','scorecards_current');end if;
   end if;
   res:=mister_market.worker_with_balance(p_action,p_run,p_sha,p_data-'points');
   insert into private.director_point_reads(run_id,kind) values(p_run,k);
   return res||jsonb_build_object('pointMode',k,'pointIds',targets);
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
     if k='score_sample' then
     if n is null or n not between 1 and 3 or octet_length((p_data->'profiles')::text)>250000
       or (select count(distinct x->>'id') from jsonb_array_elements(p_data->'profiles') x
           where (x->>'id') ~ '^[1-9][0-9]{0,8}$' and x-array['id','labels','segments','classes']='{}'::jsonb
           and jsonb_typeof(x->'segments')='array')<>n then raise exception 'invalid_score_packet'; end if;
     else
       if n is null or n not between 1 and 800 or octet_length((p_data->'profiles')::text)>3650000
         or (select count(distinct x->>'id') from jsonb_array_elements(p_data->'profiles') x
           where (x->>'id') ~ '^[1-9][0-9]{0,8}$' and x-array['id','rows','summary']='{}'::jsonb
            and jsonb_typeof(x->'rows')='array' and jsonb_array_length(x->'rows') between 1 and 38
            and jsonb_typeof(x->'summary')='object' and octet_length((x->'summary')::text)<=240
            and (select count(distinct y->>0) from jsonb_array_elements(x->'rows') y
              where jsonb_array_length(y)=6 and (y->>0)::integer between 1 and 38
                and (y->1='null'::jsonb or (jsonb_typeof(y->1)='number' and y->>3='played' and (y->>1)::integer between -30 and 99))
                and y->>2 ~ '^[0-9]{0,6}$' and y->>3 ~ '^[a-z-]{1,40}$' and y->>4 ~ '^[a-zA-Z0-9:_-]{0,60}$'
                and jsonb_typeof(y->5)='array' and jsonb_array_length(y->5)<=12)=jsonb_array_length(x->'rows'))<>n
       then raise exception 'invalid_score_packet'; end if;
     end if;
     moment:=clock_timestamp();
     if k='scores' then
       insert into private.director_scorecards(id,club,card,read_at,run_id)
       select x->>'id',p->>'club',x,moment,p_run
       from public.mister_market_public m cross join lateral jsonb_array_elements(m.payload->'players') p
       join jsonb_array_elements(p_data->'profiles') x on x->>'id'=p->>'id'
       where m.league_id='649733' and m.season='2026-27' and m.visible
       on conflict(id) do update set card=excluded.card,club=excluded.club,read_at=excluded.read_at,run_id=excluded.run_id
       where not exists(select from jsonb_array_elements(private.director_scorecards.card->'rows') oldrow
          where oldrow->1<>'null'::jsonb and not exists(select from jsonb_array_elements(excluded.card->'rows') newrow
             where oldrow->>0=newrow->>0 and newrow->1<>'null'::jsonb));
     end if;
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
