'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {recordFor,reviewRecord,mountRecord}=require('../director/market-record.mjs');

function fixture(){
  const kickoff='2026-12-19T13:00Z',start=Date.parse(kickoff);
  const saved=start-3600000,now=start+7*86400000;
  const r={round:{day:17,start},participantId:1};
  const players=Array.from({length:12},(_,i)=>({id:String(10+i),team:'sevilla',mult:i?3:1.5,
    name:'Nombre oculto',cost:47500000,owner:'Rival'}));
  const xi={lineup:players.slice(0,11),captain:players[0],total:54.551};
  const initial={xi:{lineup:players.slice(1),captain:players[1],total:57},weeks:[]};
  const plan={xi,weeks:[],budget:80000000};
  const calendar=[{day:17,kickoff,games:[['sevilla','racing-santander',kickoff]]}];
  const scoring={season:'2026-27',at:new Date(now).toISOString(),cards:Object.fromEntries(players.map((p,i)=>
    [p.id,'17:'+(!i?'5s':i===1?'-1b':i===2?'x':'2s')+':1490']))};
  const rows=[{participant_name:'A',matchday:17,has_postponed_matches:false}];
  const market={managers:[{participantId:1,name:'A'}]};
  const record=recordFor(r,plan,initial,saved);
  const options={r:{...r,round:{day:18}},packet:{calendar,scoring},market,rows};
  return {r,plan,initial,saved,now,options,record};
}
test('la descarga solo conserva selecciones, jornadas y pronóstico con el multiplicador de cada capitán',()=>{
  const {r,plan,initial,saved,now,options,record}=fixture();
  const json=JSON.stringify(record);
  assert.doesNotMatch(json,/budget|cost|47500000|80000000|Nombre oculto|Rival/);
  plan.xi.captain.mult=2;
  assert.deepEqual(reviewRecord(JSON.parse(json),options,now),[
    {day:17,expected:54.55,total:23,baseline:15,delta:8}
  ]);
  const noRef=recordFor(r,plan,null,saved);
  assert.equal(reviewRecord(noRef,options,now)[0].delta,null);
  assert.throws(()=>recordFor(r,plan,initial,r.round.start),/closed/);
});
test('ninguna cifra inventada para aplazados, resultados discrepantes, faltantes o proyecciones futuras',()=>{
  for(const change of [
    o=>o.rows[0].has_postponed_matches=true,
    o=>o.rows[0].matchday_phase='verifying',
    o=>o.rows.length=0,
    o=>o.r.round.day=17,
    o=>o.packet.scoring.cards['10']='17:u:1490',
    o=>o.packet.scoring.cards['10']='17:5s:5',
    o=>o.packet.model={playersByMisterId:new Map([['10',{matchdays:[{matchday:17,points:4}]}]])}
  ]){
    const {options,record,now}=fixture();
    change(options);
    const [day]=reviewRecord(record,options,now);
    assert.equal(day.total,null);
    assert.equal(day.delta,null);
  }
});
test('rechaza perfiles mezclados, duplicados, multiplicadores arbitrarios y archivos con datos imprevistos',()=>{
  for(const change of [
    f=>f.participantId=2, f=>f.days[0].plan.mult=4,
    f=>f.days[0].plan.players[1]=f.days[0].plan.players[0],
    f=>f.days[0].original.captain='888',f=>f.days[0].plan.players[0][0]='<img>',
    f=>f.days.push(f.days[0]),f=>f.budget=1
  ]){
    const {record,options,now}=fixture();
    change(record);
    assert.throws(()=>reviewRecord(record,options,now));
  }
});
test('leer un archivo es local, con límite de tamaño y sin reabrir una sesión cerrada',async t=>{
  const {record,options,now}=fixture();
  const {window:w}=new JSDOM('<div></div>',{url:'https://local.test/'});
  t.after(()=>w.close());
  const host=w.document.querySelector('div'),controller=new w.AbortController();
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'fetch',()=>assert.fail('network'));
  options.r.players=[{id:'10',name:'<img>'}];
  const save=mountRecord(host,{...options,signal:controller.signal,escape:s=>s.replaceAll('<','&lt;')});
  const input=host.querySelector('input'),output=host.querySelector('[role="status"]');
  async function open(file){
    Object.defineProperty(input,'files',{value:[file],configurable:true});
    input.dispatchEvent(new w.Event('change'));
    await Promise.resolve();
  }
  await open({size:80000,text:()=>assert.fail('too large')});
  assert.match(output.textContent,/validar/);
  await open({size:500,text:async()=>JSON.stringify(record)});
  assert.match(output.textContent,/\+8 pts/);
  assert.match(output.textContent,/Original · 15 pts/);
  assert.match(output.textContent,/<img> \(C ×1,5\)/);
  assert.equal(output.querySelectorAll('img').length,0);
  assert.equal(w.localStorage.length+w.sessionStorage.length,0);
  controller.abort();
  assert.equal(save(),false);
  await open({size:500,text:async()=>'invalid'});
  assert.match(output.textContent,/\+8 pts/);
});
