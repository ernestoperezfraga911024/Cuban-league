-- One public price per player and Madrid date. Never copy ownership,
-- clauses, negotiations or raw archives into the daily series.
create table public.director_price_days (
  day date primary key,
  captured_at timestamptz not null,
  prices jsonb not null check (jsonb_typeof(prices)='object' and prices<>'{}'),
  check (day=(captured_at at time zone 'Europe/Madrid')::date)
);
alter table public.director_price_days enable row level security;
revoke all on public.director_price_days from public,anon,authenticated,service_role;
grant select on public.director_price_days to anon,authenticated;
create policy director_recent_prices on public.director_price_days for select to anon,authenticated
  using (day between (now() at time zone 'Europe/Madrid')::date-6
                 and (now() at time zone 'Europe/Madrid')::date
         and captured_at<=now());

create function mister_market.record_price_day(snapshot public.mister_market_public)
returns void language plpgsql security invoker set search_path='' as $$
declare
  stamp timestamp:=snapshot.captured_at at time zone 'Europe/Madrid';
  amounts jsonb;
begin
  -- Earlier observations may still display yesterday's prices. Skip them
  -- rather than treating the time of a market poll as a confirmed repricing.
  if snapshot.visible is not true or snapshot.league_id<>'649733'
     or snapshot.season<>'2026-27' or stamp::time<time '12:00' then return; end if;
  select jsonb_object_agg(p->>'id',(p->>'value')::bigint) into amounts
    from jsonb_array_elements(snapshot.payload->'players') p
    where p->>'id' ~ '^[1-9][0-9]*$' and p->>'value' ~ '^[0-9]{1,15}$';
  if amounts is null then return; end if;
  insert into public.director_price_days as old(day,captured_at,prices)
    values(stamp::date,snapshot.captured_at,amounts)
    on conflict(day) do update set captured_at=excluded.captured_at, prices=excluded.prices
      where old.captured_at<excluded.captured_at;
end $$;
revoke all on function mister_market.record_price_day(public.mister_market_public)
  from public,anon,authenticated,service_role;

create function mister_market.on_price_publication()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  perform mister_market.record_price_day(new);
  return new;
exception when others then
  -- Recording a trend is optional. A failure must not veto market publication.
  raise warning 'director_price_day_skipped (%)',sqlstate;
  return new;
end $$;
revoke all on function mister_market.on_price_publication() from public,anon,authenticated,service_role;
create trigger director_price_publication after insert or update of visible
  on public.mister_market_public for each row when (new.visible)
  execute function mister_market.on_price_publication();

select mister_market.record_price_day(m)
  from public.mister_market_public m where m.visible;
