-- One owner, one device. A profile preference is never an identity.
create schema director_notify;
revoke all on schema director_notify from public, anon, authenticated;
grant usage on schema director_notify to service_role;
create table director_notify.pilot (
  singleton boolean primary key default true check(singleton),
  owner_id uuid not null,
  keys jsonb, device jsonb, enabled jsonb, baseline jsonb,
  revision uuid not null default gen_random_uuid(),
  checked_at timestamptz, sent_at timestamptz,
  token uuid, queued_at timestamptz, dry boolean, request_id bigint
);
alter table director_notify.pilot enable row level security;
revoke all on director_notify.pilot from public,anon,authenticated,service_role;

-- Pin the sole existing private Director account even if more admins join.
do $$
declare who uuid;
begin
  select user_id into strict who from private.league_admins;
  insert into director_notify.pilot(owner_id) values(who);
end $$;

-- The local timer is idle without a subscription. No reusable credentials in pg_net.
create function director_notify.queue(probe boolean default false) returns bigint
language plpgsql security invoker set search_path='' as $$
declare
  p director_notify.pilot; t timestamptz:=clock_timestamp(); ticket uuid:=gen_random_uuid(); req bigint;
begin
  select * into p from director_notify.pilot where singleton for update skip locked;
  if not found or (p.device is null and not probe) or p.queued_at>t-interval '75 seconds'
    or not exists(select from private.league_admins where user_id=p.owner_id) then return null; end if;
  if not probe and p.checked_at>t-interval '30 minutes'
    and not exists(select from public.mister_market_public where visible and published_at>p.checked_at)
    and not exists(select from public.director_daily where created_at>p.checked_at)
    and not exists(select from public.forecast_season_public where published_at>p.checked_at)
    and not exists(select from public.forecast_health_public where published_at>p.checked_at)
    and not exists(select from public.director_league_sports where venue_at>p.checked_at)
    then return null; end if;
  select net.http_post(url:='https://pyahosamoisqcbpvzwka.supabase.co/functions/v1/director-push',
    body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=40000) into req;
  update director_notify.pilot set token=ticket,queued_at=t,dry=probe,request_id=req where singleton;
  return req;
end $$;
revoke all on function director_notify.queue(boolean) from public,anon,authenticated,service_role;

-- The service may use only this narrow operation set. The existing private
-- input reader stays inaccessible to the API roles. No browser can call it.
create function director_notify.io(op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  p director_notify.pilot; t timestamptz:=clock_timestamp(); j int; k timestamptz;
  packet jsonb; events jsonb; snapshot_at timestamptz;
begin
  select * into strict p from director_notify.pilot where singleton for update;
  if not exists(select from private.league_admins where user_id=p.owner_id) then return null; end if;
  if op='claim' then
    if p.token is null or p.token::text is distinct from args->>'ticket'
      or p.queued_at<t-interval '60 seconds' or (p.device is null and not p.dry) then return null; end if;
    update director_notify.pilot set token=null where singleton;
  elsif op in ('account','activate','settings','disable') then
    if p.owner_id::text is distinct from args->>'uid' then return null; end if;
  elsif op not in ('commit','expire') or op is null then return null;
  end if;

  if op in ('activate','settings','disable','commit','expire') then
    if p.revision::text is distinct from args->>'rev' then return null; end if;
    if op in ('disable','expire') then
      update director_notify.pilot set device=null,enabled=null,baseline=null,checked_at=null,
        sent_at=null,revision=gen_random_uuid(),token=null where singleton;
    elsif op='settings' then
      if p.device is null then return null; end if;
      update director_notify.pilot set enabled=args->'enabled',revision=gen_random_uuid() where singleton;
    else
      if op='commit' and p.device is null then return null; end if;
      update director_notify.pilot set
        device=case when op='activate' then args->'device' else device end,
        enabled=case when op='activate' then args->'enabled' else enabled end,
        baseline=args->'baseline',checked_at=(args->>'at')::timestamptz,
        sent_at=case when args->>'sent'='true' then t else sent_at end,
        revision=gen_random_uuid() where singleton;
    end if;
    return 'true'::jsonb;
  end if;

  if p.keys is null then
    if not (args ? 'keys') then return null; end if;
    update director_notify.pilot set keys=args->'keys' where singleton returning * into p;
  end if;
  if op='claim' or args->>'inputs'='true' then
    select day,kickoff into j,k from private.director_calendar
      where kickoff>t and day between 17 and 38 order by kickoff limit 1;
    select m.captured_at, (select coalesce(jsonb_agg(e||jsonb_build_object('name',x->>'name')),'[]'::jsonb)
      from jsonb_array_elements(m.payload->'history'->'events') e
      join jsonb_array_elements(m.payload->'players') x on x->>'id'=e->>'playerId'
      where e->>'from'='4776132') into snapshot_at,events
      from public.mister_market_public m where m.league_id='649733' and m.season='2026-27' and m.visible
      and m.payload->'history'->>'reconciliation'='minimum_confirmed'
      and exists(select from jsonb_array_elements(m.payload->'managers') a
        where a->>'participantId'='1' and a->>'id'='4776132' and a->>'name'='Ernesto');
    if events is null then raise exception 'market unavailable'; end if;
    packet:=jsonb_build_object('at',t,'date',(t at time zone 'Europe/Madrid')::date,
      'events',events,'day',j,'kickoff',k,'marketAt',snapshot_at,
      'data',case when j is not null then private.director_lock_inputs(j,k)-'preview' end);
  end if;
  return jsonb_build_object('rev',p.revision,'keys',p.keys,'device',p.device,'enabled',p.enabled,
    'baseline',p.baseline,'dry',p.dry,'packet',packet);
end $$;
revoke all on function director_notify.io(text,jsonb) from public,anon,authenticated;
grant execute on function director_notify.io(text,jsonb) to service_role;

create function public.director_push_io(op text,args jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select director_notify.io(op,args)
$$;
revoke all on function public.director_push_io(text,jsonb) from public,anon,authenticated;
grant execute on function public.director_push_io(text,jsonb) to service_role;
select cron.schedule('cuban-league-director-push-pilot','*/5 * * * *','select director_notify.queue()');
notify pgrst,'reload schema';
