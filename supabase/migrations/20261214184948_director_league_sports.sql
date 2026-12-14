-- A profile choice is not authentication. Serve the SAME read-only sporting
-- data to every viewer. No owner, roster, balance, reports or client writes.
create table public.director_league_sports (
  season text primary key check(season='2026-27'),
  scoring jsonb not null,
  calendar jsonb not null,
  venues jsonb,
  venue_at timestamptz
);
alter table public.director_league_sports enable row level security;
revoke all on public.director_league_sports from public,anon,authenticated,service_role;
grant select on public.director_league_sports to anon,authenticated;
create policy sports_read on public.director_league_sports for select to anon,authenticated
  using (season='2026-27');

-- Rebuild the allowlist on the server, never forward a private input object.
-- Reuse compact scores once per update, never scan the raw receipts per visitor.
create function private.publish_director_sports() returns void
language sql security invoker set search_path='' as $$
 with clubs(team) as (
   select unnest(array['alaves','athletic-club','atletico-madrid','celta-vigo','deportivo-la-coruna','elche',
    'espanyol','fc-barcelona','getafe','levante','malaga','osasuna','racing-santander','rayo-vallecano',
    'real-betis','real-madrid','real-sociedad','sevilla','valencia','villarreal'])
 ), notes as (
   select (s.packet->>'at')::timestamptz observed,
     (select jsonb_object_agg(id,v) from jsonb_each_text(s.packet->'cards') x(id,v)
      where id ~ '^[1-9][0-9]{0,8}$' and
        (v='' or v ~ '^[0-9]{1,2}:(x|u|-?[0-9]{1,2}[bs]?):[0-9]{1,6}(,[0-9]{1,2}:(x|u|-?[0-9]{1,2}[bs]?):[0-9]{1,6})*$')) cards
   from private.director_scoring s where s.singleton and s.packet->>'season'='2026-27'
 ), slates as (
   select c.day,c.kickoff,jsonb_agg(jsonb_build_array(g->>0,g->>1,(g->>2)::timestamptz) order by n) games
   from private.director_calendar c cross join lateral jsonb_array_elements(c.games) with ordinality x(g,n)
   where g->>0 in (select team from clubs) and g->>1 in (select team from clubs)
   group by c.day,c.kickoff having count(*)=10
 ), goals as (
   select d.venue_at, (select jsonb_object_agg(team,jsonb_build_object('home',v->'home','away',v->'away'))
     from jsonb_each(d.venues) t(team,v) where team in (select team from clubs)
     and (v->'home')::text ~ '^\[[0-9]{1,3}, [0-9]{1,3}, [0-9]{1,3}\]$'
     and (v->'away')::text ~ '^\[[0-9]{1,3}, [0-9]{1,3}, [0-9]{1,3}\]$'
     having count(*)=20) venues
   from private.director_context d where d.singleton
 )
 insert into public.director_league_sports(season,scoring,calendar,venues,venue_at)
 select '2026-27',jsonb_build_object('season','2026-27','at',notes.observed,'cards',notes.cards),
   coalesce((select jsonb_agg(jsonb_build_object('day',day,'kickoff',kickoff,'games',games) order by kickoff) from slates),'[]'),
   goals.venues,goals.venue_at
 from notes left join goals on true where notes.observed is not null and notes.cards is not null
 on conflict(season) do update set scoring=excluded.scoring,calendar=excluded.calendar,
   venues=excluded.venues,venue_at=excluded.venue_at
$$;
revoke all on function private.publish_director_sports() from public,anon,authenticated,service_role;

create function private.director_sports_changed() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 perform private.publish_director_sports();
 return null;
exception when others then
 -- Do not roll back a successful market, calendar or scorecard read if this
 -- optional cache fails. Never print the input or the private error detail.
 raise warning 'director_league_sports refresh failed (%)',sqlstate;
 return null;
end $$;
revoke all on function private.director_sports_changed() from public,anon,authenticated,service_role;
create trigger director_sports_scores after insert or update on private.director_scoring
 for each row execute function private.director_sports_changed();
create trigger director_sports_calendar after insert or update or delete on private.director_calendar
 for each statement execute function private.director_sports_changed();
create trigger director_sports_venues after update of venues,venue_at on private.director_context
 for each row when (new.venues is distinct from old.venues or new.venue_at is distinct from old.venue_at)
 execute function private.director_sports_changed();
select private.publish_director_sports();
