-- A single previous publication per currently visible fixture. Never expose
-- the archive, author evidence, drafts or an arbitrary fixture lookup.
create function forecast_history.previous_publication()
returns table(team text, fixture_key text, current_at timestamptz, previous_at timestamptz, players jsonb)
language sql stable security definer set search_path = '' as $$
  select p.team, h.fixture_key, p.published_at, older.published_at,
    (select jsonb_agg(jsonb_build_object(
       'id', player->>'id', 'name', player->>'name', 'probability', player->'probability',
       'starter', player ? 'slot', 'alternative', player#>>'{alternative,id}',
       'source_summary', (select jsonb_agg(jsonb_build_object(
          'id', s->>'id', 'prediction', s->>'prediction', 'probability', s->'probability',
          'votes', s->'votes', 'ballots', s->'ballots'))
         from jsonb_array_elements(player->'source_summary') s)))
     from jsonb_array_elements((older.projection->'players') ||
              coalesce(older.projection->'candidates','[]'::jsonb)) player)
  from public.forecast_season_public p
  join public.forecast_history_public h on h.team=p.team and h.visible
    and h.fixture_key=p.payload->>'fixture_key'
  cross join lateral (
    select a.published_at, a.projection from forecast_history.snapshots a
    where a.team=p.team and a.fixture_key=h.fixture_key and a.published_at<p.published_at
    order by a.published_at desc, a.id desc limit 1
  ) older
  where p.status='published' and p.attempted_fixture_key=h.fixture_key
    and exists (select 1 from forecast_history.snapshots a
      where a.team=p.team and a.fixture_key=h.fixture_key and a.published_at=p.published_at)
$$;
revoke all on function forecast_history.previous_publication() from public, anon, authenticated;
grant execute on function forecast_history.previous_publication() to anon, authenticated;
-- Named, pre-resolved view. No USAGE on forecast_history or access to its tables.
create view public.forecast_previous_public with (security_invoker=true)
as select * from forecast_history.previous_publication();
revoke all on public.forecast_previous_public from public, anon, authenticated;
grant select on public.forecast_previous_public to anon, authenticated;
