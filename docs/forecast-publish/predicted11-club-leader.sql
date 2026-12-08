-- Interactive maintenance, applied once after predicted11-top3.sql.
-- Existing saved drafts and historical projections keep their original interpretation.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $migration$
declare
 builder text:=pg_get_functiondef('forecast_season.build_team(jsonb,interval)'::regprocedure);
 saver text:=pg_get_functiondef('forecast_season.save_draft(text,jsonb)'::regprocedure);
 needle text; replacement text; before_meta jsonb; after_meta jsonb;
begin
 if md5(builder)<>'eec72d0c3c70f78c85b2fe96c26c468b' or md5(saver)<>'9e572ccb07431f642c65e3f42afca29b' then
  raise exception 'Unexpected Predicted11 function version; review installed definitions';
 end if;
 select jsonb_agg(jsonb_build_array(oid,proowner,proacl,prosecdef,proconfig,provolatile) order by oid)
 into before_meta from pg_proc where oid in ('forecast_season.build_team(jsonb,interval)'::regprocedure,'forecast_season.save_draft(text,jsonb)'::regprocedure);

 for needle,replacement in select * from (values
  ($old$if s ? 'selection_policy' then$old$,
   $new$if s->>'selection_policy'='club-leader-v1' then
    p11_rank_size:=1;
   elsif s ? 'selection_policy' then$new$),
  ($old$if jsonb_array_length(s->'rankings')<>2 or (select count(distinct value->>'kind') from jsonb_array_elements(s->'rankings'))<>2 then$old$,
   $new$if p11_rank_size=1 then
       if jsonb_array_length(s->'rankings')<>1 or s#>>'{rankings,0,kind}' is distinct from 'club' then
         raise exception 'Predicted11 requiere solo el ranking del club' using errcode='22023';
       end if;
     elsif jsonb_array_length(s->'rankings')<>2 or (select count(distinct value->>'kind') from jsonb_array_elements(s->'rankings'))<>2 then$new$)
 ) as edits(needle,replacement) loop
  if length(builder)-length(replace(builder,needle,''))<>length(needle) then raise exception 'Unexpected builder patch point'; end if;
  builder:=replace(builder,needle,replacement);
 end loop;
 -- This guard is after the existing idempotent already_saved return.
 saver:=replace(saver,$old$s->>'selection_policy'='top3-global-top3-club-v1'$old$,$new$s->>'selection_policy'='club-leader-v1'$new$);
 saver:=replace(saver,'Las nuevas lecturas requieren Predicted11 top3 global + top3 club','Las nuevas lecturas requieren el líder de Predicted11 del club');
 execute builder;
 execute saver;
 select jsonb_agg(jsonb_build_array(oid,proowner,proacl,prosecdef,proconfig,provolatile) order by oid)
 into after_meta from pg_proc where oid in ('forecast_season.build_team(jsonb,interval)'::regprocedure,'forecast_season.save_draft(text,jsonb)'::regprocedure);
 if after_meta is distinct from before_meta then raise exception 'Predicted11 function metadata changed'; end if;
end;
$migration$;
commit;
