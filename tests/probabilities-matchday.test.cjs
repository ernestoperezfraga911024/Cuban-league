'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),{JSDOM}=require('jsdom');
const {people}=require('../scripts/probabilities/model.cjs');
const {projection,validate}=require('../scripts/probabilities/matchday.cjs');
const {publish}=require('../scripts/probabilities/publish-matchday.cjs');
const initial=require('../data/matchdays.json');
const read=file=>readFileSync(require.resolve('../'+file),'utf8');
const start=Date.parse('2027-01-02T13:00:00Z'),round={day:18,start},now=start-24*3600000;
const rows=Array.from({length:16},(_,k)=>people.map((p,i)=>({
 participant_name:p.name,matchday:k+1,points:40+(i*3+k)%30,goals:i%3,clean_sheets:k%2,
 negative_balance_no_score:false,has_postponed_matches:false
}))).flat();
const group={day:18,kickoff:new Date(start).toISOString(),teams:people.map((participant,i)=>({
 participant,result:{[i?'xi':'draft']:{total:65-i,lineup:Array(i?11:10).fill({})}}
}))};

test('J17 se guardó antes del inicio, con 19 IDs y sin exponer el once ni datos privados',()=>{
 const d=validate(initial).rounds[0];
 assert.equal(d.day,17);assert.equal(d.closed,16);assert.equal(d.method,'xi-form');
 assert.deepEqual(d.teams.map(t=>t.id),people.map(p=>p.id));
 for(const t of d.teams)assert.deepEqual(Object.keys(t),['id','points','win','podium']);
 for(const patch of [r=>r.saved=r.kickoff,r=>r.teams.pop(),r=>r.teams[1].id=1,r=>r.teams[0].win++]){
  const a=structuredClone(initial);patch(a.rounds[0]);assert.throws(()=>validate(a));
 }
});

test('una sola jornada, con el mismo criterio para los 19 y sin contaminación de adelantadas ni puntos acumulados',()=>{
 const a=projection(rows,round,now,group);
 const extra=rows.slice(0,19).map(r=>({...r,matchday:23,points:500,has_postponed_matches:true}));
 assert.deepEqual(projection([...extra,...rows].reverse(),round,now,group),a);
 assert.ok(a.teams.every(t=>t.points>25&&t.points<80));
 assert.ok(a.teams[0].points>a.teams.at(-1).points);
 assert.equal(a.teams.reduce((s,t)=>s+t.win,0),100000);
 assert.equal(a.teams.reduce((s,t)=>s+t.podium,0),300000);
 assert.equal(projection(rows,round,now).method,'form');
 assert.throws(()=>projection(rows,round,start,group));
 assert.throws(()=>projection(rows,round,now-8*3600000,group));
 assert.throws(()=>projection([...rows,{matchday:18}],round,now,group));
 assert.throws(()=>projection(rows,round,now,{...group,teams:group.teams.slice(1)}));
});

test('el archivo solo añade jornadas, verifica la relectura y nunca vuelve a calcular un corte',async()=>{
 let stored,puts=0;
 const api=async(method,path,body)=>{
  if(method==='GET'){
   assert.equal(path,'contents/matchdays.json?ref=probabilities-feed');
   if(!stored)throw Object.assign(Error('missing'),{status:404});
   return {content:stored,sha:'abcd'};
  }
  assert.equal(method,'PUT');assert.equal(path,'contents/matchdays.json');
  assert.equal(body.branch,'probabilities-feed');assert.equal(body.sha,stored?'abcd':undefined);
  stored=body.content;puts++;
 };
 const never=()=>assert.fail('No recalcular');
 await publish(api,()=>null,never,()=>now);
 const data=()=>JSON.parse(Buffer.from(stored,'base64'));
 assert.deepEqual(data(),initial);
 const item=projection(rows,round,now,group);
 await assert.rejects(publish(api,()=>round,()=>item,()=>start),/vencido/);
 await publish(api,()=>round,()=>item,()=>now);
 await publish(api,()=>round,never,()=>now);
 assert.equal(puts,2);
 assert.deepEqual(data().rounds,[initial.rounds[0],item]);
});

