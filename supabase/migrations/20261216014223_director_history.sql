-- Keep the last pre-match daily publication. All daily decisions, style
-- comparisons and controls share the same transaction and server timestamp.
alter table public.director_challenge add column daily jsonb;
alter table public.director_challenge drop constraint director_challenge_check;
alter table public.director_challenge add constraint director_challenge_check check (
  frozen_at<kickoff and (daily is not null or frozen_at>=kickoff-interval '1 hour')
);
-- The existing RLS policies still require the confirmed kickoff to have passed.
-- Project just the sports fields. No private report, budgets or editorial text.
create function private.director_history_xi(plan jsonb, roster jsonb, info jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare
  ident text; players jsonb:='[]'; profile jsonb; seen text[]:='{}';
begin
  if jsonb_typeof(plan) is distinct from 'array' or jsonb_array_length(plan) not between 1 and 12
     or (plan->0 <> 'null' and (jsonb_typeof(plan->0)<>'string' or not ((plan-0) ? (plan->>0))))
     or exists (select from jsonb_array_elements(plan-0) x where jsonb_typeof(x)<>'string')
  then raise exception 'invalid_selection'; end if;
  for ident in select jsonb_array_elements_text(plan-0) loop
    profile:=info->ident;
    if ident=any(seen) or not (roster ? ident) or not coalesce(
       jsonb_typeof(profile)='array' and jsonb_typeof(profile->0)='string'
       and profile->>0 ~ '^[a-z0-9-]{1,100}$' and roster->ident->>2 ~ '^[a-z0-9-]{1,48}$'
       and (profile->1='null' or (jsonb_typeof(profile->1)='number' and (profile->>1)::numeric between 0 and 100)),false)
    then raise exception 'invalid_squad_identity'; end if;
    seen:=array_append(seen,ident);
    players:=players||jsonb_build_array(jsonb_build_object('id',ident,'player',profile->0,
      'team',roster->ident->2,'mult',roster->ident->1,'chance',profile->1));
  end loop;
  return jsonb_build_object('captain',plan->0,'xi',players);
end $$;
revoke all on function private.director_history_xi(jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;

alter function private.save_director_daily(jsonb) rename to save_director_daily_v1;
create function private.save_director_daily(batch jsonb) returns integer
language plpgsql security invoker set search_path='' as $$
declare
  saved integer; j integer:=(batch->>'day')::int; k timestamptz:=(batch->>'kickoff')::timestamptz;
  market jsonb; item jsonb; pid integer; manager text; roster jsonb; choices jsonb; plan jsonb;
  pick jsonb; baseline jsonb; alt jsonb; edit jsonb;
begin
  saved:=private.save_director_daily_v1(batch-'history');
  if saved=0 then return 0; end if;
  if jsonb_typeof(batch->'history') is distinct from 'array' or jsonb_array_length(batch->'history')<>19
     or (select count(distinct (h->>'id')::int) from jsonb_array_elements(batch->'history') h)<>19
     or not exists(select from private.director_calendar where day=j and kickoff=k)
     or exists(select from public.matchday_stats where season='2026/27' and matchday=j and published)
  then raise exception 'invalid_history_batch'; end if;
  select payload into strict market from public.mister_market_public
    where season='2026-27' and league_id='649733' and visible
    and (payload->>'capturedAt')::timestamptz=(batch->>'market_at')::timestamptz;
  for item in select value from jsonb_array_elements(batch->'history') loop
    pid:=(item->>'id')::int;
    select e into strict edit from jsonb_array_elements(batch->'reports') e where e->'id'=item->'id';
    select m->>'id' into strict manager from jsonb_array_elements(market->'managers') m
      where m->>'participantId'=pid::text;
    if manager is null or (pid=1) is distinct from (manager='4776132') then raise exception 'manager_mismatch'; end if;
    select jsonb_object_agg(x->>'id',jsonb_build_array(x->>'position',
      case when (x->>'value')::bigint<5000000 then 3 when (x->>'value')::bigint<=10000000 then 2 else 1.5 end,
      case when item->'clubs'->>(x->>'id') ~ '^[a-z0-9-]{1,48}$' then item->'clubs'->>(x->>'id') end))
    into roster from jsonb_array_elements(market->'players') x where x->>'ownerId'=manager
      and x->>'id' ~ '^[0-9]{1,12}$' and x->>'position' in ('PT','DF','MC','DL') and x->>'value' is not null;
    choices:=item->'plans';
    if roster is null or jsonb_typeof(choices) is distinct from 'object'
       or choices-array['balanced','safe','bold']<>'{}'::jsonb
       or (choices<>'{}' and choices->'balanced' is distinct from item->'model')
    then raise exception 'invalid_history_plans'; end if;
    baseline:=private.director_history_xi(item->'model',roster,item->'info');
    pick:=private.director_history_xi(item->'pick',roster,item->'info');
    if jsonb_array_length(pick->'xi')<>jsonb_array_length(baseline->'xi')
       or (jsonb_array_length(pick->'xi')=11) is distinct from (choices ? 'balanced')
       or (edit->'captain'<>'null' and edit->'captain' is distinct from pick->'captain')
       or (edit->'exclude'='[]' and ((item->'model')-0) is distinct from ((item->'pick')-0))
       or (edit->'exclude'='[]' and edit->'captain'='null' and baseline<>pick)
       or exists(select from jsonb_array_elements_text(edit->'exclude') x
         where not (((item->'model')-0) ? x) or (((item->'pick')-0) ? x))
    then raise exception 'decision_mismatch'; end if;
    for plan in select value from jsonb_each(choices) loop
      perform private.director_history_xi(plan,roster,item->'info');
      if jsonb_array_length(plan)<>12 then raise exception 'incomplete_plan'; end if;
    end loop;
    insert into public.director_challenge as old(day,kickoff,participant_id,frozen_at,squad,plans,daily)
    values(j,k,pid,now(),roster,choices,jsonb_build_object('model',baseline,'pick',pick))
    on conflict(day,kickoff,participant_id) do update set frozen_at=now(),squad=excluded.squad,
      plans=excluded.plans,daily=excluded.daily
      where old.kickoff>now() and old.frozen_at<now() and old.daily is not null;
    if not found then raise exception 'history_locked'; end if;
    if j between 17 and 21 then
      delete from private.director_trial70 where day=j and kickoff=k and participant_id=pid;
      alt:=item->'trial70';
      if alt is not null then
        perform private.director_history_xi(alt,roster,item->'info');
        if jsonb_array_length(alt)<>12 or alt->0 is distinct from choices->'balanced'->0 or
           not (select count(*) filter(where pos='PT')=1 and count(*) filter(where pos='DF') between 3 and 5
             and count(*) filter(where pos='MC') between 2 and 6 and count(*) filter(where pos='DL')<=4
             from (select roster->x->>0 pos from jsonb_array_elements_text(alt-0) x) roles)
        then raise exception 'invalid_trial'; end if;
        insert into private.director_trial70(day,kickoff,participant_id,plan) values(j,k,pid,alt);
      end if;
    end if;
  end loop;
  return saved;
end $$;
revoke all on function private.save_director_daily(jsonb) from public,anon,authenticated,service_role;

-- Keep the authenticated owner's roster and the comparison private.
create or replace function public.get_director_challenge() returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'kickoff',d.kickoff,'participant_id',1,
   'frozen_at',d.frozen_at,'squad',d.squad,'plans',d.plans,'daily',d.daily,
   'pick',jsonb_build_array(v.xi->'captain')||coalesce(
     (select jsonb_agg(x->>'id' order by i) from jsonb_array_elements(v.xi->'xi') with ordinality a(x,i)),'[]')
   ) order by d.kickoff),'[]'::jsonb)
 from public.director_challenge d join private.director_calendar c using(day,kickoff)
 left join private.director_reports r on r.day=d.day and r.kickoff=d.kickoff and r.stage=1
 cross join lateral (select coalesce(d.daily->'pick',r.report->'pick') xi) v
 where d.participant_id=1 and d.kickoff<=now() and v.xi is not null
