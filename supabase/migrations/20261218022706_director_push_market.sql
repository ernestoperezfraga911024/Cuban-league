-- Extend only the already authenticated, private pilot reader. The last-XI
-- collector, its callers and the public projections keep their original contract.
create or replace function director_notify.io(op text, args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  p director_notify.pilot; t timestamptz:=clock_timestamp(); j int; k timestamptz;
  today date:=(t at time zone 'Europe/Madrid')::date;
  board jsonb;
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
      where e->>'from'='4776132'),
      jsonb_build_object(
        'managers',m.payload->'managers',
        'players',(select jsonb_agg(jsonb_build_object('id',x->'id','ownerId',x->'ownerId',
          'position',x->'position','clause',x->'clause')) from jsonb_array_elements(m.payload->'players') x),
        'events',coalesce((select jsonb_agg(e-'reference') from jsonb_array_elements(m.payload->'history'->'events') e
          where e->>'date' between (today-1)::text and today::text),'[]'::jsonb),
        'funds',(select jsonb_build_object('balance',c.balance,'estimate',c.display_estimate,'unit',c.display_unit,
          'marketAt',c.market_at,'observedAt',c.observed_at,'status',c.status)
          from private.director_context c where c.singleton and c.owner_id=p.owner_id
          and c.market_at=m.captured_at and c.observed_at>t-interval '12 hours'),
        'priceDays',coalesce((select jsonb_agg(to_jsonb(q)) from
          (select day,captured_at,prices from public.director_price_days order by day desc limit 7) q),'[]'::jsonb),
        'health',coalesce((select jsonb_agg(jsonb_build_object('team',h.team,'player_id',h.player_id,
          'published_at',h.published_at,'detail',h.payload->'detail','status',h.payload->'status',
          'matchday',h.payload->'matchday','season',h.payload->'season'))
          from public.forecast_health_public h where h.payload->>'matchday'=j::text),'[]'::jsonb)
      ) into snapshot_at,events,board
      from public.mister_market_public m where m.league_id='649733' and m.season='2026-27' and m.visible
      and m.payload->'history'->>'reconciliation'='minimum_confirmed'
      and exists(select from jsonb_array_elements(m.payload->'managers') a
        where a->>'participantId'='1' and a->>'id'='4776132' and a->>'name'='Ernesto');
    if events is null then raise exception 'market unavailable'; end if;
    packet:=jsonb_build_object('at',t,'date',today,'board',board,
      'events',events,'day',j,'kickoff',k,'marketAt',snapshot_at,
      'data',case when j is not null then private.director_lock_inputs(j,k)-'preview' end);
  end if;
  return jsonb_build_object('rev',p.revision,'keys',p.keys,'device',p.device,'enabled',p.enabled,
    'baseline',p.baseline,'dry',p.dry,'packet',packet);
end $$;
revoke all on function director_notify.io(text,jsonb) from public,anon,authenticated;
grant execute on function director_notify.io(text,jsonb) to service_role;
