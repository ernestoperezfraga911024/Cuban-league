'use strict';
const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom'),{PGlite}=require('@electric-sql/pglite');
const core=require('../forecast-squad-core.js'), roster=require('../league-roster.js');
const read=f=>fs.readFileSync(f,'utf8');
const team='real-madrid';
const player=(id,probability,role,prob,listed,com)=>({id,name:id,probability,source_summary:[
  {id:'futbolfantasy',prediction:role,probability:prob},
  {id:'jornadaperfecta',prediction:listed,probability:null},
  {id:'comuniate',prediction:role,probability:com},
  {id:'predicted11',prediction:'consensus',ballots:1,votes:0,probability:null}
]});
function feed(){
 const a=player('camavinga',50,'alternative',50,'starter',null),b=player('silva',33,'starter',50,'not_listed',50);
 Object.assign(a,{slot:7,alternative:{id:b.id,name:b.name},position:'MF'});
 return [{team,status:'published',attempted_fixture_key:'game',published_at:'2026-12-23T16:00:00Z',payload:{
  team,fixture_key:'game',matchday:18,home:team,away:'getafe',players:[a],candidates:[b],
  signal_policy:'base-signals-90-40-25',weight_policy:'club-weights-v1',source_weights:{futbolfantasy:30,jornadaperfecta:30,comuniate:20,predicted11:20},
  sources:[{id:'predicted11',ballots:1}]}}];
}
const model=rows=>core.models(rows,()=>true);
test('Duelos conserva los porcentajes publicados, distingue valores estimados y no inventa un voto',()=>{
 const data=feed(),orig=structuredClone(data),d=model(data).duels[0],r=core.explain(d);
 assert.equal(d.a.probability,50);assert.equal(d.b.probability,33);
 assert.deepEqual(r.lines.map(l=>l.cells.map(x=>x.label)),[['50%','50%'],['90%*','25%*'],['40%*','50%'],['0 de 1','0 de 1']]);
 assert.match(r.title,/Jornada Perfecta/);assert.match(r.detail,/27 puntos.*7,5/);
 assert.deepEqual(orig,data);
 d.p.sources[0].ballots=0;for(const x of [d.a,d.b])Object.assign(x.source_summary[3],{ballots:0,votes:null});
 const missing=core.explain(d).lines;assert.equal(missing[3].weight,'0%');assert.equal(missing[0].weight,'37,5%');
 assert.equal(missing[3].cells[1].label,'Sin datos');
 d.b.slot=10;assert.match(core.explain(d).title,/Ambos/);
});
test('Cambios exige mismo club, partido, versión actual y una fecha anterior. Nunca transforma ausencia en cero',()=>{
 const data=feed(),m=model(data),[old]=core.snapshot(m);old.previous_at='2026-12-23T11:00:00Z';
 old.players[0].probability=62;old.players.pop();
 assert.equal(core.compare(m,[old]).changes[0].delta,-12);
 assert.equal(core.compare(m,[old]).changes[1].delta,null);
 for(const x of [{team:'other'},{fixture_key:'old'},{current_at:'2026-12-22T01:01:01Z'},{previous_at:data[0].published_at}])
  assert.equal(core.compare(m,[{...old,...x}]).comparisons.length,0);
 for(const patch of [{status:'withdrawn'},{status:'blocked'},{attempted_fixture_key:'new'}])
  assert.equal(model([{...data[0],...patch}]).clubs.size,0);
 assert.equal(core.models(data,()=>{throw Error('invalid')}).clubs.size,0);
});
test('Cambios atribuye la variación a la fuente y conserva la foto de la visita anterior',()=>{
 const rows=feed(),now=rows[0].payload;
 const old=core.snapshot(model(structuredClone(rows)));
 old[0].previous_at='2026-12-23T11:00:00Z';
 now.players[0].alternative=null;
 now.candidates[0].source_summary[2].prediction='not_listed';
 now.candidates[0].source_summary[2].probability=null;
 now.candidates[0].probability=28;
 const {changes}=core.compare(model(rows),old);
 assert.equal(changes[1].delta,-5);
 assert.match(changes[1].reason,/Comuniate dejó de incluirlo como titular.*relevo de camavinga/);
 assert.equal(old[0].players[1].probability,33);
});
test('La PWA precarga las mismas versiones que la página',()=>{
 const html=read('index.html'),cache=read('sw.js');
 for(const asset of ['forecast-squad.js','forecast-squad-core.js','forecast-squad.css','forecast-season-public.js']){
  const ref=html.split('"').find(x=>x.startsWith(asset+'?v='));
  assert.ok(ref && cache.includes("'./"+ref+"'"));
 }
});
test('Plantilla usa la identidad Mister, conserva suplentes, excedentes y huecos, sin mezclar propietarios',()=>{
 const m=model(feed()),players=[],catalog={resolve({misterPlayerId}){return this.playersByMisterId.get(misterPlayerId)},playersByMisterId:new Map()};
 for(const [i,pos] of 'PT PT DF DF DF DF MC MC MC MC DL DL DL'.split(' ').entries()){
  const id=String(i),x={id,name:'Mismo nombre',position:pos,ownerId:'one'};
  players.push(x);catalog.playersByMisterId.set(id,{id,clubId:team});
  m.players.set(team+'/'+id,{id,slot:1,probability:80-i});
 }
 const all=core.squad({players},{id:'one'},catalog,m);
 assert.equal(all.onField.length,11);assert.equal(all.others.length,2);
 assert.equal(new Set([...all.onField,...all.others].map(x=>x.id)).size,13);
 assert.equal(all.onField.filter(x=>x.position==='PT').length,1);
 players[0].ownerId='two';catalog.playersByMisterId.delete('1');
 const next=core.squad({players},{id:'one'},catalog,m);
 assert.equal(next.members.length,12);assert.equal(next.pitch[0][0],null);assert.equal(next.others.at(-1).probability,null);
});
test('Navegación y elección de los 19 perfiles, error del historial y vuelta a Clubes sin escrituras remotas',async()=>{
 const dom=new JSDOM(read('index.html'),{url:'https://test.invalid/',runScripts:'outside-only'}),w=dom.window;
 try{
  const managers='13314107 5014980 14549454 5003988 10341686 4987333 4776132 5004779 7070583 14549388 15362521 13316533 12110474 8622640 8622570 12110346 4776436 10309333 7070670 15362531'.split(' ').map((id,i)=>({id,name:'P'+i,participantId:i+1}));
  const players=managers.map((m,i)=>({id:String(i),name:'Jugador '+i,position:'MC',club:'Real Madrid',ownerId:m.id}));
  const catalog={resolve({misterPlayerId}){return this.playersByMisterId.get(misterPlayerId)},playersByMisterId:new Map(players.map(x=>[x.id,{id:'camavinga',clubId:team}])),playersById:new Map()};
  let calls=0,viewer=1;
  w.CubanLeagueViewer={getChoice:()=>({participantId:viewer})};
  w.CubanRoster=roster;w.CubanLeagueMarket={read:async()=>({managers,players,capturedAt:feed()[0].published_at})};
  w.CUBAN_LEAGUE_SUPABASE={url:'https://example.invalid'};
  w.fetch=async(url,opts)=>{assert.match(url,/forecast_previous_public/);assert.equal(opts.method,undefined);calls++;return{ok:false};};
  w.CubanForecastRoundCore={config:require('../forecast-round-config.js'),validate:()=>true};
  const photo='catalog/faces/e-camavinga.webp';
  catalog.playersById.set('camavinga',{photo});
  for(const f of ['forecast-pitch.js','forecast-context.js','forecast-squad-core.js','forecast-squad.js'])w.eval(read(f));
  w.CubanForecastContext.loadAlerts=async()=>new Map([[core.key(team,'camavinga'),{status:'doubt',period:'Sin tiempo estimado de baja'}]]);
  const $=s=>w.document.querySelector(s),tab=s=>$('[data-fs-tab="'+s+'"]').click();
  w.document.dispatchEvent(new w.CustomEvent('forecast:loaded',{detail:{catalog,rows:feed(),selected:team}}));
  assert.equal(calls,0);tab('squad');await new Promise(r=>setTimeout(r,10));
  assert.equal($('[data-fs-person]').options.length,19);
  assert.equal($('#fs-panel .fc-recovery-row img').getAttribute('src'),photo);
  for(let id=1;id<=19;id++){
   const select=$('[data-fs-person]');select.value=String(id);select.dispatchEvent(new w.Event('change',{bubbles:true}));
   assert.equal($('.fs-player .fs-name').textContent,'Jugador '+(id-1));
  }
  viewer=2;w.dispatchEvent(new w.Event('cuban-viewer-change'));assert.equal($('[data-fs-person]').value,'2');
  assert.equal($('[data-fs-tab="duels"]'),null);
  for(const source of ['.fs-player','.fs-risk','.fc-recovery-row']){
   const button=$(source);button.click();
   assert.match($('#fs-comparison[open] .fs-compare').textContent,/50%.*33%/);
   assert.equal($('[data-fs-tab="squad"]').getAttribute('aria-pressed'),'true');
   assert.equal($('[data-fs-pick]'),null);
   assert.equal($('.fs-table').querySelectorAll('tbody tr').length,4);
   $('[data-fs-close]').click();assert.equal($('#fs-comparison').open,false);
   assert.equal(w.document.activeElement,button);
  }
  let details=0;
  assert.equal(w.CubanForecastMatchup.open(team,'silva',$('.fs-player'),()=>details++),true);
  assert.match($('.fs-compare').textContent,/50%.*33%/);
  $('[data-fs-sheet]').click();assert.equal(details,1);
  assert.equal(w.CubanForecastMatchup.open('other','silva',$('.fs-player')),false);
  tab('changes');assert.match($('#fs-panel').textContent,/No se pudo cargar/);assert.equal(calls,1);
  const older=core.snapshot(model(feed()));
  older[0].previous_at='2026-12-23T11:00:00Z';
  older[0].players[0].probability=53;
  w.fetch=async()=>({ok:true,json:async()=>older});
  const next=feed();next[0].published_at='2026-12-23T19:00:00Z';
  next[0].payload.players[0].probability=57;
  w.document.dispatchEvent(new w.CustomEvent('forecast:loading'));
  w.document.dispatchEvent(new w.CustomEvent('forecast:loaded',{detail:{catalog,rows:next,selected:team}}));
  await new Promise(r=>setTimeout(r,10));
  assert.match($('.fs-my').textContent,/\+4 pp/);
  const since=$('[data-fs-since]');since.value='visit';since.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.match($('.fs-my').textContent,/\+7 pp/);
  $('[data-fs-mine]').click();assert.equal($('[data-fs-mine]').getAttribute('aria-pressed'),'true');
  tab('clubs');assert.ok($('#fs-panel').hidden);assert.ok(!$('#forecasts').classList.contains('fs-open'));
  assert.ok($('#forecastHistoryPanel') && $('#forecastPublicBody'));
 }finally{dom.window.close();}
});
test('La vista de solo lectura limita las publicaciones previas a encuentros visibles y omite evidencia privada',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create schema forecast_history;
  create table public.forecast_season_public(team text, status text,payload jsonb,published_at timestamptz,attempted_fixture_key text);
  create table public.forecast_history_public(team text,fixture_key text,visible boolean);
  create table forecast_history.snapshots(id text,team text,fixture_key text,published_at timestamptz,projection jsonb);
  insert into public.forecast_season_public values('club','published','{"fixture_key":"game"}','2026-12-23','game');
  insert into public.forecast_history_public values('club','game',true);
  insert into forecast_history.snapshots values ('1','club','game','2026-12-21','{}'),
   ('2','club','game','2026-12-22','{"players":[{"id":"p","slot":1,"probability":42,"secret":"private","source_summary":[{"id":"src","secret":"private"}]}]}'),
   ('3','club','game','2026-12-23','{}'),('4','club','other','2026-12-22 23:59','{}');`);
  const dir='supabase/migrations/',sql=read(dir+fs.readdirSync(dir).find(x=>x.endsWith('_forecast_previous_public.sql')));
  await db.exec(sql);
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   const r=(await db.query('select * from public.forecast_previous_public')).rows;
   assert.equal(r.length,1);assert.equal(r[0].players[0].probability,42);assert.doesNotMatch(JSON.stringify(r),/private|secret/);
   await assert.rejects(db.query('select * from forecast_history.snapshots'));
   await assert.rejects(db.query('delete from public.forecast_previous_public'));
   await db.exec('reset role');
  }
  await db.exec('update public.forecast_history_public set visible=false; set role anon');
  assert.equal((await db.query('select * from public.forecast_previous_public')).rows.length,0);
 }finally{await db.close();}
});
