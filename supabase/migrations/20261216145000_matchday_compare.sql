-- Private parity check for the two existing Primera reference rounds only.
-- Compare published sporting facts. Never return names, IDs or browsing data.
create or replace function private.compare_matchday_capture(p_day integer, p_payload jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
with input as (
  select p_day as day_no, p_payload as packet where p_day in (16,23)
), baseline as materialized (
  select s.participant_name, s.points, s.goals, s.clean_sheets, s.red_cards, s.mister_rank,
    s.negative_balance_no_score, s.has_postponed_matches, s.lineup, public.player_goals(s) as scorers
  from input i join public.matchday_stats s on s.matchday=i.day_no and s.season='2026/27' and s.published
), bindings as (
  select m->>'name' as participant_name, m->'id' as provider_id
  from public.mister_market_public v cross join lateral jsonb_array_elements(v.payload->'managers') m
  where v.season='2026-27' and v.league_id='649733' and v.visible
), incoming as materialized (
  select r->>'participant_name' as participant_name, r
  from input i cross join lateral jsonb_array_elements(
    case when jsonb_typeof(i.packet->'rows')='array' then i.packet->'rows' else '[]' end) r
), teams as (
  select count(*) filter (where a.participant_name is null or b.participant_name is null
      or m.provider_id is null or a.r->'misterManagerId' is distinct from m.provider_id) as "participantDiffs",
    count(*) filter (where a.r->'points' is distinct from to_jsonb(b.points)) as "pointDiffs",
    count(*) filter (where a.r->'goals' is distinct from to_jsonb(b.goals)) as "goalDiffs",
    count(*) filter (where a.r->'clean_sheets' is distinct from to_jsonb(b.clean_sheets)) as "cleanSheetDiffs",
    count(*) filter (where a.r->'red_cards' is distinct from to_jsonb(b.red_cards)) as "redCardDiffs",
    count(*) filter (where a.r->'mister_rank' is distinct from to_jsonb(b.mister_rank)) as "rankDiffs",
    count(*) filter (where a.r->'negative_balance_no_score' is distinct from to_jsonb(b.negative_balance_no_score)
      or a.r->'has_postponed_matches' is distinct from to_jsonb(b.has_postponed_matches)
      or b.has_postponed_matches is distinct from (p_day=23)
      or a.r->'published' is distinct from 'true'::jsonb
      or a.r->>'season' is distinct from '2026/27' or a.r->'matchday' is distinct from to_jsonb(p_day)) as "statusDiffs"
  from incoming a full join baseline b using(participant_name)
  left join bindings m on m.participant_name=a.participant_name
), expected_slots as (
  select b.participant_name, s->'slot_number' as slot, s
  from baseline b cross join lateral jsonb_array_elements(b.lineup) s
), read_slots as (
  select a.participant_name, s->'slot_number' as slot, s
  from incoming a cross join lateral jsonb_array_elements(
    case when jsonb_typeof(a.r->'lineup')='array' then a.r->'lineup' else '[]' end) s
), lineups as (
  select count(*) filter (where a.s is null or b.s is null or a.s->'player_id' is distinct from b.s->'player_id'
      or a.s->'position' is distinct from b.s->'position' or a.s->'club_id' is distinct from b.s->'club_id') as "lineupDiffs",
    count(*) filter (where a.s->'displayed_points' is distinct from b.s->'displayed_points') as "slotPointDiffs",
    count(*) filter (where a.s->'is_captain' is distinct from b.s->'is_captain'
      or a.s->'captain_multiplier' is distinct from b.s->'captain_multiplier') as "captainDiffs"
  from read_slots a full join expected_slots b using(participant_name,slot)
), expected_goals as (
  select distinct g.key, g.value from baseline b cross join lateral jsonb_each(b.scorers) g
), read_goals as (
  select g.key, g.value from input i cross join lateral jsonb_each(
    case when jsonb_typeof(i.packet#>'{playerGoals,players}')='object'
         then i.packet#>'{playerGoals,players}' else '{}' end) g
), scorers as (
  -- A missing goal entry is not equivalent to an observed zero on J23.
  select count(*) filter (where a.value is distinct from b.value) as "playerGoalDiffs"
  from read_goals a full join expected_goals b using(key)
), official as materialized (
  select i.day_no, i.packet->'officialXi' as xi, i.packet->'playerGoals' as pg,
    public.get_published_official_xi('2026/27', i.day_no) as expected from input i
), read_xi as (
  select p->'misterPlayerId' as id, p from official o cross join lateral jsonb_array_elements(
    case when jsonb_typeof(o.xi->'players')='array' then o.xi->'players' else '[]' end) p
), expected_xi as (
  select p->'misterPlayerId' as id, p from official o cross join lateral jsonb_array_elements(o.expected) p
), best as (
  select count(*) filter (where a.p is null or b.p is null
    or a.p->'playerId' is distinct from b.p->'playerId' or a.p->'points' is distinct from b.p->'points'
    or a.p->'position' is distinct from b.p->'position') as "officialXiDiffs"
  from read_xi a full join expected_xi b using(id)
), coverage as (
  select (select count(*) from incoming) as participants, (select count(*) from read_slots) as slots,
    (select count(*) from read_goals) as "playerGoals", (select count(*) from read_xi) as "officialXi",
    coalesce((select o.pg->>'season'='2026/27' and o.pg->>'leagueId'='649733'
       and o.pg->'matchday'=to_jsonb(o.day_no) and jsonb_typeof(o.pg->'players')='object'
       and o.pg->>'gameweekId' ~ '^[1-9][0-9]{0,9}$'
       and case when o.day_no=23 then o.expected is null and o.xi='null'::jsonb
         else jsonb_array_length(o.expected)=11 and o.xi->>'season'='2026/27' and o.xi->>'leagueId'='649733'
           and o.xi->'matchday'=to_jsonb(o.day_no) and o.xi->'gameweekId'=o.pg->'gameweekId'
           and p_payload->'pending'='0'::jsonb end from official o), false) as "contextValid"
), diffs as (
  select to_jsonb(teams)||to_jsonb(lineups)||to_jsonb(scorers)||to_jsonb(best) as counts
  from teams cross join lineups cross join scorers cross join best
)
select to_jsonb(c)||d.counts||jsonb_build_object('matched',
    c."contextValid" and c.participants=19 and c.slots=209 and (select count(*) from baseline)=19
    and c."officialXi"=case when p_day=16 then 11 else 0 end
    and not exists (select from jsonb_each(d.counts) e where e.value<>'0'::jsonb))
from coverage c cross join diffs d
$$;
revoke all on function private.compare_matchday_capture(integer,jsonb) from public,anon,authenticated,service_role;
