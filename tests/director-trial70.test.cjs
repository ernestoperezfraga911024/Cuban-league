'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {previousXI,summary}=require('../scripts/director-trial70.cjs');
const {compare,trialBoard}=require('../director/trial70.mjs');
const {mount}=require('../director/challenge.mjs');
const {freeze}=require('../scripts/director-challenge.cjs');
const roles=['PT','DF','DF','DF','MC','MC','MC','MC','MC','DL','DL','DL'];
const kickoff='2026-12-19T13:00:00Z';
const ids=roles.map((_,i)=>String(i+1));
function team(){
  const own=roles.map((position,i)=>({id:ids[i],position,ownerId:'4776132',value:9e6,team:'villarreal',
    supported:true,chance:i===9?.62:i===10?.69:.70,base:i===11?4:5,previousBase:i===9?1:i===10?2:5,
    scores:[5,4],premiums:{2:4},scenarios:{outcomes:[[-1,.5],[3,.5]]}}));
  const xi={lineup:own.slice(0,11),captain:own[9]};
  return {own,players:own,xi,shapes:new Map([['3-5-2',[1,3,5,2]]])};
}
test('solo J17–J21, el control usa la base antigua y reserva el capitán del 70 % aun si baja de rango',()=>{
  const a=team(),copy=structuredClone(a);
  for(const day of [16,22,38,undefined])assert.equal(previousXI(a,day),null);
  for(const day of [17,18,19,20,21]){
    const plan=previousXI(a,day);
    assert.equal(plan[0],'10');assert.ok(plan.slice(1).includes('10'));
    assert.ok(plan.includes('12'));assert.ok(!plan.includes('11'));
  }
  assert.deepEqual(a,copy);
  a.own[10].previousBase=6;
  assert.ok(previousXI(a,17).includes('11'));
  a.own[10].previousBase=2;a.own[11].chance=.38;a.own[11].scenarios.outcomes=[[-6,1]];
  assert.ok(previousXI(a,17).includes('12'));
  a.own[11].chance=0;
  assert.ok(!previousXI(a,17).includes('12'));
  a.xi.captain=null;
  assert.equal(previousXI(a,17)[0],null);
  delete a.own[1].previousBase;
  assert.equal(previousXI(a,17),null);
  a.own[1].previousBase=5;delete a.own[1].scenarios;
  assert.equal(previousXI(a,17),null);
});
test('el lote adjunta la variante solo en la ventana y sin tocar los tres estilos',()=>{
  const a=team(),market={managers:[{participantId:1,id:'4776132',name:'Ernesto'}]};
  const run=day=>freeze({...a,round:{day}},market,[])[0];
  const first=run(17),after=run(22);
  assert.deepEqual(first.plans,after.plans);
  assert.equal(first.trial70.length,12);
  assert.ok(!('trial70' in after));
  assert.equal(freeze({...a,round:{day:17}},market,[{matchday:17}]).length,0);
});
function sample(){
  const day=17,now=Date.parse('2026-12-22T13:00Z');
  const calendar=[{day,kickoff,games:[['osasuna','villarreal',kickoff]]}];
  const squad=Object.fromEntries(ids.map((id,i)=>[id,[roles[i],1.5,'villarreal']]));
  const cards=Object.fromEntries(ids.map(id=>[id,'17:2s:50']));
  cards['1']='17:-3s:50';cards['11']='17:x:50';cards['12']='17:5b:50';
  const record={participant_id:1,day,kickoff,frozen_at:'2026-12-19T12:35Z',squad,
    trial70:['1',...ids.slice(0,11)],balanced:['1',...ids.slice(0,10),'12']};
  return {now,calendar,rows:[{matchday:17,published:true}],scoring:{season:'2026-27',at:'2026-12-22T01:00Z',cards},
    records:[record],past:[],catalog:{players:ids.map(misterId=>({misterId,displayName:'<b>'+misterId}))},
    escape:s=>s.replaceAll('<','&lt;')};
}
test('suma solo pares completos, incluye empates, ausencias y negativos, separa el acumulado personal',()=>{
  const a=sample(),r=a.records[0];
  a.records.push({...r,participant_id:2,balanced:r.trial70,trial70:r.balanced},
    {...r,participant_id:3,balanced:r.trial70}); // tie on the previous XI, including the absence
  const {total,rounds}=compare(a);
  assert.deepEqual(total,{pairs:3,base:47,trial:47,wins:1,losses:1,ties:1,missed:2,avoided:0});
  assert.equal(rounds[0].own.b.total-rounds[0].own.a.total,5);
  assert.doesNotMatch(trialBoard(a),/<b>11|<b>12/);
  assert.match(trialBoard(a),/Anterior · &lt;b>11 .+Con el 70 % · &lt;b>12/);
  a.scoring.cards['12']='17:7b:50';
  assert.equal(compare(a).rounds[0].own.b.total-rounds[0].own.a.total,7);
});
test('el resumen de la previa conserva los mismos totales y solo devuelve cifras',()=>{
  const a=sample();
  const report=summary({...a,rows:[{matchday:17,participant_name:'Ernesto',lineup:[]}]},a,a.records,a.now);
  assert.equal(report.complete,false);
  assert.equal(report.total.base,14);assert.equal(report.total.trial,19);
  assert.equal(report.total.avoided,1);assert.equal(report.total.wins,1);
  assert.match(trialBoard(a),/70 % \/ anterior<b>19 \/ 14/);
  assert.equal(report.rounds[0].personal,5);
  assert.equal(report.total.trial-report.total.base,5);
  assert.doesNotMatch(JSON.stringify(report),/squad|players|captain|participant_id/);
});
test('sin predicciones reconstruidas, adelantos, capitanes distintos, notas dudosas o duplicados',()=>{
  const cases=[
    a=>a.now=Date.parse(kickoff)-1,a=>a.records[0].kickoff='2026-12-19T13:01Z',
    a=>a.records[0].frozen_at=kickoff,a=>a.records[0].frozen_at='2026-12-19T11:59Z',
    a=>a.records[0].trial70[0]='2',a=>a.records.push(a.records[0]),
    a=>a.rows[0].has_postponed_matches=true,a=>a.rows[0].published=false,
    a=>a.scoring.cards['12']='17:u:50',a=>delete a.scoring.cards['11'],
    a=>a.scoring.at=kickoff,a=>a.records[0].trial70[11]='1',
    a=>a.model={playersByMisterId:new Map([['12',{matchdays:[{matchday:17,points:9}]}]])}
  ];
  for(const mutate of cases){const a=sample();mutate(a);assert.equal(compare(a).total.pairs,0,String(mutate));}
});
test('Desafío usa el mismo panel en los 19 perfiles y no solicita la comparación privada',async t=>{
  const a=sample(),dom=new JSDOM('<div></div>'),w=dom.window,doc=global.document;
  global.document=w.document;
  const task=new w.AbortController(),host=w.document.querySelector('div');
  t.after(()=>{task.abort();global.document=doc;w.close();});
  let trials=0,privateCalls=0,publicCalls=0;
  const opts={...a,verify:()=>true,signal:task.signal,config:{url:'https://example.test'},
    readChallenge:async()=>{privateCalls++;return []},readTrial:async()=>{trials++;return a.records}};
  t.mock.method(global,'fetch',async()=>{publicCalls++;return {ok:true,json:async()=>[]}});
  const time=t.mock.method(Date,'now',()=>Date.parse(kickoff)-1);
  await mount(host,opts);
  assert.equal(privateCalls+publicCalls,0);
  const contents=host.textContent;
  assert.match(contents,/Director IA/);
  assert.match(contents,/Impacto de la IA/);
  assert.doesNotMatch(contents,/frente a la fórmula anterior|Solo tú|0 de 5/i);
  await mount(host,{...opts,participant:{id:2,name:'Test'}});
  assert.equal(host.textContent,contents);
  time.mock.mockImplementation(()=>a.now);
  for(let id=1;id<=19;id++){
    await mount(host,{...opts,participant:id===1?undefined:{id,name:'Test'}});
    assert.equal(host.querySelectorAll('.dc-medal').length,3);
    assert.match(host.textContent,/Impacto de la IA/);
    assert.doesNotMatch(host.textContent,/frente a la fórmula anterior|Solo tú|0 de 5/i);
  }
  assert.deepEqual([trials,privateCalls,publicCalls],[0,1,18]);
});

test('el control del 70 % conserva la pareja diaria sin otra revisión antes del partido',()=>{
  const a=sample();
  a.records[0].from_daily=true;
  a.records[0].frozen_at='2026-12-17T16:10Z';
  assert.equal(compare(a).total.pairs,1);
  a.records[0].frozen_at=kickoff;
  assert.equal(compare(a).total.pairs,0);
});
