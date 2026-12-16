'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {review,brief,resolve}=require('../scripts/director-review.cjs');
const {validateResearch}=require('../scripts/director-research.cjs');
const {project}=require('../director/projection.mjs');
const {bestXI,reprice}=require('../director/core.mjs');
const {decision,signature,dailyReview}=require('../director/daily.mjs');
const {plan,movement,summarize,contrast}=require('../scripts/director-focus.cjs');
const team='rayo-vallecano',season='2026-27',now=Date.parse('2026-12-16T16:00Z');
const published_at='2026-12-16T11:32:02.716Z',kickoff='2026-12-19T13:00:00Z';
test('finish puede contrastar durante la carga del CLI sin volver a importar su propio módulo',t=>{
  const {snapshot,result}=sample();
  const fs=require('node:fs'),path=require('node:path');
  const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'director-compare-'));
  const summary=path.join(folder,'teams.json');
  fs.writeFileSync(summary,JSON.stringify({token:'test-focus'}));
  t.after(()=>{fs.unlinkSync(summary);fs.rmdirSync(folder);});
  let calls=0;
  function activeLeague(input){
    assert.equal(input.data.at,snapshot.data.at);
    calls++;
    return {teams:[{result,participant:{id:1}}]};
  }
  const resultSet=contrast(snapshot,summary,[],[{id:1,exclude:[],captain:null}],activeLeague);
  assert.equal(resultSet.token,'test-focus');
  assert.equal(calls,2);
  assert.deepEqual(resultSet.plans[0].base,resultSet.plans[0].refreshed);
  assert.equal(resultSet.plans[0].base.xi.length,11);
});
function sample(){
  const fixture={home:true,opponent:'malaga',odds:new Map([['f-lejeune',35]])};
  const round={day:17,start:Date.parse(kickoff),clubs:new Map([[team,fixture]])};
  const shapes=new Map([['4-4-2',[1,4,4,2]],['5-3-2',[1,5,3,2]]]);
  const cards={},at=new Date(now).toISOString();
  const raw=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL','DF'].map((position,i)=>{
    const id=String(i+1),watch=i===11;
    const score=watch?8:4;
    cards[id]=[17,48,3,1490].map((code,j)=>(j+1)+':'+score+'s:'+code).join(',')+',5:x:15,6:x:8';
    return {id,name:watch?'F. Lejeune':'P'+id,team,fixture,person:{id:watch?'f-lejeune':'p'+id},
      value:6000000,position,status:watch?'doubt':'available',probability:watch?35:90,chance:watch ? .35 : .9};
  });
  const scoring={season,at,cards},market={season};
  const own=project(raw,{now,market,scoring,round}).players.map(p=>reprice(p,p.value));
  const result={players:own,own,round,scoredAt:now,shapes,xi:bestXI(own,shapes)};
  const forecasts=[{team,season,matchday:17,home:team,away:'malaga',published_at,status:'published',
    players:[],candidates:[{id:'f-lejeune',probability:35,source_summary:[{prediction:'starter'},{prediction:'alternative'},{prediction:'alternative'}]}]}];
  const snapshot={data:{forecasts,at:now,market},packet:{scoring}};
  const run=()=>review({day:17,kickoff,market_at:at,teams:[{participant:{id:1},result,recent:[]}]},snapshot);
  return {run,result,snapshot};
}
const check={key:'1/rayo-vallecano/12',forecast:35,queries:['Lejeune Rayo molestias Villarreal','Lejeune Rayo vuelve al grupo Málaga'],
  finding:'regreso',url:'https://example.org/rayo/lejeune',at:'2026-12-16T15:40:00+01:00',
  contrast:'Volvió al grupo después del pronóstico del 35 %.',decision:'Revisar el relevo si se confirma que sale de inicio.'};
