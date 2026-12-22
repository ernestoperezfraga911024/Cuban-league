-- A sparse, sports-only map, keyed by Mister ID and matchday. A missing
-- event history is unknown, never a reason to infer an isolated goal.
create or replace function private.refresh_director_scores() returns void
language sql security invoker set search_path='' as $$
  insert into private.director_scoring(packet)
  select jsonb_build_object('season','2026-27','at',max(t.read_at),'cards',jsonb_object_agg(t.id,t.scores),
    'highlights',coalesce(jsonb_object_agg(t.id,t.events) filter(where t.events is not null and t.complete),'{}'::jsonb),
    'unavailable',coalesce(jsonb_object_agg(t.id,t.days) filter(where t.days is not null),'{}'::jsonb))
  from (
    select h.id,h.read_at,coalesce(string_agg((r->>0)||':'||
      case when r->>1 is not null then (r->>1)||case when r->>4='bench' then 'b' when r->>4='jersey' then 's' else '' end
        when r->>4 in ('red:not-played','injury','red','five','double') then 'x' else 'u' end||':'||(r->>2),
      ',' order by (r->>0)::int) filter(where r->>3='played' and r->>2<>''),'') scores,
      jsonb_agg((r->>0)::int order by (r->>0)::int) filter(where r->>3='played' and r->>2<>''
        and r->1='null'::jsonb and r->>4 in ('injury','red','five','double')
        and (r->>0)::int between 1 and 38) days,
      jsonb_object_agg(r->>0,flags) filter(where flags<>'' and counted) events,
      bool_and(flags is not null) filter(where counted) complete
    from private.director_scorecards h cross join lateral jsonb_array_elements(h.card->'rows') r
    cross join lateral (select r->>3='played' and r->>2<>'' and r->>1 is not null
      and (r->>0)::int between 1 and 38 as counted) a
    cross join lateral (select case when counted and jsonb_typeof(r->5)='array' then
      regexp_replace(private.director_action_flags(r->5),'[^gpas]','','g') end flags offset 0) f
    group by h.id,h.read_at
  ) t having count(*)>0
  on conflict(singleton) do update set packet=excluded.packet
$$;
revoke all on function private.refresh_director_scores() from public,anon,authenticated,service_role;
-- Public highlights require the same player and a scored appearance.
-- Reject the whole player's block if any day or symbol is inconsistent.
create or replace function private.publish_director_sports() returns void
language sql security invoker set search_path='' as $$
 with clubs(team) as (
   select unnest(array['alaves','athletic-club','atletico-madrid','celta-vigo','deportivo-la-coruna','elche',
    'espanyol','fc-barcelona','getafe','levante','malaga','osasuna','racing-santander','rayo-vallecano',
    'real-betis','real-madrid','real-sociedad','sevilla','valencia','villarreal'])
 ), notes as (
   select (s.packet->>'at')::timestamptz observed,s.packet->'unavailable' excluded_days,s.packet->'highlights' highlights,
     (select jsonb_object_agg(id,v) from jsonb_each_text(s.packet->'cards') x(id,v)
      where id ~ '^[1-9][0-9]{0,8}$' and
        (v='' or v ~ '^[0-9]{1,2}:(x|u|-?[0-9]{1,2}[bs]?):[0-9]{1,6}(,[0-9]{1,2}:(x|u|-?[0-9]{1,2}[bs]?):[0-9]{1,6})*$')) cards
   from private.director_scoring s where s.singleton and s.packet->>'season'='2026-27'
 ), eligible as (
   select notes.observed,notes.cards,
     coalesce((select jsonb_object_agg(id,items) from (
       select id,jsonb_object_agg(d,flags) items
       from jsonb_each(case when jsonb_typeof(notes.highlights)='object' then notes.highlights else '{}' end) h(id,raw)
       cross join lateral jsonb_each(case when jsonb_typeof(raw)='object' then raw else '{}' end) e(d,flags)
       where notes.cards ? id
       group by id having bool_and(
         d ~ '^([1-9]|[12][0-9]|3[0-8])$' and flags::text ~ '^"[gpas]{1,11}"$'
         and case when d ~ '^[0-9]{1,2}$' then (notes.cards->>id) ~ ('(^|,)'||d||':-?[0-9]{1,2}[bs]?:') else false end)
     ) ok),'{}'::jsonb) highlights,
     coalesce((select jsonb_object_agg(id,days) from (
       select id,jsonb_agg(distinct d order by d) days
       from jsonb_each(notes.excluded_days) u(id,items)
       cross join lateral jsonb_array_elements(case when jsonb_typeof(items)='array' then items else '[]' end) a(d)
       where notes.cards ? id and d::text ~ '^([1-9]|[12][0-9]|3[0-8])$'
         and (','||(notes.cards->>id)) like ('%,'||d::text||':x:%')
       group by id
     ) valid),'{}'::jsonb) unavailable
   from notes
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
 select '2026-27',jsonb_build_object('season','2026-27','at',notes.observed,'cards',notes.cards,'unavailable',notes.unavailable,'highlights',notes.highlights),
   coalesce((select jsonb_agg(jsonb_build_object('day',day,'kickoff',kickoff,'games',games) order by kickoff) from slates),'[]'),
   goals.venues,goals.venue_at
 from eligible notes left join goals on true where notes.observed is not null and notes.cards is not null
 on conflict(season) do update set scoring=excluded.scoring,calendar=excluded.calendar,
   venues=excluded.venues,venue_at=excluded.venue_at
$$;
revoke all on function private.publish_director_sports() from public,anon,authenticated,service_role;

-- Refuse to replace a different score snapshot or to lose existing history.
do $$
declare prior jsonb;
begin
  select packet into prior from private.director_scoring where singleton for update;
  perform private.refresh_director_scores();
  if exists (
    select from private.director_scoring s
    left join public.director_league_sports l on l.season=s.packet->>'season'
    where s.singleton and (
      (prior is not null and prior-'highlights' is distinct from s.packet-'highlights')
      or l.scoring is distinct from s.packet)
  ) then
    raise exception 'director_highlights_snapshot_mismatch';
  end if;
end $$;
