-- Public sports only. No change to the authenticated pilot, its keys, schedule or private inputs.
create table director_notify.league_devices (
  endpoint_hash bytea primary key,
  device jsonb not null,
  participant integer not null check(participant between 2 and 19),
  manager text not null,
  enabled jsonb not null check(jsonb_typeof(enabled)='array' and jsonb_array_length(enabled) between 1 and 9),
  price_limit bigint check(price_limit between 1 and 9999999999),
  revision uuid not null default gen_random_uuid(),
  confirmed boolean not null default false,
  baseline jsonb,
  checked_at timestamptz,
  tested_at timestamptz not null default clock_timestamp()
);
create table director_notify.league_signer (
  singleton boolean primary key default true check(singleton),
  keys jsonb, window_start timestamptz, attempts integer not null default 0
);
insert into director_notify.league_signer(singleton) values(true);
create table director_notify.league_jobs (
  bucket integer primary key check(bucket between 0 and 5),
  token uuid, queued_at timestamptz, dry boolean, request_id bigint
);
insert into director_notify.league_jobs(bucket) select generate_series(0,5);
alter table director_notify.league_devices enable row level security;
alter table director_notify.league_signer enable row level security;
alter table director_notify.league_jobs enable row level security;
revoke all on director_notify.league_devices,director_notify.league_signer,director_notify.league_jobs
  from public,anon,authenticated,service_role;

create function director_notify.league_queue(probe boolean default false) returns integer
language plpgsql security invoker set search_path='' as $$
declare
  t timestamptz:=clock_timestamp(); j director_notify.league_jobs; ticket uuid; req bigint; n int:=0;
  latest timestamptz;
begin
  delete from director_notify.league_devices where not confirmed and tested_at<t-interval '5 minutes';
  if not probe and not exists(select from director_notify.league_devices where confirmed) then return 0; end if;
  select greatest((select max(published_at) from public.mister_market_public where visible),
    (select max(created_at) from public.director_daily),(select max(published_at) from public.forecast_season_public),
    (select max(published_at) from public.forecast_health_public),(select max(venue_at) from public.director_league_sports))
    into latest;
  for j in select * from director_notify.league_jobs where queued_at is null or queued_at<t-interval '90 seconds'
    order by bucket for update skip locked loop
    if not probe and not exists(select from director_notify.league_devices d
      where d.confirmed and (d.participant-2)/3=j.bucket and
      (d.checked_at is null or d.checked_at<t-interval '30 minutes' or d.checked_at<latest)) then continue; end if;
    ticket:=gen_random_uuid();
    select net.http_post(url:='https://pyahosamoisqcbpvzwka.supabase.co/functions/v1/director-league-push',
      body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=60000) into req;
    update director_notify.league_jobs set token=ticket,queued_at=t,dry=probe,request_id=req where bucket=j.bucket;
    n:=n+1;
  end loop;
  return n;
end $$;
revoke all on function director_notify.league_queue(boolean) from public,anon,authenticated,service_role;

-- Build only the sports packet. Never include administrative previews, private balances or offers.
create function director_notify.league_packet(t timestamptz) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare j integer; k timestamptz; today date:=(t at time zone 'Europe/Madrid')::date; result jsonb;
begin
  select day,kickoff into j,k from private.director_calendar
    where kickoff>t and day between 17 and 38 order by kickoff limit 1;
  select jsonb_build_object('at',t,'date',today,'day',j,'kickoff',k,'marketAt',m.captured_at,
    'events',coalesce((select jsonb_agg(e||jsonb_build_object('name',x->>'name'))
      from jsonb_array_elements(m.payload->'history'->'events') e
      join jsonb_array_elements(m.payload->'players') x on x->>'id'=e->>'playerId'
      where e->>'date' between (today-1)::text and today::text),'[]'::jsonb),
    'board',jsonb_build_object(
      'managers',m.payload->'managers',
      'players',(select jsonb_agg(jsonb_build_object('id',x->'id','ownerId',x->'ownerId',
        'position',x->'position','clause',x->'clause')) from jsonb_array_elements(m.payload->'players') x),
      'events',coalesce((select jsonb_agg(e-'reference') from jsonb_array_elements(m.payload->'history'->'events') e
        where e->>'date' between (today-1)::text and today::text),'[]'::jsonb),
      'priceDays',coalesce((select jsonb_agg(to_jsonb(q)) from
        (select day,captured_at,prices from public.director_price_days order by day desc limit 7) q),'[]'::jsonb),
      'health',coalesce((select jsonb_agg(jsonb_build_object('team',h.team,'player_id',h.player_id,
        'published_at',h.published_at,'detail',h.payload->'detail','status',h.payload->'status',
        'matchday',h.payload->'matchday','season',h.payload->'season'))
        from public.forecast_health_public h where h.payload->>'matchday'=j::text),'[]'::jsonb)),
    'data',case when j is not null then private.director_lock_inputs(j,k)-'preview' end)
    into result from public.mister_market_public m where m.league_id='649733' and m.season='2026-27'
    and m.visible and m.payload->'history'->>'reconciliation'='minimum_confirmed'
    and m.captured_at>t-interval '24 hours' and m.captured_at<=t+interval '5 minutes';
  if result is null then raise exception 'market unavailable'; end if;
  return result;
end $$;
revoke all on function director_notify.league_packet(timestamptz) from public,anon,authenticated,service_role;

