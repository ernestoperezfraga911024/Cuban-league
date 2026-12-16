-- Supporting sports data for the open daily report only. Same RLS and lifetime.
-- No rows are created here. Older producers may omit the entire reference.
alter table public.director_daily add column decision_basis jsonb;

create function private.director_checked_basis(entries jsonb, refs jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare
  e jsonb; b jsonb; part jsonb; n integer; output jsonb:='{}'::jsonb;
begin
  if jsonb_typeof(refs) is distinct from 'object' or jsonb_array_length(entries)<>19
     or (select count(*) from jsonb_object_keys(refs))<>19
  then raise exception 'incomplete_decision_basis'; end if;
  for e in select value from jsonb_array_elements(entries) loop
    b:=refs->(e->>'id');
    n:=jsonb_array_length(e->'exclude');
    if not coalesce(
       jsonb_typeof(b)='object' and b-array['line','swaps','losses','captain','signature']='{}'::jsonb
       and b->'signature'=e->'signature' and jsonb_typeof(b->'line')='string'
       and b->>'line' ~ '^[0-9a-f]{8}$'
       and jsonb_typeof(b->'swaps')='array' and jsonb_array_length(b->'swaps')=n
       and jsonb_typeof(b->'losses')='array' and jsonb_array_length(b->'losses')=(1<<n)-1
       and (b->'captain'='null' or (e->>'captain' is not null and jsonb_typeof(b->'captain')='array'
         and jsonb_array_length(b->'captain')=3 and jsonb_typeof(b->'captain'->0)='string'
         and b->'captain'->>0 ~ '^[0-9a-f]{8}$' and (b->'captain'->1)::text ~ '^(-1|[0-9]{1,2}|100)$'
         and (b->'captain'->2)::text ~ '^[0-9]{1,5}$')), false)
    then raise exception 'invalid_decision_basis'; end if;
    for part in select value from jsonb_array_elements(b->'swaps') loop
      if not coalesce(jsonb_typeof(part)='array' and jsonb_array_length(part)=4
         and jsonb_typeof(part->0)='string' and part->>0 ~ '^[0-9a-f]{8}$'
         and (part->1)::text ~ '^(-1|[0-9]{1,2}|100)$'
         and (part->2)::text ~ '^(-1|[0-9]{1,2}|100)$'
         and (part->3)::text in ('0','1'), false)
      then raise exception 'invalid_decision_pair'; end if;
    end loop;
    if exists(select from jsonb_array_elements(b->'losses') x where x::text !~ '^(-1|[0-9]{1,5})$')
    then raise exception 'invalid_decision_margin'; end if;
    output:=output||jsonb_build_object(e->>'id',b);
  end loop;
  return output;
end $$;
revoke all on function private.director_checked_basis(jsonb,jsonb) from public,anon,authenticated,service_role;

alter function private.save_director_daily(jsonb) rename to save_director_daily_v3;
create function private.save_director_daily(batch jsonb) returns integer
language plpgsql security invoker set search_path='' as $$
declare
  saved integer; refs jsonb;
begin
  saved:=private.save_director_daily_v3(batch);
  if saved=0 then return 0; end if;
  select jsonb_object_agg(h->>'id',h->'basis'||jsonb_build_object('signature',e->'signature'))
    into refs from jsonb_array_elements(batch->'history') h
    join jsonb_array_elements(batch->'reports') e on h->'id'=e->'id'
    where h ? 'basis';
  update public.director_daily set decision_basis=case when refs is not null
      then private.director_checked_basis(reports,refs) end
    where season='2026-27' and day=(batch->>'day')::int and kickoff=(batch->>'kickoff')::timestamptz
      and reports=batch->'reports';
  if not found then raise exception 'director_batch_changed'; end if;
  return saved;
end $$;
revoke all on function private.save_director_daily(jsonb) from public,anon,authenticated,service_role;
notify pgrst, 'reload schema';
