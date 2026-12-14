-- Private pilot. Bind once to the sole existing administrator, never to a
-- public profile choice or to administrators who might join in the future.
create table private.director_context (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null,
  balance bigint check (balance between -9999999999 and 9999999999),
  observed_at timestamptz,
  market_at timestamptz,
  status text not null default 'pending',
  checks jsonb,
  venues jsonb,
  venue_at timestamptz
);
alter table private.director_context enable row level security;
revoke all on private.director_context from public, anon, authenticated, service_role;
do $$
begin
  if (select count(*) from private.league_admins) <> 1 then
    raise exception 'director_owner_ambiguous';
  end if;
  insert into private.director_context(owner_id) select user_id from private.league_admins;
end;
$$;
-- Verified initial snapshot from https://www.laliga.com/laliga-easports/clasificacion
-- Season 2026/27. Each side is [matches played, goals scored, goals conceded].
update private.director_context set venue_at='2026-12-14 15:31:46+00', venues='{
  "fc-barcelona":{"home":[9,33,11],"away":[8,35,7]},
  "real-madrid":{"home":[8,25,6],"away":[9,19,8]},
  "atletico-madrid":{"home":[8,19,13],"away":[9,18,9]},
  "real-betis":{"home":[8,13,10],"away":[8,15,13]},
  "sevilla":{"home":[8,14,9],"away":[8,14,14]},
  "real-sociedad":{"home":[9,12,15],"away":[8,16,19]},
  "athletic-club":{"home":[8,12,7],"away":[8,14,10]},
  "villarreal":{"home":[8,13,8],"away":[8,13,12]},
  "alaves":{"home":[8,16,9],"away":[8,9,15]},
  "racing-santander":{"home":[8,15,15],"away":[8,10,21]},
  "deportivo-la-coruna":{"home":[8,10,12],"away":[8,10,12]},
  "osasuna":{"home":[8,8,4],"away":[8,8,25]},
  "rayo-vallecano":{"home":[8,11,14],"away":[8,7,16]},
  "espanyol":{"home":[7,6,7],"away":[8,10,9]},
  "valencia":{"home":[8,4,15],"away":[8,11,8]},
  "celta-vigo":{"home":[8,10,8],"away":[7,3,10]},
  "levante":{"home":[8,18,19],"away":[8,4,11]},
  "getafe":{"home":[8,8,10],"away":[8,0,16]},
  "elche":{"home":[8,6,17],"away":[8,11,9]},
  "malaga":{"home":[8,9,22],"away":[8,4,18]}
}'::jsonb where singleton;
create policy director_owner on private.director_context for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_league_admin()));
grant select (balance,observed_at,market_at,status,venues,venue_at) on private.director_context to authenticated;

create function public.get_director_context() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('balance',case when observed_at>now()-interval '12 hours' then balance end,
    'observedAt',observed_at,'marketAt',market_at,'status',status,
    'venues',case when venue_at>now()-interval '7 days' then venues end,'venueAt',venue_at)
  from private.director_context
$$;
revoke all on function public.get_director_context() from public,anon,service_role;
grant execute on function public.get_director_context() to authenticated;

-- Keep the existing public scheduler, lease, session rotation and publisher
-- intact. Only the original owner of worker_core can invoke either private step.
alter function mister_market.worker_core(text,text,text,jsonb) rename to worker_market_only;
revoke all on function mister_market.worker_market_only(text,text,text,jsonb) from public,anon,authenticated,service_role;
create function mister_market.worker_core(p_action text,p_run text,p_sha text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  outcome jsonb;
  d jsonb := p_data->'director';
  amount bigint;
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
        elsif d->>'status' in ('ambiguous','not_found','unverified_owner','unverified_league',
                                    'different_owner','unstable') then
          state:=d->>'status';
        end if;
        if jsonb_typeof(d->'venues')='object' and octet_length((d->'venues')::text)<4096 then
          if (select count(*) from jsonb_object_keys(d->'venues'))=20 then stats:=d->'venues'; end if;
        end if;
      end if;
      update private.director_context set balance=amount, status=state,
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
