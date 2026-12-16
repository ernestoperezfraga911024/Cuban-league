-- Only the owner of the authenticated, fenced worker may call this function.
-- The orchestrator decides the due day, finality and award calendar. This last
-- step uses exactly one database transaction and never assumes an admin's JWT.
begin;

create or replace function private.publish_automatic_matchday(
  p_day integer, p_payload jsonb, p_date date, p_month boolean, p_year boolean,
  p_generation uuid, p_revision uuid
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  competition constant text := '2026/27';
  -- Frozen from the market's participantId -> data.json mapping, in ID order.
  -- User nicknames, historical manager 20 and the order on the screen never bind rows.
  roster constant jsonb := '{
    "4776132":"Ernesto", "4776436":"Victor Manuel", "4987333":"Brian",
    "5003988":"Arian Mirandez Li", "5004779":"GNT D ZONA", "5014980":"ANDOBA THE BEST",
    "7070583":"Julio", "7070670":"Yovany R9", "8622570":"Rivaldo",
    "8622640":"Patria FC", "10309333":"Viva Libre", "10341686":"Bayer Munich",
    "12110346":"Roberto Piñeiro", "12110474":"MONEY MON$TER", "13314107":"@elministro",
    "13316533":"Maykel Zuaznabar", "14549388":"Juventus", "14549454":"Andy",
    "15362521":"Mario Fernandez"
  }';
  submissions jsonb := p_payload->'rows';
  goals_packet jsonb := p_payload->'playerGoals';
  goals_by_id jsonb := goals_packet->'players';
  xi jsonb := nullif(p_payload->'officialXi','null'::jsonb);
  pending boolean;
  normalized jsonb;
  prior_rows jsonb;
  prior_milestone jsonb;
  prior_goals jsonb;
  next_milestone jsonb;
  generation uuid;
  revision uuid;
  next_revision uuid := gen_random_uuid();
  change_id uuid;
