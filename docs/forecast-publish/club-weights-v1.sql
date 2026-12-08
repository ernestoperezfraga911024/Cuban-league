-- Interactive installation. This migration only creates or replaces functions.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create function forecast_publish.club_weights_v1(p_team text) returns jsonb
language plpgsql immutable set search_path='' as $profile$
declare weights jsonb;
begin
 select jsonb_build_object('futbolfantasy',ff,'comuniate',co,'jornadaperfecta',jp,'predicted11',p11)
 into weights from (values
   ('alaves',25,20,35,20),
   ('athletic-club',25,25,35,15),
   ('atletico-madrid',40,25,25,10),
   ('celta-vigo',30,35,25,10),
   ('deportivo-la-coruna',30,35,20,15),
   ('elche',35,25,25,15),
   ('espanyol',20,35,35,10),
   ('fc-barcelona',35,35,20,10),
   ('getafe',35,30,25,10),
   ('levante',30,40,20,10),
   ('malaga',30,20,40,10),
   ('osasuna',30,35,25,10),
   ('racing-santander',40,20,30,10),
   ('rayo-vallecano',35,25,30,10),
   ('real-betis',30,35,25,10),
   ('real-madrid',30,20,30,20),
   ('real-sociedad',35,30,20,15),
   ('sevilla',30,30,30,10),
   ('valencia',35,30,20,15),
   ('villarreal',40,25,20,15)
 ) as profiles(team,ff,co,jp,p11) where team=p_team;
 if weights is null then raise exception 'Faltan los pesos aprobados del club %',p_team using errcode='22023'; end if;
 return weights;
end;
$profile$;

create function forecast_publish.assess_club_v1(e jsonb,p_team text) returns integer
language plpgsql immutable set search_path='' as $assess$
declare weights jsonb:=forecast_publish.club_weights_v1(p_team); s jsonb; signal integer;
        weight integer; numerator integer:=0; denominator integer:=0;
begin
 if e->>'method' is distinct from 'editorial-v6' then raise exception 'Los pesos por club requieren editorial-v6' using errcode='22023'; end if;
 -- The existing verifier checks all four source observations, references, votes and exclusions.
 perform forecast_publish.assess(e);
 for s in select value from jsonb_array_elements(e->'sources') loop
   if s->>'id'='predicted11' then
     if (s->>'ballots')::int=0 then continue; end if;
     if (s->>'ballots')::int<>1 then raise exception 'Se requiere únicamente el líder del club' using errcode='22023'; end if;
     signal:=100*(s->>'votes')::int;
   else
     signal:=coalesce((s->>'probability')::int,case s->>'prediction'
       when 'starter' then case when s->>'id'='comuniate' then 50 else 90 end
       when 'alternative' then 40 else 25 end);
   end if;
   weight:=(weights->>(s->>'id'))::int;
   numerator:=numerator+weight*signal;
   denominator:=denominator+weight;
 end loop;
 return greatest(5,least(95,round(numerator::numeric/denominator)::int));
end;
$assess$;
revoke all on function forecast_publish.club_weights_v1(text),forecast_publish.assess_club_v1(jsonb,text) from public,anon,authenticated;

do $install$
declare builder text:=pg_get_functiondef('forecast_season.build_team(jsonb,interval)'::regprocedure);
        saver text:=pg_get_functiondef('forecast_season.save_draft(text,jsonb)'::regprocedure);
        needle text; replacement text; hits integer;
begin
 if md5(builder)<>'a3d9d4c7e5aaa1aacb9fd7b813ca18cc' or md5(saver)<>'e1ef1a48e45a58d376193cfc0d4ec60f'
 or md5(pg_get_functiondef('forecast_publish.assess(jsonb)'::regprocedure))<>'c17637d613ca5eb1e63873ab8db72b98' then
   raise exception 'Unexpected forecast function definitions; review installed versions';
 end if;
 for needle,replacement,hits in select * from (values
   ($old$if p_max_age not in$old$,
    $new$if p ? 'weight_policy' or p ? 'source_weights' then
      if p->>'weight_policy' is distinct from 'club-weights-v1' or p->>'method_version' is distinct from 'editorial-v6'
       or p->'source_weights' is distinct from forecast_publish.club_weights_v1(p->>'team') then
        raise exception 'Pesos no válidos para el club' using errcode='22023';
      end if;
      if not exists(select 1 from jsonb_array_elements(p->'sources') item where item->>'id'='predicted11' and item->>'selection_policy'='club-leader-v1') then
        raise exception 'Se requiere el líder del club en Predicted11' using errcode='22023';
      end if;
    end if;
    if p_max_age not in$new$,1),
   ($old$forecast_publish.assess(x->'assessment')$old$,
    $new$(case when p->>'weight_policy'='club-weights-v1' then forecast_publish.assess_club_v1(x->'assessment',cfg.team) else forecast_publish.assess(x->'assessment') end)$new$,2),
   ($old$return jsonb_build_object('schema_version',case when v3$old$,
    $new$return (case when p->>'weight_policy'='club-weights-v1' then jsonb_build_object('weight_policy',p->>'weight_policy','source_weights',p->'source_weights') else '{}'::jsonb end) || jsonb_build_object('schema_version',case when v3$new$,1)
 ) edits(needle,replacement,hits) loop
   if length(builder)-length(replace(builder,needle,''))<>hits*length(needle) then raise exception 'Unexpected builder patch point %',needle; end if;
   builder:=replace(builder,needle,replacement);
 end loop;
 -- The idempotent return for an existing saved input precedes this check.
 needle:=$old$if p->>'status' is distinct from 'draft'$old$;
 if length(saver)-length(replace(saver,needle,''))<>length(needle) then raise exception 'Unexpected save_draft patch point'; end if;
 saver:=replace(saver,needle,$new$if p->>'weight_policy' is distinct from 'club-weights-v1' then
    raise exception 'Las nuevas lecturas requieren pesos por club' using errcode='22023';
 end if;
 if p->>'status' is distinct from 'draft'$new$);
 execute builder;
 execute saver;
end;
$install$;
commit;
