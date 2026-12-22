'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');
const {project}=require('../director/projection.mjs');
const {availability}=require('../director/advice.mjs');
const {continuity}=require('../director/continuity.mjs');
const {returnsFor}=require('../director/returns.mjs');
const {timeline,clubByCode}=require('../director/fixtures.mjs');

const now=Date.parse('2026-12-19T15:00Z'),season='2026-27';
const games=timeline(),codes=new Map(Array.from({length:1500},(_,i)=>[clubByCode(i),i]));
function forecast(tokens,days,overrides={},team='valencia'){
  const card=Object.entries(tokens).map(([d,token])=>d+':'+token+':'+codes.get(games.get(team+'/'+d).opponent)).join(',');
  const p={id:'42',team,position:'MC',chance:.5,probability:null,fixture:{opponent:'sevilla',home:false},...overrides};
  const scoring={season,at:new Date(now).toISOString(),cards:{42:card},unavailable:{42:days}};
  return project([p],{market:{season},scoring,now,round:{day:18,start:now+1}}).players[0];
}
test('cuatro oportunidades por fecha real, sin contar lesiones ni sanciones como suplencias',()=>{
  const games={1:'2s',2:'6s',3:'x',4:'x',5:'x',12:'2s',13:'6s',14:'8s',15:'x',16:'4s'};
  const original=forecast(games),p=forecast(games,[3,4,5,15]);
  assert.deepEqual([original.starts,original.games,original.chance],[3,4,4/6]);
  assert.deepEqual([p.starts,p.games,p.chance],[4,4,5/6]);
  assert.equal(p.byRole,false);
  assert.equal(p.history.length,original.history.length);
  assert.deepEqual(p.scores,original.scores);
  assert.equal(p.history.filter(g=>g.role==='x').length,4);
  assert.match(availability(p),/4 de los últimos 4.*lesión o sanción.*83,3 %/);
  const role=continuity(p);
  assert.deepEqual([role.starts,role.n,role.recent,role.rate],[6,6,4,1]);
  const injured={...p,status:'injured'};
  const path=returnsFor({round:{day:18},players:[injured]},{now,returns:new Map([['42',19]])});
  assert.equal(path.get('42').rate,7/8);
  const q=forecast({8:'14s',12:'4s',13:'2b',14:'5s',15:'5s',16:'x'},[16],{},'athletic-club');
  assert.deepEqual([q.starts,q.games,q.chance],[3,4,4/6]);
});
test('solo se excluyen ausencias confirmadas, nunca notas, suplencias, ceros o descartes técnicos',()=>{
  const p=forecast({1:'x',2:'x',3:'0b',4:'-1s',5:'u',6:'x'},[1,3,4,6]);
  assert.deepEqual([p.starts,p.games,p.chance],[1,3,2/5]);
  assert.deepEqual(p.scores,[0,-1]);
  assert.deepEqual(p.history.filter(g=>g.forced).map(g=>g.day),[1,6]);
  assert.equal(forecast({1:'x',2:'4s'},'1').games,2);
  const empty=forecast({1:'x',2:'x'},[1,2],{chance:.15,games:2,starts:0});
  assert.deepEqual([empty.games,empty.chance,empty.supported],[0,.5,false]);
});
test('mantiene el pronóstico publicado, el tope de duda, la omisión y la baja vigente',()=>{
  const tokens={1:'4s',2:'5s',3:'7s',4:'x',5:'3s'};
  for(const opts of [{probability:0,chance:0},{probability:33,chance:.33},{unlistedBy:3,chance:.1},
    {status:'doubt',chance:.5},{status:'injured',chance:0},{status:'suspended',chance:0}]){
    const p=forecast(tokens,[4],opts);
    assert.equal(p.chance,opts.chance);
    if(!opts.chance)assert.equal(p.supported,false);
  }
});