begin
  if p_day is null or p_day not between 17 and 38 or p_date is null
    or p_date not between date '2026-12-01' and date '2027-06-30'
    or p_month is null or p_year is null
    or (p_year and (not p_month or p_day<>17 or extract(month from p_date)<>12))
    or jsonb_typeof(submissions) is distinct from 'array'
  then raise exception 'matchday_context'; end if;

  -- Same lock order and keys as assert_league_restore_generation /
  -- assert_matchday_write_revision. A never-written day has a NULL revision.
  perform set_config('lock_timeout','10s',true);
  perform pg_advisory_xact_lock(hashtextextended('cuban-league:backup:v124',0));
  select restore_generation into generation from private.league_backup_state where state_key='league';
  if generation is null or generation is distinct from p_generation
    then raise exception 'matchday_restore_changed'; end if;
  perform pg_advisory_xact_lock(hashtext(competition),p_day);
  select write_revision into revision from private.matchday_write_state
    where season=competition and matchday=p_day;
  if revision is distinct from p_revision then raise exception 'matchday_revision_changed'; end if;
  if exists (select from public.matchday_drafts where season=competition and matchday=p_day)
    or exists (select from private.matchday_milestone_drafts where season=competition and matchday=p_day)
  then raise exception 'matchday_manual_draft'; end if;

  if jsonb_array_length(submissions)<>19 or (
    select count(distinct s->>'misterManagerId')<>19
      or count(distinct s->>'participant_name')<>19 or count(distinct (s->>'mister_rank')::int)<>19
      or count(distinct s->>'has_postponed_matches')<>1
      or bool_or((roster->>(s->>'misterManagerId')) is distinct from s->>'participant_name'
        or (s ? 'season' and s->>'season' is distinct from competition)
        or (s ? 'matchday' and s->>'matchday' is distinct from p_day::text)
        or (s->>'mister_rank')::int not between 1 and 19
        or jsonb_typeof(s->'has_postponed_matches') is distinct from 'boolean'
        or jsonb_typeof(s->'negative_balance_no_score') is distinct from 'boolean'
        or jsonb_typeof(s->'lineup') is distinct from 'array'
        or jsonb_typeof(s->'points') is distinct from 'number'
        or jsonb_typeof(s->'goals') is distinct from 'number'
        or jsonb_typeof(s->'clean_sheets') is distinct from 'number'
        or jsonb_typeof(s->'red_cards') is distinct from 'number'
        or (s->>'goals')::int<0 or (s->>'clean_sheets')::int not between 0 and 1
        or (s->>'red_cards')::int not between 0 and 11)
    from jsonb_array_elements(submissions) s
  ) then raise exception 'matchday_invalid_roster_or_stats'; end if;
  pending := (submissions->0->>'has_postponed_matches')::boolean;
  if pending and (p_year or xi is not null) then raise exception 'matchday_premature_award'; end if;

  -- Mirror the admin's player goals and official XI RPCs. A completed capture
  -- must provide all individual goals (including actual zeros) and the best XI.
  if goals_packet->>'leagueId' is distinct from '649733'
    or goals_packet->>'season' is distinct from competition
    or goals_packet->>'matchday' is distinct from p_day::text
    or coalesce(goals_packet->>'gameweekId','') !~ '^[1-9][0-9]{0,9}$'
    or jsonb_typeof(goals_by_id) is distinct from 'object' or octet_length(goals_by_id::text)>65536
  then raise exception 'matchday_goals_context'; end if;
  if exists (select from jsonb_each(goals_by_id) g where length(g.key) not between 1 and 150
    or jsonb_typeof(g.value)<>'number' or g.value::text !~ '^(0|[1-9][0-9]{0,2})$')
  then raise exception 'matchday_invalid_goals'; end if;
  if not pending then
    if xi->>'leagueId' is distinct from '649733' or xi->>'season' is distinct from competition
      or xi->>'matchday' is distinct from p_day::text
      or xi->>'gameweekId' is distinct from goals_packet->>'gameweekId'
      or jsonb_typeof(xi->'players') is distinct from 'array' or octet_length(xi::text)>16000
    then raise exception 'matchday_xi_context'; end if;
    if jsonb_array_length(xi->'players')<>11 or (
      select count(distinct p->>'misterPlayerId')<>11 or count(distinct p->>'position')<>4
        or count(*) filter(where p->>'position'='PT')<>1
        or bool_or(coalesce(p->>'misterPlayerId','') !~ '^[1-9][0-9]{0,19}$'
          or coalesce(p->>'position','') not in ('PT','DF','MC','DL')
          or length(btrim(coalesce(p->>'playerName',''))) not between 1 and 120
          or jsonb_typeof(p->'points') is distinct from 'number')
      from jsonb_array_elements(xi->'players') p
    ) then raise exception 'matchday_invalid_xi'; end if;
  end if;

  -- Match the exact V170 history format. Never pass through arbitrary worker fields.
  select jsonb_agg(jsonb_build_object(
    'participant_name',s.participant_name,'mister_rank',s.mister_rank,'points',s.points,
    'goals',s.goals,'clean_sheets',s.clean_sheets,'red_cards',s.red_cards,
    'has_postponed_matches',s.has_postponed_matches,'negative_balance_no_score',s.negative_balance_no_score,
    'lineup',private.normalize_matchday_lineup(s.lineup,true),'published',true
  ) order by s.participant_name) into normalized
  from jsonb_to_recordset(submissions) s(participant_name text,mister_rank int,points int,goals int,
    clean_sheets int,red_cards int,has_postponed_matches boolean,negative_balance_no_score boolean,lineup jsonb);

  if exists (
    select from jsonb_to_recordset(normalized) s(points int,goals int,clean_sheets int,red_cards int,
      negative_balance_no_score boolean,lineup jsonb)
    where case when s.negative_balance_no_score then
      s.lineup<>'[]'::jsonb or s.points<>0 or s.goals<>0 or s.clean_sheets<>0 or s.red_cards<>0
    else jsonb_array_length(s.lineup)<>11 or (
      select abs(sum((slot->>'displayed_points')::numeric)-s.points)>0.01
        or sum(coalesce((goals_by_id->>(slot->>'player_id'))::int,0))<>s.goals
        or bool_or(slot->>'player_id' is null or slot->>'position' is null
          or case when slot->>'player_id' like 'empty-slot-%' then
            slot->>'player_id'<>'empty-slot-'||lpad(slot->>'slot_number',2,'0')
            or (slot->>'displayed_points')::numeric<>-4 or (slot->>'is_captain')::boolean
          else not pending and not (goals_by_id ? (slot->>'player_id')) end)
      from jsonb_array_elements(s.lineup) slot
    ) end
  ) or exists (
    select jsonb_object_keys(goals_by_id)
    except select slot->>'player_id' from jsonb_array_elements(normalized) s
      cross join lateral jsonb_array_elements(s->'lineup') slot where slot->>'player_id' not like 'empty-slot-%'
  ) then raise exception 'matchday_lineup_mismatch'; end if;

  select coalesce(jsonb_agg(to_jsonb(s)-array['id','season','matchday','created_at','updated_at']
    order by s.participant_name),'[]'::jsonb) into prior_rows
  from public.matchday_stats s where s.season=competition and s.matchday=p_day;
  if jsonb_array_length(prior_rows) not in (0,19)
    or (jsonb_array_length(prior_rows)>0 and revision is null)
    or exists (select from jsonb_array_elements(prior_rows) s
      where not (s->>'published')::boolean or (pending and not (s->>'has_postponed_matches')::boolean)
        or not exists (select from jsonb_each_text(roster) r where r.value=s->>'participant_name'))
  then raise exception 'matchday_existing_conflict'; end if;

  select jsonb_build_object('matchdayDate',matchday_date,'isMonthEnd',is_month_end,'isYearEnd',is_year_end)
    into prior_milestone from public.matchday_milestones where season=competition and matchday=p_day;
  select after_milestone->'playerGoals' into prior_goals from public.matchday_change_log
    where season=competition and matchday=p_day and not undone and after_milestone ? 'playerGoals'
    order by created_at desc,id desc limit 1;
  -- A single insert includes the same fields that the two admin draft triggers
  -- attach on UPDATE. Missing provisional observations retain their last value.
  next_milestone := jsonb_build_object('matchdayDate',p_date,'isMonthEnd',p_month,'isYearEnd',p_year,
    'source','automatic-mister-v1','writeRevision',next_revision,
    'playerGoals',coalesce(prior_goals,'{}'::jsonb)||goals_by_id);
  if xi is not null then next_milestone:=next_milestone||jsonb_build_object('officialXi',xi); end if;

  insert into public.matchday_stats (season,matchday,participant_name,mister_rank,points,goals,
    clean_sheets,red_cards,has_postponed_matches,negative_balance_no_score,lineup,published)
  select competition,p_day,s.participant_name,s.mister_rank,s.points,s.goals,s.clean_sheets,
    s.red_cards,s.has_postponed_matches,s.negative_balance_no_score,s.lineup,true
  from jsonb_to_recordset(normalized) s(participant_name text,mister_rank int,points int,goals int,
    clean_sheets int,red_cards int,has_postponed_matches boolean,negative_balance_no_score boolean,lineup jsonb)
  on conflict (season,matchday,participant_name) do update set
    mister_rank=excluded.mister_rank,points=excluded.points,goals=excluded.goals,clean_sheets=excluded.clean_sheets,
    red_cards=excluded.red_cards,has_postponed_matches=excluded.has_postponed_matches,
    negative_balance_no_score=excluded.negative_balance_no_score,lineup=excluded.lineup,published=true;
  insert into public.matchday_milestones (season,matchday,matchday_date,is_month_end,is_year_end,saved_by)
    values(competition,p_day,p_date,p_month,p_year,null)
    on conflict (season,matchday) do update set matchday_date=excluded.matchday_date,
      is_month_end=excluded.is_month_end,is_year_end=excluded.is_year_end,saved_by=null;
  insert into public.matchday_change_log (season,matchday,action,before_snapshot,after_snapshot,
    changed_by,changed_by_email,before_milestone,after_milestone,milestone_tracked)
    values(competition,p_day,case when prior_rows='[]'::jsonb then 'publish' else 'correction' end,
      prior_rows,normalized,null,'Mister automático',prior_milestone,next_milestone,true)
    returning id into change_id;
  insert into private.matchday_write_state (season,matchday,write_revision,updated_at)
    values(competition,p_day,next_revision,now())
    on conflict (season,matchday) do update set write_revision=excluded.write_revision,updated_at=now();
  update private.league_backup_state set data_revision=data_revision+1 where state_key='league';
  return jsonb_build_object('writeRevision',next_revision,'changeId',change_id);
end;
$$;
revoke all on function private.publish_automatic_matchday(integer,jsonb,date,boolean,boolean,uuid,uuid)
  from public,anon,authenticated,service_role;

-- V124's undo restores the snapshot before marking it undone, but does not
-- restore the later V170 Copa tiebreaker. Repair only missing ranks for an
-- automatic correction. Manual history, backup restores and existing ranks
-- never match this update trigger.
create or replace function private.restore_automatic_matchday_ranks()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update public.matchday_stats s set mister_rank=r.mister_rank
  from jsonb_to_recordset(old.before_snapshot) r(participant_name text,mister_rank int)
  where s.season=old.season and s.matchday=old.matchday and s.participant_name=r.participant_name
    and s.mister_rank is null and r.mister_rank is not null;
  return new;
end;
$$;
revoke all on function private.restore_automatic_matchday_ranks() from public,anon,authenticated,service_role;
create or replace trigger restore_automatic_matchday_ranks after update of undone on public.matchday_change_log
  for each row when (not old.undone and new.undone and old.season='2026/27' and old.matchday between 17 and 38
    and old.action='correction' and old.after_milestone->>'source'='automatic-mister-v1')
  execute function private.restore_automatic_matchday_ranks();

commit;
