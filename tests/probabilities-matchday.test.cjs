'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),{JSDOM}=require('jsdom');
const {people}=require('../scripts/probabilities/model.cjs');
const {projection,validate,distributions}=require('../scripts/probabilities/matchday.cjs');
const {publish}=require('../scripts/probabilities/publish-matchday.cjs');
const {calibrator}=require('../scripts/probabilities/player-tail.cjs');
const initial=require('../data/matchdays-calibrated.json');
const read=file=>readFileSync(require.resolve('../'+file),'utf8');
const start=Date.parse('2027-01-02T13:00:00Z'),round={day:18,start},now=start-24*3600000;
const rows=Array.from({length:16},(_,k)=>people.map((p,i)=>({
 participant_name:p.name,matchday:k+1,points:40+(i*3+k)%30,goals:i%3,clean_sheets:k%2,
 negative_balance_no_score:false,has_postponed_matches:false
}))).flat();
const group={day:18,kickoff:new Date(start).toISOString(),teams:people.map((participant,i)=>{
 const lineup=Array.from({length:i?11:10},(_,j)=>({id:participant.id+'-'+j,
  position:'DF',scores:[2,4],outcomes:j===0?[[2,.5],[4,.5]]:[[4,1]],mult:3}));
 const plan={lineup,captain:lineup[0],total:(lineup.length-1)*4+9};
 return {participant,result:{[i?'xi':'draft']:plan}};
})};

const pool=group.teams.flatMap(t=>(t.result.xi||t.result.draft).lineup);
for(const t of group.teams)t.result.players=pool;

test('un pico aislado cuenta una vez antes de multiplicar y no se traslada a otros puestos',()=>{
 const p={id:'a',position:'DF',scores:[3,3,3,21],mult:3,outcomes:[[-2,.1],[0,.2],[3,.4],[23,.3]]};
 const peer={id:'b',position:'DF',scores:[2,3,4,5,12]};
 const other={id:'c',position:'DL',scores:[50,50,50]};
 const adjust=calibrator([p,peer,other]);
 const scores=adjust(p),weights=new Map(scores);
 assert.deepEqual(scores.map(([x])=>x),[-2,0,3,12,21]);
 assert.equal(weights.get(-2),.1);assert.equal(weights.get(0),.2);
 assert.ok(Math.abs(weights.get(21)-.7*(1+12/5)/16/5)<1e-9);
 assert.ok(Math.abs(scores.reduce((s,[,w])=>s+w,0)-1)<1e-9);
 const shifted=adjust({...p,outcomes:[[-2,.1],[0,.2],[3,.1],[23,.6]]});
 assert.ok(Math.abs(new Map(shifted).get(21)-weights.get(21))<1e-9);
 const repeated={...p,scores:[3,21,21,21]};
 assert.ok(new Map(calibrator([repeated,peer])(repeated)).get(21)>weights.get(21));
 const plan={lineup:[p],captain:p,total:23.7};
 const result=distributions(plan,new Set(),adjust);
 assert.deepEqual(result.players[0].map(x=>x.value),[-6,0,9,36,63]);
 assert.equal(result.points,+scores.reduce((s,[x,w])=>s+3*x*w,0).toFixed(2));
 assert.throws(()=>calibrator([p,p]),/duplicada/);
 assert.deepEqual(adjust({...p,outcomes:[[0,1]]}),[[0,1]]);
});

test('J17 se guardó antes del inicio, con 19 IDs y sin exponer el once ni datos privados',()=>{
 const d=validate(initial).rounds[0];
 assert.equal(d.day,17);assert.equal(d.method,'xi-calibrated');
 const old=require('../data/matchdays.json').rounds[0];
 assert.deepEqual(d.control,{saved:old.saved,teams:old.teams});
 const previous=require('../data/matchdays-xi.json').rounds[0];
 assert.deepEqual(d.previous,{saved:previous.saved,teams:previous.teams});
 assert.equal(d.teams[0].points,68.37);
 assert.deepEqual(d.teams.filter(t=>t.slots<11).map(t=>t.id),[4,18]);
 assert.deepEqual(d.teams.map(t=>t.id),people.map(p=>p.id));
 for(const t of d.teams)assert.deepEqual(Object.keys(t),['id','points','slots','win','podium']);
 for(const patch of [r=>r.previous.teams[0].points++,r=>r.control.saved=r.kickoff,r=>r.method='form',r=>r.teams[0].slots=0,r=>r.saved=r.kickoff,r=>r.teams.pop(),r=>r.teams[1].id=1,r=>r.teams[0].win++]){
  const a=structuredClone(initial);patch(a.rounds[0]);assert.throws(()=>validate(a));
 }
});

