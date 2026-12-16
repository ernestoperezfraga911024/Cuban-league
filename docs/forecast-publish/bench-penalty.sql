-- Interactive maintenance only. Set undo to true to reverse after checking pending drafts.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $patch$
declare
 undo constant boolean := false;
 target regprocedure := 'forecast_season.build_team(jsonb,interval)'::regprocedure;
 save_target regprocedure := 'forecast_season.save_draft(text,jsonb)'::regprocedure;
 builder text := pg_get_functiondef(target);
 saver text := pg_get_functiondef(save_target);
 -- The second supported baseline includes the private reviewed-gap guard.
 old_builders text[] := array['e02b9138d4c7054a093e650bb39ffff4','252c3a8430cb9b5708d45bbef7fea8b5'];
 new_builders text[] := array['2fda6a5e2d3803c7fb92e3cf49cb38c6','20746a33cb003aa362717fb33ef17a3d'];
 old_saver text := 'd80674e3f22a20a939ed3f6a85eb7a1e';
 new_saver text := 'ef5345091cbb0f7d7be10b258f014f78';
 variant integer;
 declarations text := $vars$bench_raw jsonb; bench_ids text[]:='{}'; $vars$;
 scoring text := $score$when p ? 'bench_slots' then greatest(5,(bench_raw->>(x->>'id'))::int -
      case when x->>'id'=any(bench_ids) then 10 else 0 end) $score$;
 guard text := $guard$if not (p ? 'bench_slots') then
      raise exception 'Las nuevas lecturas requieren revisar suplentes por puesto' using errcode='22023';
    end if;
    $guard$;
 review text := $review$if p ? 'bench_slots' then
  declare
   opts jsonb; initial text; opponent_pct int; occupant jsonb; idx int:=0;
   members jsonb:=(p#>'{proposal,players}')||(p#>'{proposal,candidates}');
  begin
   if p->>'signal_policy' is distinct from 'base-signals-90-40-25'
      or jsonb_typeof(p#>'{proposal,candidates}') is distinct from 'array'
      or jsonb_typeof(p->'bench_slots') is distinct from 'array'
      or jsonb_array_length(p->'bench_slots')<>11
      or (select count(distinct value->>0) from jsonb_array_elements(p->'bench_slots'))<>11 then
    raise exception 'Revisión de suplentes sin once base' using errcode='22023';
   end if;
   -- Keep these inputs immutable. Existing per-player checks still match each
   -- assessment to the actual source observations, including P11 ballots.
   select jsonb_object_agg(m->>'id',forecast_publish.assess_club_v1(m->'assessment',cfg.team,p->>'signal_policy'))
     into bench_raw from jsonb_array_elements(members) m;
   for opts in select value from jsonb_array_elements(p->'bench_slots') loop
    idx:=idx+1;
    initial:=opts->>0;
    select m into occupant from jsonb_array_elements(p#>'{proposal,players}') m where m->>'slot'=idx::text;
    if jsonb_typeof(opts)<>'array' or jsonb_array_length(opts)<>(select count(distinct value) from jsonb_array_elements(opts))
       or not (opts ? (occupant->>'id'))
       or (occupant#>>'{alternative,id}' is not null and not (opts ? (occupant#>>'{alternative,id}')))
       or exists(select 1 from jsonb_array_elements(opts) opt
         where jsonb_typeof(opt)<>'string' or not (bench_raw ? (opt#>>'{}'))
          or ((bench_raw->>(opt#>>'{}'))::int>(bench_raw->>initial)::int and not exists(
            select 1 from jsonb_array_elements(p->'bench_slots') other where other->0=opt))) then
     raise exception 'Opciones de suplentes inconsistentes con el puesto' using errcode='22023';
    end if;
    -- Higher options assigned elsewhere cannot serve as this slot's alternate.
    select max((bench_raw->>id)::int) into opponent_pct from jsonb_array_elements_text(opts) id
      where id<>initial and (bench_raw->>id)::int<=(bench_raw->>initial)::int;
    if (bench_raw->>initial)::int>opponent_pct and (
      select count(distinct src->>'id') from jsonb_array_elements(members) m,
        jsonb_array_elements(m#>'{assessment,sources}') src
      where m->>'id'=initial and src->>'prediction'='alternative'
        and src->>'id' in ('futbolfantasy','jornadaperfecta','comuniate')
    )=3 then
     bench_ids:=array_append(bench_ids,initial);
    end if;
   end loop;
  end;
 end if;
 $review$;
begin
 variant:=array_position(case when undo then new_builders else old_builders end,md5(builder));
 if variant is null or md5(saver)<>(case when undo then new_saver else old_saver end) then
  raise exception 'Unexpected forecast functions before bench migration: %, %',md5(builder),md5(saver);
 end if;
 if undo then
  builder:=replace(replace(replace(builder,declarations,''),review,''),scoring,'');
  saver:=replace(saver,guard,'');
 else
  builder:=replace(builder,'declare cfg record;', 'declare '||declarations||'cfg record;');
  builder:=replace(builder,'shape:=string_to_array',review||'shape:=string_to_array');
  builder:=replace(builder,$s$case when p->>'weight_policy'='club-weights-v1' then forecast_publish.assess_club_v1$s$,
      'case '||scoring||$s$when p->>'weight_policy'='club-weights-v1' then forecast_publish.assess_club_v1$s$);
  -- Do not reinterpret any previously saved attempt or alter its retry path.
  saver:=replace(saver,$s$if p->>'status' is distinct from 'draft'$s$,
      guard||$s$if p->>'status' is distinct from 'draft'$s$);
 end if;
 execute builder;
 execute saver;
 if md5(pg_get_functiondef(target))<>(case when undo then old_builders[variant] else new_builders[variant] end)
    or md5(pg_get_functiondef(save_target))<>(case when undo then old_saver else new_saver end) then
  raise exception 'Unexpected forecast functions after bench migration: %, %',md5(pg_get_functiondef(target)),md5(pg_get_functiondef(save_target));
 end if;
end;
$patch$;
commit;
