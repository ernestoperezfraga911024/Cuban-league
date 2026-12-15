-- Interactive maintenance only. No data writes or privilege changes.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $patch$
declare
 target regprocedure:='forecast_season.build_team(jsonb,interval)'::regprocedure;
 builder text:=pg_get_functiondef(target);
 needle text:=$old$ -- J17 only. Recompute the one-pass decision from the verified source summaries.
 if p ? 'j17_pairs' then
  if cfg.fixture->>'matchday' is distinct from '17' or p->>'season' is distinct from '2026-27'
    or p->>'method_version' is distinct from 'editorial-v6' or p->>'weight_policy' is distinct from 'club-weights-v1'
    or p->>'signal_policy' is distinct from 'base-signals-90-40-25'
    or jsonb_typeof(p->'j17_pairs') is distinct from 'array' or jsonb_array_length(p->'j17_pairs')<>11
    or (select count(distinct pair->>0) from jsonb_array_elements(p->'j17_pairs') pair)<>11 then
   raise exception 'Desempate J17 fuera de alcance o sin once base' using errcode='22023';
  end if;
  if exists (
   with scored as (
    select member->>'id' pid, (member->>'probability')::integer pct,
      (select count(distinct src->>'id') from jsonb_array_elements(member->'source_summary') src
        where case when src->>'id'='predicted11' then src->>'prediction'='consensus'
           and src->>'ballots'='1' and src->>'votes'='1' else src->>'prediction'='starter' end) support
    from jsonb_array_elements(players||candidates) member
   ), base as (
    select ord, pair, pair->>0 starter, pair->>1 reserve
    from jsonb_array_elements(p->'j17_pairs') with ordinality pairs(pair,ord)
   ), duels as (
    select b.*, a.pct first_pct, c.pct next_pct, a.pct-c.pct gap, c.support-a.support gain
    from base b left join scored a on a.pid=b.starter left join scored c on c.pid=b.reserve
   ), winners as (
    select distinct on (reserve) ord from duels
    where first_pct<70 and gap between 0 and 5 and gain>0 and reserve not in (select starter from base)
    order by reserve,gain desc,gap,ord
   )
   select 1 from duels d left join winners w on d.ord=w.ord
    join jsonb_array_elements(players) occupant on (occupant->>'slot')::int=d.ord
   where d.first_pct is null or d.pair is distinct from jsonb_build_array(d.starter,d.reserve)
      or (d.first_pct<70 and (d.next_pct is null or d.reserve=d.starter or d.gap<0))
      or (d.first_pct>=70 and d.reserve is not null)
      or occupant->>'id' is distinct from (case when w.ord is null then d.starter else d.reserve end)
      or occupant#>>'{alternative,id}' is distinct from (case when w.ord is null then d.reserve else d.starter end)
  ) then raise exception 'Desempate J17 inconsistente con el once base o las fuentes' using errcode='22023';end if;
 else
 -- A valid forecast cannot publish a lower-scored starter above its alternative.
 -- All scores have already been independently validated against the sources.
 if p->>'method_version'='editorial-v6' and exists(
  select 1 from jsonb_array_elements(players) slot_player
  where slot_player->'alternative'<>'null'::jsonb and not exists(
   select 1 from jsonb_array_elements(players||candidates) option_player
   where option_player->>'id'=slot_player#>>'{alternative,id}'
    and (option_player->>'probability')::integer<=(slot_player->>'probability')::integer
  )
 ) then raise exception 'La alternativa supera al titular: revisar mayor porcentaje por puesto' using errcode='22023';end if;
 end if;
$old$;
 replacement text:=$new$ -- A valid forecast cannot publish a lower-scored starter above its alternative.
 -- All scores have already been independently validated against the sources.
 if p->>'method_version'='editorial-v6' and exists(
  select 1 from jsonb_array_elements(players) slot_player
  where slot_player->'alternative'<>'null'::jsonb and not exists(
   select 1 from jsonb_array_elements(players||candidates) option_player
   where option_player->>'id'=slot_player#>>'{alternative,id}'
    and (option_player->>'probability')::integer<=(slot_player->>'probability')::integer
  )
 ) then raise exception 'La alternativa supera al titular: revisar mayor porcentaje por puesto' using errcode='22023';end if;
$new$;
begin
 if md5(builder)<>'e02b9138d4c7054a093e650bb39ffff4' then raise exception 'Unexpected build_team before j17-tiebreak-rollback';end if;
 execute replace(builder,needle,replacement);
 if md5(pg_get_functiondef(target))<>'dc9212e70a80e3b9c708921987ca5523' then raise exception 'Unexpected build_team after j17-tiebreak-rollback';end if;
end;
$patch$;
commit;
