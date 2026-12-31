-- Keep existing signatures and privileges. No data rewrite or schedule changes.
CREATE OR REPLACE FUNCTION mister_market.stage(p_archive bytea, p_raw_sha256 text, p_raw_bytes integer, p_payload jsonb, p_expected_revision text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a text:=encode(sha256(p_archive),'hex'); r text:=encode(sha256(convert_to(p_payload::text,'UTF8')),'hex');
 old public.mister_market_public; x jsonb; seen text[]:='{}'; manager_ids text[]; participant_ids text[]; player_ids text[];
begin
 perform pg_advisory_xact_lock(649733,202627);
 if p_payload is null or not(p_payload @> '{"leagueId":"649733","season":"2026-27"}'::jsonb) or (p_payload->>'schemaVersion') not in ('1','2')
  or (p_payload->>'snapshotHash') is null or (p_payload->>'snapshotHash') !~ '^[a-f0-9]{64}$'
  or (p_payload->>'capturedAt') is null or (p_payload->>'capturedAt')::timestamptz>now()+interval '5 minutes'
  or jsonb_typeof(p_payload->'managers') is distinct from 'array' or jsonb_array_length(p_payload->'managers')<>20
  or jsonb_typeof(p_payload->'players') is distinct from 'array' or jsonb_array_length(p_payload->'players') not between 100 and 2000
  or not coalesce((p_payload->>'schemaVersion'='1' and p_payload->'history' @> '{"source":"player_profiles","completeSeason":false,"reconciliation":"pending"}'::jsonb) or (p_payload->>'schemaVersion'='2' and p_payload->'history' @> '{"source":"reconciled","completeSeason":false,"reconciliation":"minimum_confirmed"}'::jsonb),false)
  or jsonb_typeof(p_payload->'history'->'events') is distinct from 'array'
 then raise exception 'invalid_market_projection'; end if;
 select array_agg(value->>'id'),array_agg(value->>'participantId') into manager_ids,participant_ids from jsonb_array_elements(p_payload->'managers');
 if (select count(distinct v) from unnest(manager_ids) v)<>20 or (select count(distinct v) from unnest(participant_ids) v)<>20 then raise exception 'ambiguous_manager_binding'; end if;
 for x in select value from jsonb_array_elements(p_payload->'players') loop
  if (x->>'id') is null or (x->>'id')=any(seen) or (x->>'id') !~ '^[1-9][0-9]*$'
   or (x->>'value') is null or (x->>'value') !~ '^[0-9]+$' or (x->>'value')::numeric>9007199254740991
   or (x->>'position') is null or (x->>'position') not in ('PT','DF','MC','DL')
   or not(x ? 'ownerId') or not(x ? 'clause')
   or (x->>'ownerId' is null and x->>'clause' is not null)
   or (x->>'ownerId' is not null and (not(x->>'ownerId'=any(manager_ids)) or x->>'clause' is null or (x->>'clause') !~ '^[0-9]+$' or (x->>'clause')::numeric>9007199254740991))
  then raise exception 'invalid_market_player'; end if;
  seen:=array_append(seen,x->>'id');
 end loop;
 select * into old from public.mister_market_public where league_id='649733' and season='2026-27' for update;
 -- Current market and historical identities are disjoint. Only a previously
 -- free player, or the same previously archived identity, may resolve an event.
 if p_payload->'history' ? 'archivedPlayers' and (
    p_payload->>'schemaVersion'<>'2' or jsonb_typeof(p_payload#>'{history,archivedPlayers}') is distinct from 'array'
 ) then raise exception 'invalid_archived_players'; end if;
 for x in select value from jsonb_array_elements(p_payload#>'{history,archivedPlayers}') loop
  if (x->>'id') is null or (x->>'id')=any(seen) or not exists (
    select from jsonb_array_elements(old.payload->'players') p
     where p->'ownerId'='null'::jsonb and p->'clause'='null'::jsonb
       and (p - array['ownerId','clause','value'])=x
    union all
    select from jsonb_array_elements(old.payload#>'{history,archivedPlayers}') h where h=x
  ) or not exists (
    select from jsonb_array_elements(p_payload#>'{history,events}') e where e->>'playerId'=x->>'id'
  ) then raise exception 'invalid_archived_identity'; end if;
  seen:=array_append(seen,x->>'id');
 end loop;
 player_ids:=seen;seen:='{}';
 for x in select value from jsonb_array_elements(p_payload->'history'->'events') loop
  if (x->>'reference') is null or (x->>'reference')=any(seen) or not coalesce(x->>'playerId'=any(player_ids),false)
   or not coalesce(x->>'from'=any(manager_ids),false) or not coalesce(x->>'to'=any(manager_ids),false) or x->>'from'=x->>'to'
   or (x->>'amount') is null or (x->>'amount') !~ '^[0-9]+$' or (x->>'amount')::numeric>9007199254740991
   or not(x ? 'date') or ((x->>'date') is null and p_payload->>'schemaVersion'<>'2') or ((x->>'date') is not null and (x->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
  then raise exception 'invalid_clause_evidence'; end if;
  perform (x->>'date')::date;
  seen:=array_append(seen,x->>'reference');
 end loop;
 if old.revision is distinct from r and old.revision is distinct from p_expected_revision then raise exception 'market_revision_conflict'; end if;
 if old.captured_at is not null and (p_payload->>'capturedAt')::timestamptz<old.captured_at then raise exception 'stale_market_capture'; end if;
 -- Keep every occurrence, including repeated identical transfers. A pending
 -- date may become known. Existing dated references cannot change or disappear.
 if old.payload->>'schemaVersion'='2' and (
  exists (
   select e->'playerId',e->'from',e->'to',e->'amount' from jsonb_array_elements(old.payload#>'{history,events}') e
   except all
   select e->'playerId',e->'from',e->'to',e->'amount' from jsonb_array_elements(p_payload#>'{history,events}') e
  ) or exists (
   select e from jsonb_array_elements(old.payload#>'{history,events}') e where e->>'date' is not null
   except all
   select e from jsonb_array_elements(p_payload#>'{history,events}') e
  )
 ) then raise exception 'historical_clause_loss'; end if;
 insert into mister_market.archives(sha256,league_id,season,body,raw_sha256,raw_bytes)
 values(a,'649733','2026-27',p_archive,p_raw_sha256,p_raw_bytes) on conflict(sha256) do nothing;
 if not exists(select 1 from mister_market.archives where sha256=a and raw_sha256=p_raw_sha256 and raw_bytes=p_raw_bytes) then raise exception 'archive_metadata_conflict'; end if;
 if old.revision=r then return jsonb_build_object('outcome','unchanged','revision',r,'archive',a,'visible',old.visible); end if;
 insert into public.mister_market_public(league_id,season,revision,archive_sha256,captured_at,payload)
 values('649733','2026-27',r,a,(p_payload->>'capturedAt')::timestamptz,p_payload)
 on conflict(league_id,season) do update set revision=excluded.revision,archive_sha256=excluded.archive_sha256,captured_at=excluded.captured_at,payload=excluded.payload,visible=false,published_at=null;
 return jsonb_build_object('outcome','staged','revision',r,'archive',a,'visible',false);
end;
$function$;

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