-- The only public wrapper is service-only. Browser actions require the whole browser
-- subscription including its auth secret. A profile ID alone never reads or changes a device.
create function director_notify.league_io(op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  t timestamptz:=clock_timestamp(); d director_notify.league_devices; job director_notify.league_jobs;
  addr text:=args->'device'->>'endpoint'; digest bytea; who int; manager_id text; signing jsonb;
  batch jsonb; stamp uuid; prefs jsonb; cap bigint;
begin
  if op='claim' then
    update director_notify.league_jobs set token=null where token=(args->>'ticket')::uuid
      and queued_at>t-interval '65 seconds' returning * into job;
    if not found then return null; end if;
    if not job.dry then
      select jsonb_agg(jsonb_build_object('id',participant,'managerId',manager,'rev',revision,
        'limit',price_limit,'device',device,'enabled',enabled,'baseline',baseline))
      into batch from (select * from director_notify.league_devices
        where confirmed and (participant-2)/3=job.bucket order by checked_at nulls first limit 18) w;
    end if;
    select keys into signing from director_notify.league_signer;
    return jsonb_build_object('packet',director_notify.league_packet(t),'keys',signing,
      'group',job.bucket,'dry',job.dry,'devices',coalesce(batch,'[]'::jsonb));
  end if;
  if op in ('confirm','commit','expire','current') then
    stamp:=(args->>'rev')::uuid;
    if op='expire' then
      delete from director_notify.league_devices where revision=stamp;
    elsif op='confirm' then
      update director_notify.league_devices set confirmed=true,revision=gen_random_uuid() where revision=stamp and not confirmed;
    elsif op='current' then
      perform 1 from director_notify.league_devices where confirmed and revision=stamp;
    else
      update director_notify.league_devices set baseline=args->'baseline',checked_at=(args->>'at')::timestamptz,
        revision=gen_random_uuid() where revision=stamp and confirmed and manager=args->'baseline'->>'managerId';
    end if;
    return to_jsonb(found);
  end if;
  who:=(args->>'id')::int;
  if who is null or who not between 2 and 19 or op is null or op not in ('status','activate','test','settings','disable')
    then return null; end if;
  if op='status' and args->'keys'->>'publicKey' is not null then
    update director_notify.league_signer set keys=args->'keys' where keys is null;
  end if;
  select keys into signing from director_notify.league_signer;
  if signing is null then return null; end if;
  if addr is not null then
    digest:=sha256(convert_to(addr,'UTF8'));
    select * into d from director_notify.league_devices where endpoint_hash=digest for update;
    if d.endpoint_hash is not null and d.device is distinct from args->'device' then return null; end if;
  end if;
  if op='status' then
    return jsonb_build_object('publicKey',signing->>'publicKey','active',coalesce(d.confirmed,false),
      'same',coalesce(d.confirmed and d.participant=who,false),
      'other',case when d.confirmed and d.participant<>who then d.participant end,
      'enabled',case when d.confirmed and d.participant=who then d.enabled end,
      'limit',case when d.confirmed and d.participant=who then d.price_limit end);
  end if;
  if digest is null or (op<>'activate' and (d.participant is distinct from who or not d.confirmed)) then return null; end if;
  if op='disable' then
    delete from director_notify.league_devices where revision=d.revision;
    return 'true'::jsonb;
  elsif op='test' then
    if d.tested_at>t-interval '30 seconds' then return '{"wait":true}'::jsonb; end if;
    update director_notify.league_devices set tested_at=t where revision=d.revision;
    return jsonb_build_object('keys',signing,'rev',d.revision);
  end if;
  prefs:=args->'enabled'; cap:=(args->>'limit')::bigint;
  if prefs is null or jsonb_typeof(prefs)<>'array' or jsonb_array_length(prefs) not between 1 and 9 or
    not (prefs <@ '["xi","captain","injury","ban","drop","clause","signing","protect","windfall"]'::jsonb)
    then return null; end if;
  if op='settings' then
    update director_notify.league_devices set enabled=prefs,price_limit=cap,revision=gen_random_uuid()
      where revision=d.revision;
    return 'true'::jsonb;
  end if;
  if d.endpoint_hash is not null or exists(select from director_notify.pilot where device->>'endpoint'=addr)
    then return null; end if;
  select x->>'id' into strict manager_id from public.mister_market_public m,
    jsonb_array_elements(m.payload->'managers') x where m.visible and m.league_id='649733' and m.season='2026-27'
    and x->>'participantId'=who::text and x->>'active' is distinct from 'false';
  update director_notify.league_signer set
    attempts=case when window_start is null or window_start<t-interval '5 minutes' then 1 else attempts+1 end,
    window_start=case when window_start is null or window_start<t-interval '5 minutes' then t else window_start end
    where attempts<60 or window_start<t-interval '5 minutes';
  if not found then return '{"wait":true}'::jsonb; end if;
  insert into director_notify.league_devices(endpoint_hash,device,participant,manager,enabled,price_limit)
    values(digest,args->'device',who,manager_id,prefs,cap) on conflict do nothing returning revision into stamp;
  if stamp is null then return null; end if;
  return jsonb_build_object('keys',signing,'rev',stamp);
end $$;
revoke all on function director_notify.league_io(text,jsonb) from public,anon,authenticated;
grant execute on function director_notify.league_io(text,jsonb) to service_role;
create function public.director_league_push_io(op text,args jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select director_notify.league_io(op,args)
$$;
revoke all on function public.director_league_push_io(text,jsonb) from public,anon,authenticated;
grant execute on function public.director_league_push_io(text,jsonb) to service_role;
select cron.schedule('cuban-league-director-push-primera','*/5 * * * *','select director_notify.league_queue()');
notify pgrst,'reload schema';