const change={id:1,sources:[check.url],reason:'Mantengo el once y el capitán.',risk:'F. Lejeune vuelve al grupo, sin titularidad confirmada.',exclude:[],captain:null};
test('relevo explícito con otro defensa mejor puntuado en el banco, simulación y lectura del mismo once',()=>{
  const {run,result:r}=sample();
  const extra={...r.own[1],name:'Alternativa',id:'13',eligible:false,base:r.own[1].base-.01};
  r.own.push(extra);
  const out=r.xi.lineup.find(p=>p.position==='DF'&&p.id!==r.xi.captain.id);
  const e={...change,exclude:[out.id],include:['12'],signature:signature(r)};
  const expected=decision(r,e);
  assert.ok(decision(r,{...e,include:undefined}).xi.lineup.some(p=>p.id==='13'));
  assert.ok(expected.xi.lineup.some(p=>p.id==='12'));
  assert.ok(!expected.xi.lineup.some(p=>p.id==='13'||p.id===out.id));
  assert.ok(summarize(r,run().shared.pool,e).xi.includes('F. Lejeune'));
  const batch={day:17,kickoff,market_at:new Date(now).toISOString(),created_at:new Date(now).toISOString(),
    reports:Array.from({length:19},(_,i)=>({...e,id:i+1}))};
  r.participantId=1;r.capturedAt=now;
  assert.deepEqual(dailyReview(r,batch,now).applied.xi,expected.xi);
  for(const bad of [{exclude:[]},{include:['13','13']},{include:[out.id]},{include:['999']},
    {sources:[]},{captain:'12'},{exclude:[r.own[0].id]}])assert.throws(()=>decision(r,{...e,...bad}));
  for(const status of ['injured','suspended']){
    r.own[11].status=status;
    assert.throws(()=>decision(r,e),/invalid_inclusion/);
    assert.equal(dailyReview(r,batch,now).applied,null);
  }
  assert.throws(()=>decision({...r,xi:null},e));
});
test('relectura solo de clubes afectados, calendario abierto, sin duplicados y sin inventar ceros',t=>{
  t.mock.method(Date,'now',()=>now);
  const summary={day:17,kickoff,clubs:{[team]:[]}};
  const sql=plan(summary,[team,team]);
  assert.equal(sql.split(team).length,2);
  assert.match(sql,/not d.paused/);assert.doesNotMatch(sql,/insert|update|delete|save_draft/i);
  assert.throws(()=>plan(summary,['other']));
  assert.throws(()=>plan({...summary,kickoff:published_at},[team]));
  assert.deepEqual([null,0,35,65].map(n=>movement(35,n)),['sin comparación','baja','igual','sube']);
  assert.equal(movement(null,90),'sin comparación');
});
test('J17 · Lejeune en el banco, 35 % y un voto. Su regreso permite evaluar un once alternativo sin tocar el publicado',()=>{
  const {run,result}=sample(),before=structuredClone(result),b=run();
  const summary=brief(b);
  assert.equal(summary.individual.length,1);
  const [p]=summary.individual;
  assert.equal(p.key,check.key);assert.equal(p.forecastAt,published_at);
  assert.equal(p.inXI,false);assert.equal(p.probability,35);assert.deepEqual(p.votes,[1,3]);
  assert.ok(p.ifStarts.in.includes('F. Lejeune'));assert.ok(p.ifStarts.captain);
  assert.ok(Number.isFinite(p.ifStarts.mean));assert.deepEqual(result,before);
  assert.ok(!JSON.stringify(summary.individual).includes('6000000'));
  validateResearch(b,{token:b.token,checks:[check]},[change],now);
});
test('se incluyen lesionados sin puntos, salidas por lesión y habituales con porcentaje bajo o ausente, respetando sanciones y muestras',()=>{
  const {run,result,snapshot}=sample(),bench=result.own.at(-1);
  Object.assign(result.own[1],{starts:3,games:4,probability:69});
  assert.ok(run().individual.find(c=>c.name==='P2').ifOut.out.includes('P2'));
  const g=result.own[7].history[3];
  g.at=now-4*86400000;
  result.own[7].history=result.own[7].history.slice(0,4);
  snapshot.feed={games:[{day:g.day,at:g.at,home:team,away:g.opponent,sides:{
    [team]:{players:{8:[78,'MC',0,'injury']},stats:[]},[g.opponent]:{players:{},stats:[]}}}],groups:{}};
  Object.assign(bench,{status:'injured',supported:false,chance:0,history:[],scores:[],probability:null});
  Object.assign(result.own[2],{starts:3,games:3,probability:null});
  Object.assign(result.own[3],{starts:2,games:2,probability:10});
  Object.assign(result.own[4],{starts:4,games:4,probability:70});
  Object.assign(result.own[5],{starts:4,games:4,status:'suspended',probability:0});
  Object.assign(result.own[6],{history:Array.from({length:8},(_,j)=>({role:j<5?'s':'x'})),probability:30});
  const cases=brief(run()).individual;
  assert.deepEqual(cases.map(c=>c.name).sort(),['F. Lejeune','P2','P3','P7','P8']);
  assert.deepEqual(cases.find(c=>c.name==='P8').reasons,['injury_exit']);
  assert.deepEqual(cases.find(c=>!c.inXI).reasons,['injured']);
  assert.equal(cases.find(c=>c.name==='P2').ifOut,null);
  result.draft=result.xi;result.xi=null;
  assert.ok(run().individual.every(c=>c.ifStarts===null&&c.ifOut===null));
});
test('finish exige la bitácora por jugador aunque se hayan revisado los 19 perfiles',t=>{
  t.mock.method(Date,'now',()=>now);
  const b=sample().run(),research={token:b.token,checks:[check]};
  b.teams=Array.from({length:19},(_,i)=>({...b.teams[0],participant:{id:i+1}}));
  const input={token:b.token,reviewed:b.teams.map(t=>t.participant.id),changes:[change]};
  assert.throws(()=>resolve(b,input),/require_individual_research/);
  assert.throws(()=>resolve(b,input,{...research,checks:[]}),/require_individual_research/);
  assert.throws(()=>resolve(b,input,{...research,token:'old'}),/require_individual_research/);
  assert.equal(resolve(b,input,research)[0].risk,change.risk);
  assert.throws(()=>resolve(b,{...input,changes:[]},research),/individual_report/);
  assert.throws(()=>resolve(b,{...input,changes:[{...change,sources:['https://example.org/other']}]},research),/individual_report/);
  for(const bad of [{key:'2/rayo-vallecano/12'},{forecast:null},{queries:['Rayo dudas','Rayo regresos']},
    {queries:[check.queries[0],'Lejeune Málaga entrenamiento']},{queries:check.queries.slice(0,1)},
    {decision:''},{contrast:''},{at:'2025-12-16'},{at:'2026-12-17'},{url:'http://example.org'},{url:null}])
    assert.throws(()=>validateResearch(b,{...research,checks:[{...check,...bad}]},[change],now));
  const duplicate={...b,individual:[...b.individual,{...b.individual[0],key:'1/rayo-vallecano/13'}]};
  assert.throws(()=>validateResearch(duplicate,{...research,checks:[check,check]},[change],now),/duplicate/);
  const none={...check,finding:'sin_novedad',url:null,at:null,contrast:'Sin noticias verificables para contrastar.',decision:'Mantener el once ante la incertidumbre.'};
  assert.ok(resolve(b,{...input,changes:[]},{...research,checks:[none]}).every(x=>!x.sources.length));
});
