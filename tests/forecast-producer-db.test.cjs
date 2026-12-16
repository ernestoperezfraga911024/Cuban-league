'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const {compile}=require('../scripts/forecast/editorial-producer.cjs');
const {SeasonGateway}=require('../scripts/forecast/season-gateway.cjs');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
// Import shared synthetic data without importing another test module.
const {example}=require('./fixtures/forecast-producer.cjs');
test('producer and gateway run against PostgreSQL v6 with the installed legacy hashes preserved',async t=>{
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema forecast_league;create schema forecast_season;create schema forecast_publish;
 create table forecast_league.teams(team text primary key,source_urls jsonb);
 create table forecast_league.roster(id text primary key,team text,name text);
 create table forecast_season.fixtures(key text primary key,matchday int,home text,away text,kickoff_at timestamptz,source_urls jsonb);
 create table forecast_season.control(singleton boolean primary key,mode text);insert into forecast_season.control values(true,'automatic');
 create table forecast_season.attempts(key text,run_key text,team text,outcome text);
 create table forecast_season.runs(key text,expected jsonb);
 create table forecast_season.recovery_requests(run_key text,expires_at timestamptz,closed_at timestamptz);
 create function forecast_season.check_attempt(text,text) returns text language sql as $$select $1||'-'||$2$$;
 create function forecast_season.register_fixture(jsonb) returns jsonb language sql as $$select $1$$;`);
 const sql=read('docs/forecast-publish/editorial-v4.sql');await db.exec(sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION'),sql.indexOf('-- Arithmetic/evidence')));
 const rollback=read('docs/forecast-publish/candidates-rollback.sql');await db.exec(rollback.slice(rollback.indexOf('CREATE OR REPLACE FUNCTION')));
 await db.exec(read('docs/forecast-publish/candidates.sql'));await db.exec(read('docs/forecast-publish/editorial-v5.sql'));await db.exec(read('docs/forecast-publish/source-summary.sql'));
 const hashes=(await db.query("select md5(pg_get_functiondef('forecast_publish.assess(jsonb)'::regprocedure)) assess,md5(pg_get_functiondef('forecast_season.build_team(jsonb,interval)'::regprocedure)) builder")).rows[0];
 assert.deepEqual(hashes,{assess:'1e3dae90e7f37624d6b5ca686835cefe',builder:'f30f730355203b835804b2f6c08b7188'});
 await db.exec(read('docs/forecast-publish/editorial-v6.sql'));
 await db.exec(read('docs/forecast-publish/starter-alternatives.sql'));
 await db.exec(read('docs/forecast-publish/selection-priority.sql'));
 const season=read('docs/forecast-publish/season.sql'),saveStart=season.indexOf('create function forecast_season.save_draft');
 await db.exec(season.slice(saveStart,season.indexOf('$body$;',saveStart)+8));
 await db.exec(read('docs/forecast-publish/predicted11-top3.sql'));
 // Reproduce the installed freshness guard before applying the production-pinned migration.
 const saver=(await db.query("select pg_get_functiondef('forecast_season.save_draft(text,jsonb)'::regprocedure) def")).rows[0].def;
 const updateDraft=' update forecast_season.drafts set run_key=k';
 await db.exec(saver.replace(updateDraft,` if (
   exists(select 1 from public.forecast_season_public old where old.team=p->>'team' and (old.payload->>'evidence_at')::timestamptz>(v_projection->>'evidence_at')::timestamptz)
   or exists(select 1 from forecast_season.drafts old where old.team=p->>'team' and (old.projection->>'evidence_at')::timestamptz>(v_projection->>'evidence_at')::timestamptz))
  then raise exception 'Ya existe evidencia más reciente para este equipo' using errcode='40001';end if;
`+updateDraft));
 await db.exec(read('docs/forecast-publish/predicted11-club-leader.sql'));
 await db.exec(read('docs/forecast-publish/club-weights-v1.sql'));
 await db.exec(read('docs/forecast-publish/base-signals.sql'));
 const x=example(),f=x.review.fixture,urls=Object.fromEntries(Object.entries(x.packet.docs).filter(([k])=>k!=='comuniate_team').map(([id,d])=>[id,d.url]));
 await db.query('insert into forecast_league.teams values($1,$2)',[x.packet.team,JSON.stringify(urls)]);
 await db.query('insert into forecast_season.fixtures values($1,$2,$3,$4,$5,$6)',[f.key,f.matchday,f.home,f.away,f.kickoff_at,JSON.stringify(urls)]);
 for(const p of x.roster)await db.query('insert into forecast_league.roster values($1,$2,$3)',[p.id,p.team,p.name]);
 let captured;
 const gateway=new SeasonGateway({runKey:'season-test',execute:async({query})=>{captured=query;try{const rs=await db.exec(query);return rs.find(r=>r.rows[0]?.result)?.rows[0].result;}catch(error){await db.exec('rollback');throw error;}}});
 // Reproduce Valencia's real failure: JS accepted +00:00 but SQL requires UTC Z.
 x.review.fixture.kickoff_at=x.review.fixture.kickoff_at.replace('Z','+00:00');
 for(const pct of [null,0,60,100]) {
  x.packet.observations.comuniate[0].probability=pct;
  const {payload,fixture}=compile(x.packet,x.review,x.roster,x.window),r=await gateway.validate(x.packet.team,fixture,payload);
  assert.equal(r.projection.players.length,11);assert.equal(r.projection.candidates.length,1);
  assert.equal(r.scores.length,12);assert.equal(r.projection.method_version,'editorial-v6');
  assert.equal(r.projection.players[0].probability,payload.proposal.players[0].probability);
 }
 assert.match(captured,/set_config/);
 x.packet.observations.comuniate[1].probability=0;
 x.packet.observations.comuniate[2].probability=0;
 x.review.selection.players[1].alternative_id=x.roster[2].id;
 x.review.sources.comuniate.alternatives.push({...x.packet.observations.comuniate[2],probability:0});
 x.packet.comuniate_alternatives.players.push({...x.packet.observations.comuniate[2],probability:0});
 const roles=compile(x.packet,x.review,x.roster,x.window),verified=await gateway.validate(x.packet.team,roles.fixture,roles.payload);
 assert.equal(roles.source_roles.length,1);assert.equal(verified.projection.players[1].alternative.id,x.roster[2].id);
 assert.equal(verified.projection.players[2].probability,68);assert.equal(verified.projection.candidates.length,1);
 const regression=require('./fixtures/forecast-producer.cjs').priorityExample();
 // Use the already registered fixture with the same instant (test creation can cross a second).
 regression.review.fixture=structuredClone(x.review.fixture);
 regression.packet.expected_fixture=structuredClone(x.packet.expected_fixture);
 for(const source of Object.values(regression.review.sources))source.observed_fixture=structuredClone(x.review.sources.futbolfantasy.observed_fixture);
 regression.review.predicted11.observed_fixture=structuredClone(x.review.sources.futbolfantasy.observed_fixture);
 const adjusted=compile(regression.packet,regression.review,regression.roster,regression.window);
 // Recreate the pre-penalty input for the migration chain and historical retries.
 const prioritized=structuredClone(adjusted);
 delete prioritized.payload.bench_slots;
 prioritized.payload.proposal.players[6].probability=55;
 prioritized.payload.proposal.players[6].reason=prioritized.payload.proposal.players[0].reason;
 const proof=await gateway.validate(regression.packet.team,prioritized.fixture,prioritized.payload);
 assert.equal(proof.projection.players[6].probability,55);assert.equal(proof.projection.players[6].alternative.id,x.roster[6].id);
 // Earlier evidence is readable and retryable after saving. Only the club leader can enter a new save.
 const build=async p=>(await db.query('select forecast_season.build_team($1::jsonb) p',[JSON.stringify(p)])).rows[0].p;
 const profiles=require('../data/forecast-club-weights-v1.json');
 const evaluate=require('../forecast-predicted11-method.js').evaluate;
 assert.equal(Object.keys(profiles).length,20);
 for(const [club,weights] of Object.entries(profiles)){
  assert.equal(Object.values(weights).reduce((sum,w)=>sum+w,0),100);
  for(const ballots of [0,1])for(const id of Object.keys(weights)){
   const assessment=structuredClone(prioritized.payload.proposal.players[0].assessment);
   for(const s of assessment.sources){
    if(s.id==='predicted11')Object.assign(s,{ballots,prediction:ballots?'consensus':'not_available',votes:ballots?Number(id===s.id):null});
    else s.probability=id===s.id?100:0;
   }
   const {rows:[row]}=await db.query('select forecast_publish.club_weights_v1($1) profile,forecast_publish.assess_club_v1($2,$1) score',[club,JSON.stringify(assessment)]);
   assert.deepEqual(row.profile,weights);
   assert.equal(row.score,evaluate(assessment,weights).probability,club+' '+id+' '+ballots);
  }
 }
 const barca=structuredClone(prioritized.payload.proposal.players[0].assessment);
 for(const src of barca.sources){
  if(src.id==='predicted11')Object.assign(src,{prediction:'not_available',probability:null,ballots:0,votes:null});
  else Object.assign(src,{prediction:'starter',probability:src.id==='futbolfantasy'?70:null});
 }
 for(const [prediction,observed,score] of [['starter',null,82],['starter',0,47],['starter',70,74],['alternative',null,63],['not_listed',null,57]]){
  Object.assign(barca.sources.find(s=>s.id==='comuniate'),{prediction,probability:observed});
  const policy=prioritized.payload.signal_policy;
  const {rows:[row]}=await db.query('select forecast_publish.assess_club_v1($1,$2,$3) score,forecast_publish.assess_club_v1($1,$2) legacy',[JSON.stringify(barca),'fc-barcelona',policy]);
  assert.equal(row.score,score);assert.equal(evaluate(barca,profiles['fc-barcelona'],policy).probability,score);
  if(prediction==='starter' && observed===null)assert.equal(row.legacy,67);
 }
 assert.deepEqual(proof.projection.source_weights,profiles.alaves);
 assert.equal(proof.projection.weight_policy,'club-weights-v1');
 for(const change of [p=>p.source_weights=profiles['real-madrid'],p=>delete p.source_weights,p=>delete p.weight_policy,p=>p.weight_policy='unapproved']){
  const bad=structuredClone(prioritized.payload);change(bad);await assert.rejects(build(bad),e=>e.code==='22023');
 }
 const priorClub=structuredClone(prioritized.payload);
 delete priorClub.signal_policy;
 for(const player of [...priorClub.proposal.players,...priorClub.proposal.candidates])
  player.probability=evaluate(player.assessment,profiles.alaves).probability;
 const priorProjection=await build(priorClub);
 assert.equal(priorProjection.signal_policy,undefined);
 assert.notEqual(priorProjection.players[0].probability,proof.projection.players[0].probability);
 assert.equal(proof.projection.signal_policy,'base-signals-90-40-25');
 const badSignals=structuredClone(prioritized.payload);badSignals.signal_policy='unknown';
 await assert.rejects(build(badSignals),e=>e.code==='22023');
 const oldWeights=structuredClone(priorClub);
 delete oldWeights.weight_policy;delete oldWeights.source_weights;
 for(const player of [...oldWeights.proposal.players,...oldWeights.proposal.candidates])
  player.probability=require('../forecast-predicted11-method.js').evaluate(player.assessment).probability;
 const oldProjection=await build(oldWeights);
 assert.equal(oldProjection.players[6].probability,61);
 assert.equal(Object.hasOwn(oldProjection,'source_weights'),false);
 function historical(size){
  const old=structuredClone(oldWeights),source=old.sources[3],club=source.rankings[0];
  if(size===7)delete source.selection_policy;else source.selection_policy='top3-global-top3-club-v1';
  for(let rank=2;rank<=size;rank++){
   const id=String(rank+1),url='https://www.predicted11.com/es/usuario/author'+id;
   club.authors.push({id,rank,url});
   source.predictions.push({...source.predictions[0],author_id:id,url,status:'not_created',starters:[],starter_ids:[]});
  }
  source.rankings.push({...structuredClone(club),kind:'global',url:'https://www.predicted11.com/es/laliga/ranking-global'});
  return old;
 }
 const legacy=historical(7),top3=historical(3);
 for(const old of [legacy,top3])assert.deepEqual(await build(old),oldProjection);
 for(const change of [s=>s.selection_policy='unknown',s=>s.rankings[0].authors[0].rank=2,s=>s.rankings[0].authors.push(top3.sources[3].rankings[0].authors[1]),s=>s.rankings.push(top3.sources[3].rankings[1]),s=>s.rankings=[top3.sources[3].rankings[1]],s=>s.predictions.push(s.predictions[0]),s=>s.predictions[0].author_id='77']){
  const bad=structuredClone(prioritized.payload);change(bad.sources[3]);await assert.rejects(build(bad),e=>e.code==='22023');
 }
 const wrongPolicy=structuredClone(legacy);wrongPolicy.sources[3].selection_policy='club-leader-v1';
 await assert.rejects(build(wrongPolicy),/ranking del club/);
 await db.exec('alter table forecast_season.attempts add column input_hash text;');
 await assert.rejects(db.query('select forecast_season.save_draft($1,$2::jsonb)',['season-test',JSON.stringify(oldWeights)]),/requieren pesos por club/);
 await assert.rejects(db.query('select forecast_season.save_draft($1,$2::jsonb)',['season-test',JSON.stringify(priorClub)]),/requieren señales base/);
 for(const old of [legacy,top3])await assert.rejects(db.query('select forecast_season.save_draft($1,$2::jsonb)',['season-test',JSON.stringify(old)]),/requieren el líder/);
 await db.query("insert into forecast_season.attempts(key,run_key,team,outcome,input_hash) values('season-test-alaves','season-test','alaves','saved',md5($1::jsonb::text))",[JSON.stringify(legacy)]);
 const saved=(await db.query('select forecast_season.save_draft($1,$2::jsonb) result',['season-test',JSON.stringify(legacy)])).rows[0].result;
 assert.equal(saved.already_saved,true);assert.deepEqual(await build(legacy),oldProjection);
 await db.query('update forecast_season.attempts set input_hash=md5($1::jsonb::text)',[JSON.stringify(priorClub)]);
 const replay=await db.query('select forecast_season.save_draft($1,$2::jsonb) result',['season-test',JSON.stringify(priorClub)]);
 assert.equal(replay.rows[0].result.already_saved,true);
 assert.deepEqual(await build(priorClub),priorProjection);
 await db.exec('delete from forecast_season.attempts');
 await db.exec(`alter table forecast_season.fixtures add column verified_at timestamptz default now();
 alter table forecast_season.control add column version int default 0;
 alter table forecast_season.attempts add column fixture_key text;
 create table forecast_season.drafts(team text primary key,run_key text,fixture_key text,payload jsonb,projection jsonb,checked_at timestamptz,outcome text,reason text);
 create table public.forecast_season_public(team text primary key,payload jsonb,checked_at timestamptz,status text,attempted_fixture_key text);
 insert into forecast_season.drafts(team) values('alaves');insert into public.forecast_season_public(team,status) values('alaves','pending');`);
 const newSaved=(await db.query('select forecast_season.save_draft($1,$2::jsonb) result',['season-test',JSON.stringify(prioritized.payload)])).rows[0].result;
 assert.equal(newSaved.outcome,'saved');assert.deepEqual((await db.query('select payload from forecast_season.drafts')).rows[0].payload,prioritized.payload);
 await db.exec('delete from forecast_season.attempts');
 // The gateway picks only a verified link from the exact fixture, even if a newer
 // unavailable snapshot has replaced it. It returns no ballots or old bodies.
 await db.exec(`create schema forecast_history;create table forecast_history.snapshots(id int,fixture_key text,team text,published_at timestamptz,projection jsonb);
 create function forecast_season.plan() returns jsonb language sql as $$select jsonb_build_object('run_key','season-test','teams',jsonb_build_array(jsonb_build_object('team',t.team,'fixture',to_jsonb(f)))) from forecast_league.teams t join forecast_season.fixtures f on t.team=f.home$$;`);
 const matchUrl='https://www.predicted11.com/es/laliga/partido/999-test';
 for(const [id,key,team,status,url]of [[1,f.key,f.away,'read',matchUrl],[2,f.key,f.home,'unavailable','https://www.predicted11.com/es/laliga/'],[3,'other-fixture',f.home,'read',matchUrl+'-wrong'],[4,f.key,'other-team','read',matchUrl+'-wrong']])await db.query('insert into forecast_history.snapshots values($1,$2,$3,now()+$4*interval \'1 minute\',$5)',[id,key,team,id,JSON.stringify({sources:[{id:'predicted11',status,url}],players:['must-not-be-copied']})]);
 const plan=await gateway.plan(f.home);assert.equal(plan.teams[0].predicted11_locator.url,matchUrl);assert.equal(plan.teams[0].predicted11_locator.fixture_key,f.key);
 assert.deepEqual(Object.keys(plan.teams[0].predicted11_locator).sort(),['fixture_key','published_at','team','url']);
 // Exercise the first registration and both sides of the transaction guard.
 await db.exec(`create or replace function forecast_season.plan() returns jsonb language sql as $$
  select jsonb_build_object('teams',jsonb_agg(jsonb_build_object('team',t.team,'paused',false,
    'needs_fixture',f.key is null,'fixture',to_jsonb(f)))) from forecast_league.teams t
  left join lateral (select * from forecast_season.fixtures where home=t.team order by kickoff_at limit 1) f on true
 $$;
 create or replace function forecast_season.register_fixture(jsonb) returns jsonb language sql as $$
  insert into forecast_season.fixtures(key,matchday,home,away,kickoff_at,source_urls,verified_at)
  select $1->>'key',($1->>'matchday')::int,$1->>'home',$1->>'away',($1->>'kickoff_at')::timestamptz,
    (select jsonb_object_agg(s->>'id',s->>'url') from jsonb_array_elements($1->'sources') s),now()
  on conflict(key) do update set verified_at=now() returning to_jsonb(fixtures)
 $$;
 delete from forecast_season.fixtures;`);
 assert.equal((await gateway.validate(f.home,prioritized.fixture,prioritized.payload,{discovering:true})).projection.players.length,11);
 await db.query("update forecast_season.fixtures set key='already-planned' where key=$1",[f.key]);
 await assert.rejects(gateway.validate(f.home,prioritized.fixture,prioritized.payload,{discovering:true}),/Calendar plan changed/);
 await db.exec('delete from forecast_season.fixtures');
 await db.exec(`create or replace function forecast_season.plan() returns jsonb language sql as $$
  select jsonb_build_object('teams',jsonb_build_array(jsonb_build_object('team','alaves','paused',false,'needs_fixture',true,'fixture',null)))
 $$`);
 await assert.rejects(gateway.validate(f.home,prioritized.fixture,prioritized.payload,{discovering:true}),/not next in the server plan/);
 assert.equal((await db.query('select count(*)::int n from forecast_season.fixtures')).rows[0].n,0);
 await db.query('select forecast_season.register_fixture($1::jsonb)',[JSON.stringify(prioritized.fixture)]);
 // Restore the old inverted selection without changing any percentage or observation.
 const inverted=structuredClone(prioritized.payload),winner=inverted.proposal.players[6],loser=inverted.proposal.candidates[0];
 inverted.proposal.players[6]={...loser,slot:7,position:'MF',alternative:{id:winner.id,name:winner.name}};
 const {slot,position,alternative,...candidate}=winner;inverted.proposal.candidates=[candidate];
 await assert.rejects(gateway.validate(x.packet.team,prioritized.fixture,inverted),/alternativa supera al titular/);
 await db.exec("insert into forecast_season.runs values('season-other','[\"alaves\"]');insert into forecast_season.recovery_requests values('season-other',now()+interval '1 hour',null);");
 const built=compile(x.packet,x.review,x.roster,x.window);
 await assert.rejects(gateway.validate(x.packet.team,built.fixture,built.payload),/Overlapping active recovery/);
 // J17 only: two out of three starting selections beat one at a gap of five.
 const j=example(), jf=j.review.fixture;
 jf.matchday=17;jf.key=jf.key.replace('j13','j17');
 for(const source of Object.values(j.review.sources))Object.assign(source.observed_fixture,{key:jf.key,matchday:17});
 await db.query('insert into forecast_season.fixtures values($1,$2,$3,$4,$5,$6)',[jf.key,17,jf.home,jf.away,jf.kickoff_at,JSON.stringify(urls)]);
 function duel(gap,swap=true) {
  for (const id of ['comuniate','futbolfantasy','jornadaperfecta']){
   const flip=swap && id!=='jornadaperfecta';
   j.packet.observations[id][6]={name:j.roster[flip?11:6].name,probability:flip?50:50+gap};
   j.review.sources[id].alternatives=[{name:j.roster[flip?6:11].name,probability:flip?50+gap:50}];
  }
  j.packet.comuniate_alternatives.players=structuredClone(j.review.sources.comuniate.alternatives);
  return compile(j.packet,j.review,j.roster,j.window).payload;
 }
 const trial=duel(5);
 const baseline=await build(prioritized.payload);
 await assert.rejects(build(trial),/alternativa supera al titular/);
 const install=read('docs/forecast-publish/j17-tiebreak.sql');
 await db.exec(install);
 assert.deepEqual(await build(prioritized.payload),baseline);
 await assert.rejects(build({...prioritized.payload,j17_pairs:trial.j17_pairs}),/fuera de alcance/);
 const result=await build(trial);
 assert.equal(result.players[6].id,j.roster[11].id);
 assert.equal(result.players[6].probability,50);
 assert.equal(result.players[6].alternative.id,j.roster[6].id);
 assert.equal(result.candidates[0].probability,55);
 assert.equal(result.players[6].source_summary.filter(s=>s.prediction==='starter').length,2);
 const without=structuredClone(trial);delete without.j17_pairs;
 await assert.rejects(build(without),/alternativa supera al titular/);
 const invalid=structuredClone(trial);invalid.j17_pairs[6]=invalid.j17_pairs[0];
 await assert.rejects(build(invalid),/once base/);
 function invert(payload){
  const a=payload.proposal.players[6], b=payload.proposal.candidates[0];
  const {slot,position,alternative,...reserve}=a;
  payload.proposal.players[6]={...b,position,slot,alternative:{id:a.id,name:a.name}};
  payload.proposal.candidates=[reserve];
  return payload;
 }
 await assert.rejects(build(invert(structuredClone(trial))),/Desempate J17/);
 for(const p of [duel(6),duel(4,false)]){
  assert.equal((await build(p)).players[6].id,j.roster[6].id);
  await assert.rejects(build(invert(p)),/Desempate J17/);
 }
 assert.equal((await build(duel(0))).players[6].id,j.roster[11].id);
 const u=require('./fixtures/forecast-producer.cjs').uncoveredExample();
 u.review.fixture=u.packet.expected_fixture=structuredClone(jf);
 for(const source of Object.values(u.review.sources))source.observed_fixture=structuredClone(j.review.sources.futbolfantasy.observed_fixture);
 const gap=compile(u.packet,u.review,u.roster,u.window).payload;
 await assert.rejects(build(gap),/Falta alternativa/);
 const benchSql=read('docs/forecast-publish/bench-penalty.sql');
 const rollbackBench=benchSql.replace('undo constant boolean := false','undo constant boolean := true');
 async function testBench() {
   await db.exec(benchSql);
   assert.deepEqual(await build(prioritized.payload),baseline);
   assert.deepEqual(await build(trial),result);
   const published=await build(adjusted.payload);
   assert.equal(published.players[6].probability,45);
   assert.equal(published.players[6].alternative.id,x.roster[6].id);
   assert.equal(published.candidates[0].probability,44);
   assert.equal(published.bench_slots,undefined);
   assert.deepEqual(published.players[6].source_summary,baseline.players[6].source_summary);
   for(const change of [
     p=>p.proposal.players[6].probability=55,
     p=>p.proposal.players[6].probability=35,
     p=>p.proposal.candidates[0].probability=34,
     p=>p.bench_slots[6].pop(),
     p=>p.bench_slots[6].reverse(),
     p=>p.bench_slots[6].push('unknown'),
     p=>p.bench_slots[6]=p.bench_slots[0],
     p=>delete p.signal_policy
   ]){
     const bad=structuredClone(adjusted.payload);change(bad);
     await assert.rejects(build(bad),e=>e.code==='22023');
   }
   // Re-evaluate the losing candidate as well as the new occupant and the J17 pair.
   const flip=require('./fixtures/forecast-producer.cjs').benchDuel();
   flip.review.fixture=flip.packet.expected_fixture=structuredClone(jf);
   for(const source of Object.values(flip.review.sources))source.observed_fixture=structuredClone(j.review.sources.futbolfantasy.observed_fixture);
   const moved=compile(flip.packet,flip.review,flip.roster,flip.window).payload;
   const actual=await build(moved);
   assert.equal(actual.players[6].probability,43);
   assert.equal(actual.candidates[0].probability,39);
   assert.equal(actual.candidates[0].source_summary.filter(s=>s.prediction==='alternative').length,3);
   assert.equal(actual.players[6].alternative.id,actual.candidates[0].id);
   for(const pct of [29,49]){
    const bad=structuredClone(moved);bad.proposal.candidates[0].probability=pct;
    await assert.rejects(build(bad),/Evaluación de candidato/);
   }
   const bad=structuredClone(moved);bad.bench_slots[6].reverse();
   await assert.rejects(build(bad),/Opciones de suplentes/);
   await assert.rejects(db.query('select forecast_season.save_draft($1,$2::jsonb)',['season-test',JSON.stringify(prioritized.payload)]),/revisar suplentes/);
   await db.exec('begin;');
   const save=async p=>(await db.query('select forecast_season.save_draft($1,$2::jsonb) result',['season-test',JSON.stringify(p)])).rows[0].result;
   assert.equal((await save(adjusted.payload)).outcome,'saved');
   assert.equal((await save(adjusted.payload)).already_saved,true);
   await db.exec('rollback;');
   await db.exec(rollbackBench);
   assert.deepEqual(await build(prioritized.payload),baseline);
   await assert.rejects(build(adjusted.payload),/inconsistente/);
 }
 await testBench();
 const privateDir=process.env.FORECAST_PRIVATE_MIGRATIONS;
 await t.test('private builder accepts reviewed gaps, verifies original pairs and rolls back exactly',
  {skip:privateDir?false:'Requires the private migration and rollback'},async()=>{
   const migration=(name,sha)=>{
    const sql=fs.readFileSync(path.join(privateDir,name),'utf8');
    assert.equal(require('node:crypto').createHash('sha256').update(sql).digest('hex'),sha);
    return sql;
   };
   await db.exec(migration('no-supported-alternative.sql','951910783ee43e6c8c4a7f203b7253ef1a789693e7ce8e3864b3685ef65764d9'));
   assert.deepEqual(await build(prioritized.payload),baseline);
   assert.deepEqual(await build(trial),result);
   await db.exec(benchSql);
   assert.equal((await build(gap)).players[6].alternative_status,'no_supported_option');
   await db.exec(rollbackBench);
   await testBench();
   const pub=await build(gap),player=pub.players[6];
   assert.equal(player.probability,67);
   assert.equal(player.alternative,null);
   assert.equal(player.alternative_status,'no_supported_option');
   assert.equal(player.unavailable_options,undefined);
   assert.equal(player.source_summary.length,4);
   assert.equal(pub.players.filter(p=>p.alternative_status).length,1);
   assert.equal(pub.candidates.length,1);
   for(const mutate of [
    (p,g)=>delete g.unavailable_options,
    (p,g)=>g.unavailable_options=[u.roster[11].id],
    (p,g)=>g.unavailable_options=[g.id],
    (p,g)=>g.unavailable_options.push(g.unavailable_options[0]),
    (p,g)=>g.unavailable_options=null,
    (p,g)=>g.alternative={id:u.roster[11].id},
    p=>p.proposal.players[0].unavailable_options=[],
    p=>p.proposal.candidates=[],
    p=>delete p.j17_pairs,
    p=>p.j17_pairs[6][1]=u.roster[11].id
   ]){
    const bad=structuredClone(gap);mutate(bad,bad.proposal.players[6]);
    await assert.rejects(build(bad),/alternativa|Excepción|Desempate J17/);
   }
   const empty=structuredClone(gap);empty.proposal.players[6].unavailable_options=[];
   assert.deepEqual(await build(empty),pub);
   await db.exec(migration('no-supported-alternative-rollback.sql','08c1c097dd4c1183bf55aebeb67b6594c3736f0418bd636f40a07136ebac6b3a'));
   await assert.rejects(build(gap),/Falta alternativa/);
  });
 await db.exec(read('docs/forecast-publish/j17-tiebreak-rollback.sql'));
 assert.deepEqual(await build(prioritized.payload),baseline);
 await assert.rejects(build(trial),/alternativa supera al titular/);
 }finally{await db.close();}
});