test('el refresco comparte solo jornadas de baja verificadas y conserva las tarjetas antiguas',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const file=name=>fs.readFileSync(require.resolve('../supabase/migrations/'+name+'.sql'),'utf8');
  await db.exec(`
    create schema private;
    create role anon; create role authenticated; create role service_role;
    create table private.director_scoring(singleton boolean primary key default true, packet jsonb);
    create table private.director_scorecards(id text,read_at timestamptz,card jsonb);
    create table private.director_calendar(day integer,kickoff timestamptz,games jsonb);
    create table private.director_context(singleton boolean,venue_at timestamptz,venues jsonb);
  `);
  const rows=['injury','red','five','double','red:not-played','other','jersey','bench','injury','red']
    .map((flag,i)=>[i+1,[6,7].includes(i)?0:null,i===9?'':'19',i===8?'scheduled':'played',flag,[]]);
  await db.query("insert into private.director_scorecards values('42',now(),$1)",[JSON.stringify({rows})]);
  const original=file('20261214182407_director_scoring_engine');
  await db.exec(original.slice(original.indexOf('create function private.refresh_director_scores'),original.indexOf('create function private.record_director_scores')));
  await db.exec('select private.refresh_director_scores()');
  await db.exec(file('20261214184948_director_league_sports'));
  const packet=async()=> (await db.query('select packet,scoring from private.director_scoring,public.director_league_sports')).rows[0];
  const before=await packet();
  await db.exec(file('20261219154918_director_start_availability'));
  const after=await packet();
  for(const k of ['packet','scoring']){
    assert.deepEqual(after[k],{...before[k],unavailable:{42:[1,2,3,4]}});
  }
  await db.exec(`update private.director_scoring set packet=jsonb_set(packet,'{unavailable}',
    '{"42":[1,8,30,39,"injury"],"unknown":[1],"40":[2]}')`);
  assert.deepEqual((await packet()).scoring.unavailable,{42:[1]});
  await db.exec(`update private.director_scorecards set card=jsonb_set(card,'{rows,0,4}','"red:not-played"');
    select private.refresh_director_scores()`);
  assert.deepEqual((await packet()).scoring.unavailable,{42:[2,3,4]});
});

test('acciones de toda la temporada · dos paquetes iguales, marcas verificadas y sin filas privadas',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const file=name=>fs.readFileSync(require.resolve('../supabase/migrations/'+name+'.sql'),'utf8');
  await db.exec(`
    create schema private; create role anon; create role authenticated; create role service_role;
    create table private.director_scoring(singleton boolean primary key default true, packet jsonb);
    create table private.director_scorecards(id text,read_at timestamptz,card jsonb);
    create table private.director_calendar(day integer,kickoff timestamptz,games jsonb);
    create table private.director_context(singleton boolean,venue_at timestamptz,venues jsonb);
  `);
  const rows=[[1,14,'19','played','jersey',['events-goal','events-yellow','events-goal','events-assist']],
    [2,0,'19','played','bench',['events-penalty']],[3,null,'19','played','five',[]],
    [4,11,'19','scheduled','jersey',['events-goal']],[5,12,'19','played','jersey',['events-saved_penalty']]];
  await db.query("insert into private.director_scorecards values('42',now(),$1)",[JSON.stringify({rows})]);
  const flags=file('20261217235500_director_action_closures');
  await db.exec(flags.slice(flags.indexOf('create function private.director_action_flags'),flags.indexOf('create function private.director_action_snapshot')));
  const original=file('20261214182407_director_scoring_engine');
  await db.exec(original.slice(original.indexOf('create function private.refresh_director_scores'),original.indexOf('create function private.record_director_scores')));
  await db.exec('select private.refresh_director_scores()');
  await db.exec(file('20261214184948_director_league_sports'));
  await db.exec(file('20261219154918_director_start_availability'));
  const packet=async()=> (await db.query('select packet,scoring from private.director_scoring,public.director_league_sports')).rows[0];
  const before=await packet();
  await db.exec(file('20261222172042_director_scoring_events'));
  const after=await packet();
  for(const k of ['packet','scoring'])assert.deepEqual(after[k],{...before[k],highlights:{42:{1:'gga',2:'p',5:'s'}}});
  for(const raw of [{42:{3:'g'}},{42:{4:'g'}},{42:{1:'hello'}},{42:{1:'g',2:'unknown'}},{43:{1:'g'}}]){
    await db.query("update private.director_scoring set packet=jsonb_set(packet,'{highlights}',$1)",[JSON.stringify(raw)]);
    assert.deepEqual((await packet()).scoring.highlights,{});
  }
  await db.exec(`update private.director_scorecards set card=jsonb_set(card,'{rows,1,5}','["unknown"]');
    select private.refresh_director_scores()`);
  assert.deepEqual((await packet()).scoring.highlights,{});
});
