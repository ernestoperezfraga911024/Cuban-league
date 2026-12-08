-- Interactive maintenance. Preserve the old two-argument evaluator for saved assessments.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $guard$
begin
 if md5(pg_get_functiondef('forecast_publish.assess_club_v1(jsonb,text)'::regprocedure)) <> '9f51e600b8d53f8978527cca26897eb1'
 or md5(pg_get_functiondef('forecast_season.build_team(jsonb,interval)'::regprocedure)) <> '2aebfc559a8537c5df9f96341aabac97'
 or md5(pg_get_functiondef('forecast_season.save_draft(text,jsonb)'::regprocedure)) <> 'b3c03b74b6c2e7aec4e972b7b16de01f'
 then raise exception 'Unexpected installed forecast functions'; end if;
end;
$guard$;

create function forecast_publish.assess_club_v1(e jsonb,p_team text,p_signal_policy text) returns integer
language plpgsql immutable set search_path='' as $assess$
declare weights jsonb:=forecast_publish.club_weights_v1(p_team); s jsonb; signal integer;
        weight integer; numerator integer:=0; denominator integer:=0;
begin
 if e->>'method' is distinct from 'editorial-v6' then raise exception 'Los pesos por club requieren editorial-v6' using errcode='22023'; end if;
 if p_signal_policy is not null and p_signal_policy <> 'base-signals-90-40-25' then
   raise exception 'Política de señales desconocida' using errcode='22023';
 end if;
 perform forecast_publish.assess(e);
 for s in select value from jsonb_array_elements(e->'sources') loop
   if s->>'id'='predicted11' then
     if (s->>'ballots')::int=0 then continue; end if;
     if (s->>'ballots')::int<>1 then raise exception 'Se requiere únicamente el líder del club' using errcode='22023'; end if;
     signal:=100*(s->>'votes')::int;
   else
     signal:=coalesce((s->>'probability')::int,case s->>'prediction'
       when 'starter' then case when p_signal_policy is null and s->>'id'='comuniate' then 50 else 90 end
       when 'alternative' then 40 else 25 end);
   end if;
   weight:=(weights->>(s->>'id'))::int;
   numerator:=numerator+weight*signal;
   denominator:=denominator+weight;
 end loop;
 return greatest(5,least(95,round(numerator::numeric/denominator)::int));
end;
$assess$;
revoke all on function forecast_publish.assess_club_v1(jsonb,text,text) from public,anon,authenticated;

create or replace function forecast_publish.assess_club_v1(e jsonb,p_team text) returns integer
language sql immutable set search_path='' as $legacy$
 select forecast_publish.assess_club_v1(e,p_team,null::text);
$legacy$;

do $install$
declare builder text:=pg_get_functiondef('forecast_season.build_team(jsonb,interval)'::regprocedure);
        saver text:=pg_get_functiondef('forecast_season.save_draft(text,jsonb)'::regprocedure);
begin
 builder:=replace(builder,$old$if p ? 'weight_policy' or p ? 'source_weights' then$old$,
    $new$if p ? 'signal_policy' and (p->>'signal_policy' is distinct from 'base-signals-90-40-25'
       or p->>'weight_policy' is distinct from 'club-weights-v1') then
       raise exception 'Política de señales no válida para el club' using errcode='22023';
    end if;
    if p ? 'weight_policy' or p ? 'source_weights' then$new$);
 builder:=replace(builder,$old$forecast_publish.assess_club_v1(x->'assessment',cfg.team)$old$,
    $new$forecast_publish.assess_club_v1(x->'assessment',cfg.team,p->>'signal_policy')$new$);
 builder:=replace(builder,$old$return (case when p->>'weight_policy'='club-weights-v1'$old$,
    $new$return (case when p ? 'signal_policy' then jsonb_build_object('signal_policy',p->>'signal_policy') else '{}'::jsonb end)
     || (case when p->>'weight_policy'='club-weights-v1'$new$);
 -- This point is after the idempotent return for identical previously saved inputs.
 saver:=replace(saver,$old$if p->>'status' is distinct from 'draft'$old$,
    $new$if p->>'signal_policy' is distinct from 'base-signals-90-40-25' then
      raise exception 'Las nuevas lecturas requieren señales base 90/40/25' using errcode='22023';
    end if;
    if p->>'status' is distinct from 'draft'$new$);
 execute builder;
 execute saver;
end;
$install$;
commit;
