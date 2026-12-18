'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {analyze}=require('../director/core.mjs');
const {clauseWatch}=require('../director/clause-watch.mjs');
const {mountWatch}=require('../director/clause-view.mjs');
const day=86400000,now=Date.parse('2026-12-17T20:00Z');
const market={season:'2026-27',managers:[{id:'me',participantId:1},{id:'them',participantId:2},
  {id:'gone',participantId:20},{id:'inactive',participantId:4,active:false}]};

function player(id,position,base,ownerId='me',clause=10e6,value=7e6){
  const history=Array.from({length:12},(_,i)=>({role:i?'s':'b',at:now-(15-i)*day,day:i+1,
    home:!!(i%2),base:i?base:1}));
  return {id,name:id,team:'club-'+id,ownerId,own:ownerId==='me',owner:ownerId,position,
    value,clause,history,base,scores:[base,base],chance:.94,probability:94,supported:true,
    premiums:{3:base*2,2:base,1.5:base/2}};
}
function fixture(){
  const players=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'].map((pos,i)=>
    player('p'+i,pos,i===9?9:3));
  for(const pos of ['PT','DF','MC','DL'])players.push(player('sub'+pos,pos,2.9));
  players.push(player('similar','DL',9,'them',13e6),
    player('better','DL',10,'them',19e6),player('auction','DL',10,null,null,3e6),
    player('wrong role','MC',14,'them',2e6),player('cheap','DL',4,'them',1e6));
  return {participantId:1,capturedAt:now,scoredAt:now,players,shapes:new Map([['4-4-2',[1,4,4,2]]]),
    round:{start:now+1.5*day,cutoff:now+day/2,day:17}};
}
const find=(r,id)=>r.players.find(p=>p.id===id);
const run=r=>clauseWatch(analyze(r),{market},now);

test('solo piezas clave, coste mínimo real por posición, libres aparte y sin mutar datos',()=>{
  const r=fixture(),before=structuredClone(r);
  const {items,horizon,status}=run(r);
  assert.equal(status,'open');
  assert.equal(horizon,5);
  assert.deepEqual(items.map(i=>i.player.id),['p9']);
  const [x]=items;
  assert.ok(x.loss>5&&x.captain===5&&x.appearances===5);
  assert.equal(x.risk,'high');
  assert.equal(x.gap,3e6);
  assert.deepEqual(x.peers.map(q=>q.player.id),['similar','better']);
  assert.equal(x.auction.player.id,'auction');
  assert.equal(x.auction.cost,3e6);
  assert.deepEqual(r,before);
  for(const [price,risk] of [[12999999,'medium'],[11e6,'medium'],[10999999,'low'],[10e6,'low'],[5e6,'low']]){
    find(r,'similar').clause=price;
    assert.equal(run(r).items[0].risk,risk);
  }
  find(r,'p9').clause=1e6;
  find(r,'similar').clause=1900000;
  assert.equal(run(r).items[0].risk,'low');
  find(r,'similar').clause=2999999;
  assert.equal(run(r).items[0].risk,'medium');
});

test('descarta dudas, inactivos, notas insuficientes y cláusulas inválidas sin confundirlos con riesgo bajo',()=>{
  for(const changes of [{status:'doubt'},{status:'suspended'},{status:'injured'},{unlistedBy:3},
    {probability:69},{history:[]},{scores:[8]},{ownerId:'gone'},{ownerId:'inactive'},{ownerId:'missing'},
    {clause:0},{clause:null},{clause:3.1}]){
    const r=fixture();
    Object.assign(find(r,'similar'),changes);
    r.players=r.players.filter(p=>p.id!=='better');
    const [x]=run(r).items;
    assert.equal(x.risk,'unknown',JSON.stringify(changes));
    assert.equal(x.reference,null);
    assert.equal(x.gap,null);
  }
  const r=fixture();
  find(r,'p9').status='suspended';
  assert.ok(!run(r).items.some(x=>x.player.id==='p9'));
});

test('la misma puntuación individual no compensa perder al capitán x3 y una rotación queda fuera de la referencia',()=>{
  const r=fixture();
  Object.assign(find(r,'p9'),{value:3e6});
  const [x]=run(r).items;
  assert.equal(x.risk,'uncovered');
  assert.ok(x.peers.length&&x.peers.every(q=>q.delta < -1));
  assert.equal(x.reference,null);
  assert.ok(x.auction);
  find(r,'p9').value=7e6;
  find(r,'similar').history.slice(0,7).forEach(g=>{g.role='b';});
  const [y]=run(r).items;
  assert.equal(y.alternative.player.id,'similar');
  assert.equal(y.reference.player.id,'better');
});

test('prueba cambios de esquema antes de identificar titulares sin relevo y limita la lista a cinco',()=>{
  const r=fixture();
  r.players=r.players.filter(p=>p.id!=='subDL');
  assert.equal(run(r).items.find(i=>i.player.id==='p9').loss,null);
  r.shapes.set('4-5-1',[1,4,5,1]);
  assert.ok(run(r).items.find(i=>i.player.id==='p9').loss>5);
  assert.ok(!run(r).items.some(i=>i.player.id==='p10'));
  r.players=r.players.filter(p=>!p.id.startsWith('sub'));
  assert.equal(run(r).items.length,5);
  r.players=r.players.filter(p=>p.id!=='p0');
  assert.equal(run(r).status,'incomplete');
});

test('al final de temporada respeta la última jornada y al terminar la ventana no alerta',()=>{
  const r=fixture();
  r.round.day=38;
  assert.equal(run(r).horizon,1);
  assert.equal(run(r).items[0].risk,'high');
  r.round.cutoff=now;
  assert.equal(run(r).status,'closed');
  r.round.start=now;
  assert.equal(run(r).status,'stale');
  for(const patch of [{capturedAt:now-day},{scoredAt:now-day*7},{capturedAt:now+300001},{scoredAt:undefined}]){
    assert.deepEqual(run({...fixture(),...patch}),{status:'stale'});
  }
  assert.deepEqual(run({...fixture(),participantId:2}),{status:'hidden'});
});

test('la vista escapa textos externos, conserva el detalle al refrescar y retira las alertas al cierre y al caducar',()=>{
  const r=fixture();
  find(r,'p9').name='<img src=x>';
  find(r,'similar').owner='<script>';
  const dom=new JSDOM('<details></details>'),host=dom.window.document.querySelector('details');
  const escape=s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;');
  const update=mountWatch(host,analyze(r),{market,escape,time:()=>'',portrait:()=>'DF',signal:new AbortController().signal});
  update(now);
  assert.match(host.textContent,/Vigila a <img src=x>/);
  assert.match(host.textContent,/Riesgo alto/);
  assert.match(host.textContent,/13.000.000/);
  assert.equal(host.querySelector('script,img'),null);
  const player=host.querySelector('.cw-player');
  player.open=true;
  update(now+1000);
  assert.ok(host.querySelector('.cw-player').open);
  update(r.round.cutoff);
  assert.match(host.textContent,/Cláusulas cerradas/);
  assert.equal(host.querySelector('.cw-badge').textContent,'Cerrado');
  assert.doesNotMatch(host.textContent,/Vigila a|Cláusula orientativa/);
  update(now+day+1);
  assert.doesNotMatch(host.textContent,/similar|Vigila a/);
  dom.window.close();
});
