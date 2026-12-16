-- Optional explicit replacements in the daily report. Preserve the existing
-- window, idempotency, roster, source, history, trial and challenge checks.
alter function private.save_director_daily(jsonb) rename to save_director_daily_v2;
create function private.save_director_daily(batch jsonb) returns integer
language plpgsql security invoker set search_path='' as $$
declare
  entries jsonb:=batch->'reports';
  plain jsonb; item jsonb; h jsonb; incoming jsonb; outgoing jsonb; saved integer;
begin
  if not exists(select from jsonb_array_elements(entries) e where e ? 'include') then
    return private.save_director_daily_v2(batch);
  end if;
  select jsonb_agg(e-'include' order by n) into plain
    from jsonb_array_elements(entries) with ordinality a(e,n);
  saved:=private.save_director_daily_v2(jsonb_set(batch,'{reports}',plain));
  if saved=0 then return 0; end if;
  for item in select e from jsonb_array_elements(entries) e where e ? 'include' loop
    select x into strict h from jsonb_array_elements(batch->'history') x where x->'id'=item->'id';
    incoming:=item->'include'; outgoing:=item->'exclude';
    if jsonb_typeof(incoming)<>'array' or jsonb_array_length(incoming) not between 1 and 3
       or jsonb_array_length(incoming)<>jsonb_array_length(outgoing)
       or jsonb_array_length(h->'pick')<>12 or h->'pick'->0='null'
       or jsonb_array_length(item->'sources')=0
       or (select count(distinct x) from jsonb_array_elements_text(incoming) x)<>jsonb_array_length(incoming)
       or (select count(distinct x) from jsonb_array_elements_text(outgoing) x)<>jsonb_array_length(outgoing)
       or exists(select from jsonb_array_elements(incoming) x where jsonb_typeof(x)<>'string'
         or not (((h->'pick')-0) ? (x#>>'{}')) or ((h->'model')-0) ? (x#>>'{}'))
       or exists(select from jsonb_array_elements_text((h->'model')-0) x
         where not (outgoing ? x or ((h->'pick')-0) ? x))
       or not (select count(*) filter(where pos='PT')=1 and count(*) filter(where pos='DF') between 3 and 5
         and count(*) filter(where pos='MC') between 2 and 6 and count(*) filter(where pos='DL')<=4
         from (select d.squad->x->>0 pos from public.director_challenge d
            cross join lateral jsonb_array_elements_text((h->'pick')-0) x
            where d.day=(batch->>'day')::int and d.kickoff=(batch->>'kickoff')::timestamptz
            and d.participant_id=(item->>'id')::int) roles)
    then raise exception 'invalid_director_swap'; end if;
  end loop;
  update public.director_daily set reports=entries where season='2026-27'
    and day=(batch->>'day')::int and kickoff=(batch->>'kickoff')::timestamptz and reports=plain;
  if not found then raise exception 'director_batch_changed'; end if;
  return saved;
end $$;
revoke all on function private.save_director_daily(jsonb) from public,anon,authenticated,service_role;
