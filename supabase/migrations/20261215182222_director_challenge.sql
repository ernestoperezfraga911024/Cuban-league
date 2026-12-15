-- Frozen sports choices. No budgets, editorial text, private pick or client writes.
create table public.director_challenge (
  day smallint not null check(day between 17 and 38),
  kickoff timestamptz not null,
  participant_id smallint not null check(participant_id between 1 and 19),
  frozen_at timestamptz not null check(frozen_at>=kickoff-interval '1 hour' and frozen_at<kickoff),
  squad jsonb not null,
  plans jsonb not null,
  primary key (day,kickoff,participant_id)
);
alter table public.director_challenge enable row level security;
revoke all on public.director_challenge from public,anon,authenticated,service_role;
grant select on public.director_challenge to anon,authenticated;

-- Only completed locks. A superseded kickoff must never release an old draft.
create policy league_after_lock on public.director_challenge for select to anon,authenticated
 using (participant_id between 2 and 19 and kickoff<=now() and exists (
   select 1 from public.director_league_sports s cross join lateral jsonb_array_elements(s.calendar) c
   where s.season='2026-27' and (c->>'day')::int=day and (c->>'kickoff')::timestamptz=kickoff));
create policy owner_after_lock on public.director_challenge for select to authenticated
 using (participant_id=1 and kickoff<=now() and exists (
   select 1 from private.director_calendar c
   where c.day=director_challenge.day and c.kickoff=director_challenge.kickoff));

-- Only the original owner's RLS can see the final report. Return just the
-- selected IDs, never the report itself. This history has no five-round limit.
create function public.get_director_challenge() returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'kickoff',d.kickoff,'participant_id',1,
   'frozen_at',d.frozen_at,'squad',d.squad,'plans',d.plans,
   'pick',jsonb_build_array(r.report#>>'{pick,captain}')||
       (select jsonb_agg(x->>'id' order by i) from jsonb_array_elements(r.report#>'{pick,xi}') with ordinality a(x,i))
   ) order by d.kickoff),'[]'::jsonb)
 from public.director_challenge d join private.director_reports r using(day,kickoff)
 join private.director_calendar c using(day,kickoff)
 where d.participant_id=1 and d.kickoff<=now() and r.stage=1
$$;
revoke all on function public.get_director_challenge() from public,anon,service_role;
grant execute on function public.get_director_challenge() to authenticated;

-- Preserve all original checks, idempotence and the immutable director-v1
-- format. Only the final pre-kickoff receipt can carry the separate batch.
alter function private.save_director(jsonb) rename to save_director_v1;
create function private.save_director(p jsonb) returns text
language plpgsql security invoker set search_path='' as $$
declare
  receipt text; d integer; k timestamptz; stamp timestamptz; market jsonb;
  item jsonb; pid integer; manager text; roster jsonb; choices jsonb; plan jsonb;
  saved integer:=0;
begin
  if not (p ? 'challenge') then return private.save_director_v1(p); end if;
  if (p->>'stage')::int is distinct from 1 then raise exception 'invalid_challenge_stage'; end if;
  receipt:=private.save_director_v1(p-'challenge');
  if receipt<>'saved' then return receipt; end if;
  d:=(p->>'day')::int; k:=(p->>'kickoff')::timestamptz;
  select created_at into stamp from private.director_reports where day=d and stage=1 and kickoff=k;
  if jsonb_typeof(p->'challenge') is distinct from 'array' or
     exists(select 1 from public.matchday_stats where season='2026/27' and matchday=d and published)
     then return 'saved_without_challenge'; end if;
  select payload into market from public.mister_market_public where visible and league_id='649733'
    and season='2026-27' and (payload->>'capturedAt')::timestamptz=(p->>'marketAt')::timestamptz;
  for item in select value from jsonb_array_elements(p->'challenge') loop
    -- A malformed team must not prevent the other teams or private report.
    begin
      pid:=(item->>'id')::int;
      if pid not between 1 and 19 or pid is null then continue; end if;
      select m->>'id' into strict manager from jsonb_array_elements(market->'managers') m
        where m->>'participantId'=pid::text;
      if manager is null or (pid=1) is distinct from (manager='4776132') then continue; end if;
      select jsonb_object_agg(x->>'id',jsonb_build_array(x->>'position',
        case when (x->>'value')::bigint<5000000 then 3 when (x->>'value')::bigint<=10000000 then 2 else 1.5 end,
        case when item->'clubs'->>(x->>'id') ~ '^[a-z-]{2,32}$' then item->'clubs'->>(x->>'id') end))
      into roster from jsonb_array_elements(market->'players') x where x->>'ownerId'=manager
        and x->>'id' ~ '^[0-9]{1,9}$' and x->>'position' in ('PT','DF','MC','DL') and x->>'value' is not null;
      choices:=item->'plans';
      if roster is null or jsonb_typeof(choices) is distinct from 'object' or
         choices-array['balanced','safe','bold']<>'{}'::jsonb or
         (choices<>'{}' and not (choices ? 'balanced')) then continue; end if;
      for plan in select value from jsonb_each(choices) loop
        if jsonb_typeof(plan) is distinct from 'array' or jsonb_array_length(plan)<>12
           or (select count(distinct x) from jsonb_array_elements_text(plan-0) x)<>11
           or exists(select 1 from jsonb_array_elements(plan-0) x where jsonb_typeof(x)<>'string' or not (roster ? (x#>>'{}')))
           or (plan->0<>'null' and (jsonb_typeof(plan->0)<>'string' or not ((plan-0) ? (plan->>0))))
           then raise exception 'invalid_challenge'; end if;
      end loop;
      if pid=1 and (choices->'balanced' is distinct from
        jsonb_build_array(p#>>'{model,captain}')||(select jsonb_agg(x->>'id' order by i)
           from jsonb_array_elements(p#>'{model,xi}') with ordinality a(x,i))) then continue; end if;
      insert into public.director_challenge(day,kickoff,participant_id,frozen_at,squad,plans)
      values(d,k,pid,stamp,roster,choices);
      saved:=saved+1;
    exception when others then
      raise warning 'director challenge skipped a team (%)',sqlstate;
    end;
  end loop;
  return case when saved=19 then 'saved' else 'saved_challenge_'||saved end;
end $$;
revoke all on function private.save_director(jsonb) from public,anon,authenticated,service_role;
