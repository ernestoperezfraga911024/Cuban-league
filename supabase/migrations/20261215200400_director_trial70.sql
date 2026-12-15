-- One extra private selection per eligible one-hour lock. The baseline,
-- timestamp, squad, clubs and captain multipliers remain in the original lock.
create table private.director_trial70 (
  day smallint not null check(day between 17 and 21),
  kickoff timestamptz not null,
  participant_id smallint not null,
  plan jsonb not null check(jsonb_typeof(plan)='array' and jsonb_array_length(plan)=12),
  primary key(day,kickoff,participant_id),
  foreign key(day,kickoff,participant_id) references public.director_challenge(day,kickoff,participant_id)
);
alter table private.director_trial70 enable row level security;
revoke all on private.director_trial70 from public,anon,authenticated,service_role;
grant select on private.director_trial70 to authenticated;
-- The private calendar is itself restricted to the owner by RLS.
create policy owner_after_lock on private.director_trial70 for select to authenticated
 using (kickoff<=now() and exists (
   select 1 from private.director_calendar c
   where c.day=director_trial70.day and c.kickoff=director_trial70.kickoff));

-- The original writer only persists plans and the verified squad. It ignores
-- the sibling trial70 key and removes the challenge from the private report.
alter function private.save_director(jsonb) rename to save_director_challenge;
create function private.save_director(p jsonb) returns text
language plpgsql security invoker set search_path='' as $$
declare
  receipt text; d integer; k timestamptz; team record; alt jsonb;
begin
  receipt:=private.save_director_challenge(p);
  if (p->>'stage')::int<>1 or (p->>'day')::int not between 17 and 21
    or not (receipt='saved' or receipt ~ '^saved_challenge_[0-9]+$')
    or jsonb_typeof(p->'challenge') is distinct from 'array' then return receipt; end if;
  d:=(p->>'day')::int; k:=(p->>'kickoff')::timestamptz;
  for team in select participant_id,squad,plans from public.director_challenge
    where day=d and kickoff=k and plans ? 'balanced' loop
    begin
      select x->'trial70' into strict alt from jsonb_array_elements(p->'challenge') x
        where x->>'id'=team.participant_id::text and x->'plans'=team.plans;
      if jsonb_typeof(alt) is distinct from 'array' then continue; end if;
      if jsonb_array_length(alt)<>12 or alt->0 is distinct from team.plans->'balanced'->0
        or (alt->0<>'null'::jsonb and not ((alt-0) ? (alt->>0)))
        or (select count(distinct x) from jsonb_array_elements_text(alt-0) x)<>11
        or exists(select from jsonb_array_elements(alt-0) x
          where jsonb_typeof(x)<>'string' or not (team.squad ? (x#>>'{}')))
        or not (select count(*) filter(where pos='PT')=1
              and count(*) filter(where pos='DF') between 3 and 5
              and count(*) filter(where pos='MC') between 2 and 6
              and count(*) filter(where pos='DL')<=4
          from (select team.squad->x->>0 pos from jsonb_array_elements_text(alt-0) x) roles)
        then continue; end if;
      insert into private.director_trial70(day,kickoff,participant_id,plan) values(d,k,team.participant_id,alt);
    exception when others then
      raise warning 'director trial skipped a pair (%)',sqlstate;
    end;
  end loop;
  return receipt;
end $$;
revoke all on function private.save_director(jsonb) from public,anon,authenticated,service_role;

-- Owner-only comparison. Never read a private pick, commentary or balance.
create function public.get_director_trial70() returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'day',t.day,'kickoff',t.kickoff,'participant_id',t.participant_id,'frozen_at',d.frozen_at,
   'balanced',d.plans->'balanced','trial70',t.plan,
   'squad',(select jsonb_object_agg(key,value) from jsonb_each(d.squad)
            where (d.plans->'balanced') ? key or t.plan ? key))
   order by t.day,t.participant_id),'[]'::jsonb)
 from private.director_trial70 t join public.director_challenge d using(day,kickoff,participant_id)
 join private.director_calendar c using(day,kickoff)
 where t.kickoff<=now()
$$;
revoke all on function public.get_director_trial70() from public,anon,service_role;
grant execute on function public.get_director_trial70() to authenticated;
