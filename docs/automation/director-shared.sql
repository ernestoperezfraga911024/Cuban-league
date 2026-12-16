-- After director-last-xi.sql. Keep existing RPC signatures and RLS.
-- Historical reports are retained. No client or closing job needs a private preview.
create or replace function public.get_director_brief() returns jsonb
language sql stable security invoker set search_path='' as $$
  select public.get_director_context() || jsonb_build_object(
    'calendar',coalesce((select jsonb_agg(jsonb_build_object('day',day,'games',games,'kickoff',kickoff) order by kickoff)
      from private.director_calendar),'[]'),
    'scoring',(select packet from private.director_scoring))
$$;
revoke all on function public.get_director_brief() from public,anon,service_role;
grant execute on function public.get_director_brief() to authenticated;

create or replace function private.director_lock_inputs(j int,k timestamptz) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'market',jsonb_build_object('season',m.payload->'season','capturedAt',m.payload->'capturedAt',
      'managers',m.payload->'managers','players',(select jsonb_agg(p-array['photo','clause'] order by i)
        from jsonb_array_elements(m.payload->'players') with ordinality a(p,i))),
    'calendar',s.calendar,'scoring',s.scoring,
    'rows',(select jsonb_agg(jsonb_build_object('participant_name',r.participant_name,'matchday',r.matchday,
      'lineup',(select jsonb_agg(jsonb_build_object('position',p->'position','player_id',p->'player_id',
          'player_name',case when lower(trim(p->>'player_name'))='posición vacía' then 'posición vacía' end) order by i)
        from jsonb_array_elements(r.lineup) with ordinality a(p,i))) order by r.matchday,r.participant_name)
      from public.matchday_stats r where r.season='2026/27' and r.published and r.matchday<j
        and not coalesce(r.has_postponed_matches,false) and not coalesce(r.negative_balance_no_score,false)
        and jsonb_typeof(r.lineup)='array'),
    'forecasts',(select jsonb_agg(jsonb_build_object('team',f.team,'status',f.status,
      'matchday',f.payload->'matchday','season',f.payload->'season','home',f.payload->'home',
      'away',f.payload->'away','kickoff_at',f.payload->'kickoff_at','players',f.payload->'players',
      'candidates',f.payload->'candidates') order by f.team)
      from public.forecast_season_public f where f.status='published'),
    'health',coalesce((select jsonb_agg(jsonb_build_object('team',h.team,'player_id',h.player_id,
      'matchday',h.payload->'matchday','season',h.payload->'season','status',h.payload->'status')
      order by h.team,h.player_id) from public.forecast_health_public h),'[]'),
    'past',coalesce((select jsonb_agg(to_jsonb(g) order by g.kickoff_at desc,g.team)
      from (select matchday,team,home,away,kickoff_at,status,official_starters
        from public.forecast_history_public where season='2026-27' and visible and status='evaluated'
        order by kickoff_at desc,team limit 120) g),'[]'),
    'daily',(select to_jsonb(d) from public.director_daily d where d.season='2026-27' and d.day=j and d.kickoff=k))
  from public.mister_market_public m cross join public.director_league_sports s
  where m.league_id='649733' and m.season='2026-27' and m.visible and s.season=m.season
    and exists(select from private.director_calendar c where c.day=j and c.kickoff=k)
    and exists(select from jsonb_array_elements(s.calendar) c
      where (c->>'day')::int=j and (c->>'kickoff')::timestamptz=k)
    and not exists(select from public.matchday_stats r where r.season='2026/27' and r.matchday=j and r.published)
$$;
revoke all on function private.director_lock_inputs(int,timestamptz) from public,anon,authenticated,service_role;