function setup(archive=initial){
 const dom=new JSDOM(read('index.html'),{runScripts:'outside-only',url:'https://league.test/?section=current&view=pronosticos'});
 const w=dom.window,doc=w.document,host=doc.getElementById('probContent');
 const live=people.map((p,i)=>({participantName:p.name,matchday:23,points:i,goals:0,cleanSheets:0,hasPostponedMatches:true}));
 w.fetch=async()=>({ok:true,text:async()=>JSON.stringify(archive)});
 w.CubanLeagueViewer={getChoice:()=>({participantId:1})};
 w.eval(read('probabilities.js'));
 w.live=live;w.people=people;
 const app=read('app.js');
 const weekly=w.eval('(()=>{const LIVE_MATCHDAY_ROWS=window.live,activeParticipants=()=>window.people;'+
  app.slice(app.indexOf('function sortStandings('),app.indexOf('// The existing flag'))+
  app.slice(app.indexOf('function weeklyStandings('),app.indexOf('function cumulativeStandings('))+';return weeklyStandings;})()');
 return {live,host,close:()=>w.close(),open:(state='ready')=>w.CubanProbabilities.open(host,people,live,state,false,weekly)};
}

test('la previa permanece visible con J23 adelantada y el comparativo exige 19 filas y el cierre oficial',async t=>{
 const a=setup();t.after(a.close);await a.open();
 const one=s=>a.host.querySelector(s);
 assert.equal(a.host.querySelectorAll('tbody tr').length,19);
 assert.equal(one('h2').textContent,'Jornada 17');
 assert.match(one('.pb-chosen').textContent,/Ernesto/);
 const preview=one('tbody').textContent;
 assert.equal(one('.pr-score'),null);
 const actual=people.map((p,i)=>({matchday:17,participantName:p.name,points:40+i,goals:0,cleanSheets:0,hasPostponedMatches:false}));
 a.live.push(...actual.slice(1));await a.open();assert.match(a.host.textContent,/Faltan resultados/);
 a.live.push(actual[0]);actual[0].matchdayPhase='verifying';await a.open();
 assert.match(a.host.textContent,/Líder provisional/);assert.equal(one('.pr-score'),null);
 actual[0].matchdayPhase=null;actual[0].hasPostponedMatches=true;await a.open();
 assert.equal(one('.pr-score'),null);
 actual[0].hasPostponedMatches=false;await a.open();
 assert.match(one('.pr-score').textContent,/puestos exactos/);
 assert.match(one('tbody tr').textContent,/Mario Fernandez/);
 assert.equal(one('.pr-up').textContent,'↑16');
 one('[data-prob=original]').click();assert.equal(one('tbody').textContent,preview);
 one('[data-prob=actual]').click();
 actual[0].points=58;actual[0].goals=1;await a.open();
 assert.match(one('tbody tr').textContent,/Ernesto/);
 assert.equal(one('.pr-up').textContent,'↑1');
 await a.open('stale');assert.equal(one('.pr-score'),null);
 a.live.pop();await a.open();assert.equal(one('.pr-score'),null);
});

test('historial por jornada, aciertos exactos, podio y rechazo de archivos incompatibles',async t=>{
 const archive=structuredClone(initial);
 archive.rounds.push({...archive.rounds[0],day:18,saved:new Date(now).toISOString(),kickoff:new Date(start).toISOString()});
 const a=setup(archive);t.after(a.close);
 const order=initial.rounds[0].teams.slice().sort((a,b)=>b.points-a.points);
 a.live.push(...order.map((r,i)=>({matchday:17,participantName:people[r.id-1].name,points:75-i,goals:1,cleanSheets:0})));
 await a.open();assert.equal(a.host.querySelector('h2').textContent,'Jornada 18');
 const select=a.host.querySelector('#prDay');select.value='17';select.onchange();
 assert.match(a.host.textContent,/19\/19 puestos exactos/);assert.match(a.host.textContent,/3\/3 en el podio/);
 await a.open();assert.equal(a.host.querySelector('h2').textContent,'Jornada 17');
 archive.rounds[1].day=17;
 const bad=setup(archive);t.after(bad.close);await bad.open();
 assert.equal(bad.host.querySelector('table'),null);assert.match(bad.host.textContent,/No se pudo verificar/);
});
