-- Private dashboard only. Associate counts with the published revision, never
-- with a later failed read. Legacy failures did not compare the row contents.
CREATE OR REPLACE FUNCTION cl_monitor.catalog_summary()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select jsonb_build_object(
 'protection',(select jsonb_build_object(
    'at',extract(epoch from m.published_at)::bigint,
    'players',jsonb_array_length(m.payload->'players'),
    'clauses',jsonb_array_length(m.payload#>'{history,events}'),
    'feedCopies',(select jsonb_build_array(w.metrics->'ignoredFeedCards',w.metrics->'ignoredFeedRows')
      from mister_market.worker_runs w where w.mode='sync' and w.status='published'
        and w.revision=m.revision and w.metrics ?& array['ignoredFeedCards','ignoredFeedRows']
      order by w.started_at desc limit 1),
    'feedIssue',(select jsonb_build_array(extract(epoch from w.started_at)::bigint,
      case when w.error_code='duplicate_feed_card' then 'legacy' else 'conflict' end,
      w.started_at>m.published_at)
      from mister_market.worker_runs w where w.mode='sync' and w.status='failed'
        and w.error_code in ('duplicate_feed_card','feed_card_conflict','feed_event_changed')
        and w.started_at>=now()-interval '7 days' order by w.started_at desc limit 1),
    'blocked',exists(select from mister_market.worker_runs w where w.mode='sync'
       and w.started_at>m.published_at and w.status='failed'
       and w.error_code in ('missing_catalog_players','catalog_club_mismatch','catalog_absence_not_confirmed',
           'invalid_absence_evidence','unverified_history_player')),
    'archived',coalesce((select jsonb_agg(jsonb_build_array(h->>'id',h->>'name',h->>'club',
       (select count(*) from jsonb_array_elements(m.payload#>'{history,events}') e where e->>'playerId'=h->>'id'))
       order by h->>'name') from jsonb_array_elements(m.payload#>'{history,archivedPlayers}') h),'[]'::jsonb))
    from public.mister_market_public m where m.visible and m.league_id='649733' and m.season='2026-27'),
 'active',exists(select from pg_trigger where tgrelid='mister_market.worker_runs'::regclass
      and tgname='sync_catalog_after_market' and tgenabled in ('O','A')),
 'pending',coalesce((select pending from private.catalog_checks where status='ready' order by captured desc limit 1),'[]'::jsonb),
 'log',coalesce((select jsonb_agg(jsonb_build_array(extract(epoch from captured)::bigint,status,players,applied,
     jsonb_array_length(pending)) order by captured desc) from (select * from private.catalog_checks order by captured desc limit 48) q),'[]'::jsonb),
 'events',coalesce((select jsonb_agg(jsonb_build_array(kind,mid,item->>'display_name',item->>'club_id',
    item->>'previous',extract(epoch from captured)::bigint,item#>>'{proof,destination}') order by captured desc,mid)
    from (select * from private.catalog_ledger join private.catalog_checks using(revision) order by captured desc,mid limit 100) q),'[]'::jsonb))
$function$;