test('una sola jornada, con el mismo criterio para los 19 y sin contaminación de adelantadas ni puntos acumulados',()=>{
 const a=projection(rows,round,now,group);
 const extra=rows.slice(0,19).map(r=>({...r,matchday:23,points:500,has_postponed_matches:true}));
 assert.deepEqual(projection([...extra,...rows].reverse(),round,now,group),a);
 assert.ok(a.teams.every(t=>t.points>25&&t.points<80));
 assert.equal(a.teams[0].points,45);
 assert.equal(a.teams.at(-1).points,49);
 assert.equal(a.teams[0].slots,10);
 const changes=rows.map((r,i)=>({...r,points:i%2?0:900,negative_balance_no_score:!!(i%2)}));
 assert.deepEqual(projection(changes,round,now,group),a);
 assert.deepEqual(projection([],round,now,group),a);
 assert.equal(a.teams.reduce((s,t)=>s+t.win,0),100000);
 assert.equal(a.teams.reduce((s,t)=>s+t.podium,0),300000);
 assert.throws(()=>projection(rows,round,now),/Faltan los onces/);
 assert.throws(()=>projection(rows,round,start,group));
 assert.throws(()=>projection(rows,round,now-8*3600000,group));
 assert.throws(()=>projection([...rows,{matchday:18}],round,now,group));
 assert.throws(()=>projection(rows,round,now,{...group,teams:group.teams.slice(1)}));
});

test('cada resultado del capitán se redondea una vez, incluyendo negativos y ausencias',()=>{
 const p={id:'a',mult:1.5,outcomes:[[-1,.25],[0,.25],[3,.5]]};
 const plan={lineup:[p],captain:p,total:2.25};
 const seen=new Set();
 const {players:[outcomes]}=distributions(plan,seen);
 assert.deepEqual(outcomes.map(o=>o.value),[-1,0,5]);
 assert.throws(()=>distributions(plan,seen),/repetido/);
 assert.throws(()=>distributions({...plan,total:3},new Set()),/no coincide/);
 assert.throws(()=>distributions({...plan,lineup:[{...p,outcomes:[[3,.3]]}]},new Set()),/incompleta/);
 assert.throws(()=>distributions({...plan,captain:{id:'missing'}},new Set()),/Once inválido/);
});

test('el archivo solo añade jornadas, verifica la relectura y nunca vuelve a calcular un corte',async()=>{
 let stored,puts=0;
 const api=async(method,path,body)=>{
  if(method==='GET'){
   assert.equal(path,'contents/matchdays-calibrated.json?ref=probabilities-feed');
   if(!stored)throw Object.assign(Error('missing'),{status:404});
   return {content:stored,sha:'abcd'};
  }
  assert.equal(method,'PUT');assert.equal(path,'contents/matchdays-calibrated.json');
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
 assert.equal(a.host.querySelectorAll('.pr-slots').length,2);
 assert.match(one('.pr-note').textContent,/100 % del once/);
 assert.match(one('.pb-chosen').textContent,/68,37/);
 assert.equal(one('.pr-comparison'),null);
 assert.match(one('.pb-chosen').textContent,/Ernesto/);
 const preview=one('tbody').textContent;
 assert.equal(one('.pr-score'),null);
 const actual=people.map((p,i)=>({matchday:17,participantName:p.name,points:40+i,goals:0,cleanSheets:0,hasPostponedMatches:false}));
 a.live.push(...actual.slice(1));await a.open();assert.match(a.host.textContent,/Faltan resultados/);
 a.live.push(actual[0]);actual[0].matchdayPhase='verifying';await a.open();
 assert.match(a.host.textContent,/Líder provisional/);assert.equal(one('.pr-comparison'),null);assert.equal(one('.pr-score'),null);
 actual[0].matchdayPhase=null;actual[0].hasPostponedMatches=true;await a.open();
 assert.equal(one('.pr-score'),null);
 actual[0].hasPostponedMatches=false;await a.open();
 assert.match(one('.pr-score').textContent,/puestos exactos/);
 assert.match(one('tbody tr').textContent,/Mario Fernandez/);
 assert.equal(one('.pr-up').textContent,'↑17');
 assert.match(one('.pr-comparison').textContent,/Once sin ajuste/);
 assert.match(one('.pr-comparison').textContent,/Anterior 60\/40/);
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
 archive.rounds.push({...archive.rounds[0],day:18,previous:undefined,control:undefined,saved:new Date(now).toISOString(),kickoff:new Date(start).toISOString()});
 const a=setup(archive);t.after(a.close);
 const order=initial.rounds[0].teams.slice().sort((a,b)=>b.points-a.points);
 a.live.push(...order.map((r,i)=>({matchday:17,participantName:people[r.id-1].name,points:75-i,goals:1,cleanSheets:0})));
 await a.open();assert.equal(a.host.querySelector('h2').textContent,'Jornada 18');
 const select=a.host.querySelector('#prDay');select.value='17';select.onchange();
 assert.match(a.host.textContent,/Once ajustado · 0,00 puestos/);
 assert.match(a.host.textContent,/19\/19 puestos exactos/);assert.match(a.host.textContent,/3\/3 en el podio/);
 await a.open();assert.equal(a.host.querySelector('h2').textContent,'Jornada 17');
 archive.rounds[1].day=17;
 const bad=setup(archive);t.after(bad.close);await bad.open();
 assert.equal(bad.host.querySelector('table'),null);assert.match(bad.host.textContent,/No se pudo verificar/);
});