$$;

-- Retire the one-hour writer and use the five previous daily picks for the private preview.
create or replace function private.save_director(p jsonb) returns text
language plpgsql security invoker set search_path='' as $$
begin
  if coalesce((p->>'stage')::int,0) not in (48,25) then raise exception 'retired_stage'; end if;
  return private.save_director_v1(p);
end $$;
alter function private.director_packet(integer,integer) rename to director_packet_legacy;
create function private.director_packet(p_day integer,p_stage integer) returns jsonb
language sql stable security invoker set search_path='' as $$
 select private.director_packet_legacy(p_day,p_stage) ||
   jsonb_build_object('previous',case when p_stage=48 then coalesce((
     select jsonb_agg(record order by kickoff desc) from (
       select d.kickoff,d.daily||jsonb_build_object('day',d.day,'kickoff',d.kickoff) as record
       from public.director_challenge d join private.director_calendar c using(day,kickoff)
       where d.participant_id=1 and d.daily is not null and d.kickoff<=now()
       order by d.kickoff desc limit 5) closed),'[]') else '[]' end)
 where p_stage in (48,25)
$$;
revoke all on function private.director_packet(integer,integer) from public,anon,authenticated,service_role;
create or replace function public.get_director_trial70() returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'day',t.day,'kickoff',t.kickoff,'participant_id',t.participant_id,'frozen_at',d.frozen_at,'from_daily',d.daily is not null,
   'balanced',d.plans->'balanced','trial70',t.plan,
   'squad',(select jsonb_object_agg(key,value) from jsonb_each(d.squad)
            where (d.plans->'balanced') ? key or t.plan ? key))
   order by t.day,t.participant_id),'[]'::jsonb)
 from private.director_trial70 t join public.director_challenge d using(day,kickoff,participant_id)
 join private.director_calendar c using(day,kickoff)
 where t.kickoff<=now()
$$;
