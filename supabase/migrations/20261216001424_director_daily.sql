-- Sports-only publication. No join to private reports or account balances.
create table public.director_daily (
  season text not null check (season='2026-27'),
  day integer not null check (day between 17 and 38),
  kickoff timestamptz not null,
  market_at timestamptz not null,
  created_at timestamptz not null default now(),
  reports jsonb not null check (jsonb_typeof(reports)='array' and jsonb_array_length(reports)=19),
  primary key (season,day)
);
alter table public.director_daily enable row level security;
revoke all on public.director_daily from public,anon,authenticated,service_role;
grant select on public.director_daily to anon,authenticated;
create policy director_open_matchday on public.director_daily for select to anon,authenticated
  using (kickoff > now() and created_at >= now()-interval '96 hours');

create function private.save_director_daily(batch jsonb) returns integer
language plpgsql security invoker set search_path='' as $$
declare
  j integer := (batch->>'day')::integer;
  k timestamptz := (batch->>'kickoff')::timestamptz;
  m timestamptz := (batch->>'market_at')::timestamptz;
  entries jsonb := batch->'reports';
  local_time timestamp := now() at time zone 'America/New_York';
  item jsonb;
begin
  if extract(isodow from local_time) not between 2 and 5 or extract(hour from local_time)<11 then
    raise exception 'outside_daily_window';
  end if;
  if k<=now() or m<now()-interval '24 hours' or m>now()+interval '5 minutes' or
     not exists(select 1 from public.director_league_sports s, jsonb_array_elements(s.calendar) as c
       where s.season='2026-27' and (c->>'day')::integer=j and (c->>'kickoff')::timestamptz=k) or
     not exists(select 1 from public.mister_market_public v where v.season='2026-27' and v.league_id='649733' and v.visible
       and (v.payload->>'capturedAt')::timestamptz=m) then
    raise exception 'stale_inputs';
  end if;
  if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries)<>19 or
     (select count(distinct (e->>'id')::integer) from jsonb_array_elements(entries) e)<>19 then
    raise exception 'require_19';
  end if;
  for item in select value from jsonb_array_elements(entries) loop
    if not coalesce((
      (item - array['id','reason','risk','sources','signature','captain','exclude'])='{}'::jsonb and
      jsonb_typeof(item->'id')='number' and (item->>'id') ~ '^([1-9]|1[0-9])$' and
      jsonb_typeof(item->'signature')='string' and item->>'signature' ~ '^[0-9a-f]{8}$' and
      jsonb_typeof(item->'reason')='string' and length(btrim(item->>'reason')) between 12 and 420 and
      jsonb_typeof(item->'risk')='string' and length(btrim(item->>'risk')) between 12 and 420 and
      (item->'captain'='null'::jsonb or (jsonb_typeof(item->'captain')='string' and item->>'captain' ~ '^[0-9]{1,12}$')) and
      jsonb_typeof(item->'exclude')='array' and jsonb_array_length(item->'exclude')<=3 and
      not exists(select 1 from jsonb_array_elements(item->'exclude') x
        where jsonb_typeof(x)<>'string' or x#>>'{}' !~ '^[0-9]{1,12}$') and
      jsonb_typeof(item->'sources')='array' and jsonb_array_length(item->'sources')<=3 and
      (jsonb_array_length(item->'sources')>0 or (item->'captain'='null'::jsonb and item->'exclude'='[]'::jsonb)) and
      not exists(select 1 from jsonb_array_elements(item->'sources') x
        where jsonb_typeof(x)<>'string' or length(x#>>'{}')>400 or x#>>'{}' !~ '^https://[^[:space:]]+$')
    ),false) then raise exception 'invalid_sports_record'; end if;
  end loop;
  insert into public.director_daily as saved (season,day,kickoff,market_at,reports)
  values ('2026-27',j,k,m,entries)
  on conflict (season,day) do update set kickoff=k,market_at=m,reports=entries,created_at=now()
    where (saved.created_at at time zone 'America/New_York')::date < local_time::date;
  if not found then return 0; end if;
  return 19;
end
$$;
revoke all on function private.save_director_daily(jsonb) from public,anon,authenticated,service_role;
