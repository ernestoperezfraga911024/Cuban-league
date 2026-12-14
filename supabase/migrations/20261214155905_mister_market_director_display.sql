-- A compact figure has its own columns. Old clients must see no exact
-- balance until a matching full euro amount has been verified.
alter table private.director_context
  add column display_estimate bigint check(display_estimate between -9999999999 and 9999999999),
  add column display_unit integer check(display_unit in (1,10,100,1000,10000,100000,1000000)),
  add constraint director_display_consistent check (
    (display_estimate is null and display_unit is null and status <> 'rounded') or
    (status='rounded' and balance is null and display_estimate is not null and display_unit is not null
      and mod(display_estimate,display_unit)=0));
grant select (display_estimate,display_unit) on private.director_context to authenticated;

create or replace function public.get_director_context() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('balance',case when observed_at>now()-interval '12 hours' then balance end,
    'estimate',case when observed_at>now()-interval '12 hours' then display_estimate end,
    'unit',case when observed_at>now()-interval '12 hours' then display_unit end,
    'observedAt',observed_at,'marketAt',market_at,'status',status,
    'venues',case when venue_at>now()-interval '7 days' then venues end,'venueAt',venue_at)
  from private.director_context
$$;
revoke all on function public.get_director_context() from public,anon,service_role;
grant execute on function public.get_director_context() to authenticated;

create or replace function mister_market.worker_core(p_action text,p_run text,p_sha text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  outcome jsonb;
  d jsonb := p_data->'director';
  amount bigint;
  estimate bigint;
  unit_eur integer;
  state text := 'unavailable';
  stats jsonb;
begin
  outcome:=mister_market.worker_market_only(p_action,p_run,p_sha,p_data-'director');
  if p_action='finish' and outcome->>'outcome'='published' then
    begin
      if d @> '{"league":"649733","season":"2026-27","owner":"4776132"}'::jsonb then
        if d->>'status'='ok' and jsonb_typeof(d->'balance')='number'
            and d->>'balance' ~ '^-?(0|[1-9][0-9]{0,9})$' then
          amount:=(d->>'balance')::bigint;
          state:='ok';
        elsif d->>'status'='rounded' and jsonb_typeof(d->'estimate')='number'
            and d->>'estimate' ~ '^-?(0|[1-9][0-9]{0,9})$'
            and jsonb_typeof(d->'unit')='number' and d->>'unit' ~ '^10{0,6}$' then
          if mod((d->>'estimate')::bigint,(d->>'unit')::integer)=0 then
            estimate:=(d->>'estimate')::bigint;
            unit_eur:=(d->>'unit')::integer;
            state:='rounded';
          end if;
        elsif d->>'status' in ('ambiguous','not_found','unverified_owner','unverified_league',
                                    'different_owner','unstable') then
          state:=d->>'status';
        end if;
        if jsonb_typeof(d->'venues')='object' and octet_length((d->'venues')::text)<4096 then
          if (select count(*) from jsonb_object_keys(d->'venues'))=20 then stats:=d->'venues'; end if;
        end if;
      end if;
      update private.director_context set balance=amount, display_estimate=estimate, display_unit=unit_eur, status=state,
        checks=case when amount is null and jsonb_typeof(d->'checks')='array'
                         and octet_length((d->'checks')::text)<1024 then d->'checks' end,
        market_at=(p_data->'payload'->>'capturedAt')::timestamptz, observed_at=now(),
        venues=coalesce(stats,venues),venue_at=case when stats is not null then now() else venue_at end
      where singleton;
    exception when others then
      -- A private observation cannot roll back publication. The UI only accepts
      -- a matching public capture timestamp, so a previous reading is ineligible.
      null;
    end;
  end if;
  return outcome;
end;
$$;
revoke all on function mister_market.worker_core(text,text,text,jsonb) from public,anon,authenticated,service_role;
