'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {analyze}=require('../director/core.mjs');
const {clauseWatch}=require('../director/clause-watch.mjs');
const {mountWatch,renderWatch}=require('../director/clause-view.mjs');
const {mountClauses,clauseFilters}=require('../director/clause-section.mjs');
const {observedSteps,stepsFromPurchase}=require('../director/clause-steps.mjs');
const day=86400000,now=Date.parse('2026-12-17T20:00Z');
const market={season:'2026-27',managers:[{id:'me',participantId:1},{id:'them',participantId:2},
  {id:'gone',participantId:20},{id:'inactive',participantId:4,active:false}],
  history:{events:[{playerId:'p9',date:'2026-12-10',to:'me',amount:5e6}]}};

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
  players[9].value=5e6; // A 10 M clause at ×2, with four steps remaining.
  for(const pos of ['PT','DF','MC','DL'])players.push(player('sub'+pos,pos,2.9));
  players.push(player('similar','DL',9,'them',13e6),
    player('better','DL',10,'them',19e6),player('auction','DL',10,null,null,3e6),
    player('keeper','PT',14,'them',2e6),player('cheap','DL',4,'them',1e6));
  return {participantId:1,capturedAt:now,scoredAt:now,players,shapes:new Map([['4-4-2',[1,4,4,2]]]),
    round:{start:now+1.5*day,cutoff:now+day/2,day:17}};
}
const find=(r,id)=>r.players.find(p=>p.id===id);
const run=r=>clauseWatch(analyze(r),{market},now);

test('solo piezas clave, coste mínimo real, porteros y libres aparte y sin mutar datos',()=>{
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

function flexible(outgoing,incoming){
  const r=fixture();
  r.round.day=18;
  r.players=r.players.filter(p=>p.own&&!p.id.startsWith('sub')).map(p=>player(p.id,p.position,3));
  const slot=r.players.findIndex(p=>p.position===outgoing);
  r.players[slot]=player('titular',outgoing,8);
  r.players.push(player('fichaje',incoming,9,'them',8e6),player('libre',incoming,9,null,null,6e6));
  return r;
}

test('prueba los seis cambios de línea en ambos sentidos, con un once válido en cada jornada',()=>{
  for(const [outgoing,incoming,shape] of [['DF','MC','3-5-2'],['DF','DL','3-4-3'],['MC','DF','5-3-2'],
    ['MC','DL','4-3-3'],['DL','DF','5-4-1'],['DL','MC','4-5-1']]){
    const r=flexible(outgoing,incoming);
    const item=()=>run(r).items.find(x=>x.player.id==='titular');
    assert.equal(item().reference,null);
    assert.equal(item().auction,null);
    r.shapes.set(shape,[1,...shape.split('-').map(Number)]);
    const before=structuredClone(r),x=item();
    assert.equal(x.reference?.player.id,'fichaje',shape);
    assert.equal(x.risk,'low');
    assert.deepEqual(x.reference.change,{from:'4-4-2',to:shape,day:18});
    assert.equal(x.auction.player.id,'libre');
    assert.ok(x.reference.delta>=-1);
    assert.deepEqual(r,before);
    find(r,'titular').value=3e6;
    assert.equal(item().reference,null,'la capitanía x3 también cuenta');
  }
});

test('explica el relevo del banquillo cuando cambia la posición del fichaje pero no el esquema',()=>{
  const r=flexible('DF','MC');
  r.players.push(player('reserva','DF',2.95));
  for(const pos of ['PT','DF','MC','DL'])r.players.push(player('suplente'+pos,pos,2.9));
  const result=run(r),x=result.items.find(q=>q.player.id==='titular');
  assert.equal(x.reference.player.position,'MC');
  assert.deepEqual(x.reference.change,{day:18,from:'4-4-2',to:'4-4-2',cover:{name:'reserva',position:'DF'}});
  const html=renderWatch(result,r.round,{escape:String,portrait:()=>'',time:()=>''});
  assert.match(html,/4-4-2 · Entra reserva \(DF\) del banquillo/);
});

test('si faltan porteros el análisis parcial cambia de esquema conservando la vacante',()=>{
  const r=flexible('DF','DL');
  r.players=r.players.filter(p=>p.position!=='PT');
  r.shapes.set('3-4-3',[1,3,4,3]);
  const result=run(r);
  assert.deepEqual(result.partial,{size:10,gaps:['PT']});
  assert.equal(result.items.find(x=>x.player.id==='titular').reference.change.to,'3-4-3');
});

test('ambas pestañas muestran el cambio real y Oportunidades conserva los relevos fuera del primer trío',t=>{
  const dom=new JSDOM('<section></section>'),w=dom.window,host=w.document.querySelector('section');
  const controller=new w.AbortController();
  t.after(()=>{controller.abort();w.close();});
  t.mock.method(Date,'now',()=>now);
  const r=flexible('DF','DL');
  r.shapes.set('3-4-3',[1,3,4,3]);
  for(const [i,cost] of [5,6,7,11,12,13].entries())r.players.push(player('alt'+i,'DF',9,'them',cost*1e6));
  const ui={market,signal:controller.signal,escape:String,portrait:()=>'',time:()=>''};
  const reading=run(r);
  const target=reading.items.find(x=>x.player.id==='titular');
  assert.ok(target.peers.every(q=>q.player.id!=='fichaje'));
  const refresh=mountClauses(host,analyze(r),ui,clauseFilters());
  refresh(now);
  host.querySelector('[data-clause=offers]').click();
  const card=host.querySelector('[data-offer=fichaje]');
  assert.match(card.textContent,/Si pierdes a titular \(DF\).*J18 · 4-4-2 → 3-4-3/);
  assert.match(card.textContent,/DF · them/);
  const solo=flexible('DF','DL');
  solo.shapes.set('3-4-3',[1,3,4,3]);
  const view=JSDOM.fragment(renderWatch(run(solo),solo.round,ui));
  assert.match(view.querySelector('table').textContent,/DL · them\s*J18 · 4-4-2 → 3-4-3/);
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
  const partial=run(r);
  assert.equal(partial.horizon,1);
  assert.equal(partial.partial.size,10);
  assert.deepEqual(partial.partial.gaps,['PT']);
  assert.ok(partial.items.length>0&&partial.items.every(i=>i.loss===null));
  const html=renderWatch(partial,r.round,{escape:String,time:()=>'',portrait:()=>''});
  assert.match(html,/Comparación parcial de 10 puestos/);
  assert.doesNotMatch(html,/NaN|1 de 1 jornadas/);
  r.shapes.clear();
  assert.equal(run(r).status,'incomplete');
});

test('los 19 perfiles usan su plantilla y pueden comparar contra el participante 1 sin cruzar identidades',()=>{
  for(let id=1;id<=19;id++){
    const r=fixture();
    r.participantId=id;
    const managers=market.managers.map(m=>({...m,participantId:m.id==='me'?id:m.id==='them'?(id===1?2:1):m.participantId}));
    const read=(at=now)=>clauseWatch(analyze(r),{market:{...market,managers}},at);
    const x=read();
    assert.equal(x.status,'open');
    assert.equal(x.items[0].player.ownerId,'me');
    assert.equal(x.items[0].reference.player.ownerId,'them');
    const closed=read(r.round.cutoff);
    assert.equal(closed.status,'closed');
    assert.equal(closed.items[0].risk,x.items[0].risk);
    const view=JSDOM.fragment(renderWatch(closed,r.round,{escape:String,time:()=>'',portrait:()=>''}));
    assert.equal(view.querySelector('.cw-badge').textContent,'Riesgo alto');
    assert.match(view.querySelector('.cw-target').textContent,/15\.000\.000 €.*2\.000\.000 € o 80 créditos/);
    find(r,'p9').ownerId='them';
    assert.deepEqual(read(),{status:'hidden'});
  }
  for(const id of [20,0,null,'2'])assert.equal(run({...fixture(),participantId:id}).status,'hidden');
});

test('si faltan proyecciones futuras compara el mismo partido para ambos equipos',()=>{
  const r=fixture();
  for(const p of r.players.filter(q=>q.position==='PT'))p.history=[];
  const result=run(r);
  assert.equal(result.horizon,1);
  assert.equal(result.partial,null);
  assert.equal(result.items[0].points,9);
  assert.equal(result.items[0].reference.points,9);
  const html=renderWatch(result,r.round,{escape:String,time:()=>'',portrait:()=>''});
  assert.match(html,/Solo J17/);
  assert.match(html,/Faltan datos para proyectar/);
});

test('al final de temporada distingue el cierre del plazo de la caducidad de los datos',()=>{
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

test('cada explicación recomienda una acción según la cláusula, el relevo fiable y la capitanía',()=>{
  const r=fixture();
  const ui={escape:String,time:()=>'',portrait:()=>''};
  const advice=()=>{
    const root=JSDOM.fragment(renderWatch(run(r),r.round,ui));
    const box=root.querySelector('.cw-player .cw-info .cw-target');
    assert.equal(box.querySelector('b').textContent,'Recomendación');
    return box.textContent;
  };
  assert.match(advice(),/Prioriza subir la cláusula a 15\.000\.000 €.+similar/);
  find(r,'similar').clause=11932000;
  assert.match(advice(),/Valora subir la cláusula a 12\.500\.000 €.+similar.+1\.000\.000 € o 40 créditos/);
  find(r,'similar').clause=10500000;
  assert.match(advice(),/Mantén la cláusula.+solo cuesta 0,50 M más/);
  find(r,'similar').clause=9e6;
  assert.match(advice(),/Mantén la cláusula.+ya cubre el fichaje de similar/);
  find(r,'p9').value=3e6;
  assert.match(advice(),/Prioriza protegerlo.+similar.+perderías.+capitanía/);
  r.players=r.players.filter(p=>p.ownerId!=='them');
  assert.match(advice(),/Consérvalo y vigila el mercado/);
  assert.doesNotMatch(advice(),/€|subir la cláusula/);
});

test('cada riesgo queda a la vista con el plazo abierto o cerrado, incluso si la lista mezcla niveles',()=>{
  const r=fixture(),ui={escape:String,time:()=>'',portrait:()=>''};
  const sample=price=>{
    find(r,'similar').clause=price;
    return run(r).items[0];
  };
  const items=[sample(13e6),sample(12e6),sample(10e6)];
  find(r,'p9').value=3e6;
  items.push(sample(13e6));
  r.players=r.players.filter(p=>p.ownerId!=='them');
  items.push(run(r).items[0]);
  const render=status=>JSDOM.fragment(renderWatch({items,status,horizon:5},r.round,ui));
  const open=render('open'),closed=render('closed');
  assert.equal(open.querySelectorAll('.cw-window').length,1);
  assert.doesNotMatch(open.textContent,/Cláusulas cerradas/);
  assert.match(closed.querySelector('.cw-window').textContent,/Cláusulas cerradas.+próxima apertura/);
  assert.equal(closed.textContent.match(/Cláusulas cerradas/g).length,1);
  for(const view of [open,closed]){
    const badges=view.querySelectorAll('.cw-body > .cw-player > summary .cw-badge');
    assert.deepEqual([...badges].map(b=>b.textContent),
      ['Riesgo alto','Riesgo medio','Riesgo bajo','Difícil de cubrir','Sin referencia']);
    assert.deepEqual([...badges].map(b=>b.closest('details').dataset.level),items.map(i=>i.risk));
    assert.equal(view.querySelectorAll('.cw-gap').length,2);
    assert.equal(view.querySelectorAll('.cw-target').length,5);
  }
  const cards=view=>[...view.querySelectorAll('.cw-player')].map(card=>card.outerHTML);
  assert.deepEqual(cards(closed),cards(open));
});

test('al cierre conserva el detalle, el riesgo y el consejo hasta que los datos caduquen',()=>{
  const r=fixture();
  find(r,'p9').name='<img src=x>';
  find(r,'similar').owner='<script>';
  find(r,'similar').name='<img alt=similar>';
  const dom=new JSDOM('<details></details>'),host=dom.window.document.querySelector('details');
  const escape=s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;');
  const update=mountWatch(host,analyze(r),{market,escape,time:()=>'',portrait:()=>'DF',signal:new AbortController().signal});
  update(now);
  assert.match(host.textContent,/Vigila a <img src=x>/);
  assert.match(host.textContent,/Riesgo alto/);
  assert.match(host.textContent,/15\.000\.000/);
  assert.match(host.querySelector('.cw-target').textContent,/fichaje de <img alt=similar>/);
  assert.equal(host.querySelector('script,img'),null);
  const player=host.querySelector('.cw-player');
  player.open=true;
  update(now+1000);
  assert.ok(host.querySelector('.cw-player').open);
  update(r.round.cutoff);
  assert.match(host.textContent,/Cláusulas cerradas/);
  assert.equal(host.querySelector('.cw-player'),player);
  assert.ok(player.open);
  assert.equal(host.querySelector('.cw-badge').textContent,'Riesgo alto');
  assert.match(host.querySelector('.cw-target').textContent,/15\.000\.000 €/);
  assert.match(host.querySelector('.cw-gap').textContent,/3,00 M más/);
  assert.equal(host.querySelector('script,img'),null);
  update(now+day+1);
  assert.equal(host.querySelector('.cw-badge'),null);
  assert.equal(host.querySelector('.cw-target'),null);
  assert.doesNotMatch(host.textContent,/similar|Vigila a/);
  dom.window.close();
});

test('Paredes reproduce los cinco tramos desde la compra y descuenta lo ya subido',()=>{
  const p={id:'28773',ownerId:'me',value:5654000,clause:22286250};
  const history={events:[{playerId:p.id,date:'2026-12-10',to:'me',amount:14857500}]};
  const plan=observedSteps(p,{history});
  assert.equal(plan.max,59430000);
  assert.equal(plan.level,0);
  assert.deepEqual(plan.options.map(x=>[x.clause,x.cost,x.credits]),[
    [29715000,2971500,40],[37143750,5943000,80],[44572500,8914500,120],
    [52001250,11886000,160],[59430000,14857500,200]
  ]);
  for(const [i,x] of plan.options.entries()){
    const next=observedSteps({...p,clause:x.clause},{history});
    assert.equal(next.level,i+1);
    assert.equal(next.options.length,4-i);
    if(next.options.length)assert.equal(next.options.at(-1).cost,14857500-x.cost);
  }
});

test('Costa usa su última compra y nunca recomienda el precio inalcanzable del sustituto',()=>{
  const r=fixture(),p=find(r,'p9');
  Object.assign(p,{id:'59593',name:'L. Costa',value:2695000,clause:35842496});
  const events=[['2026-11-26','me',1991250],['2026-12-10','me',17921248],
    ['2026-11-28','them',2986875]].map(([date,to,amount])=>({playerId:p.id,date,to,amount}));
  const read=()=>clauseWatch(analyze(r),{market:{...market,history:{events}}},now);
  r.players=r.players.filter(x=>x.id!=='better');
  Object.assign(find(r,'similar'),{value:2695000,clause:182560500});
  const view=()=>JSDOM.fragment(renderWatch(read(),r.round,{escape:String,time:()=>'',portrait:()=>''}));
  const [item]=read().items;
  assert.equal(item.reference.cost,182560500);
  assert.equal(item.steps.level,1);
  assert.deepEqual(item.steps.options.at(-1),{clause:71684992,cost:14336998,credits:160});
  const html=view(),advice=html.querySelector('.cw-target').textContent;
  assert.match(advice,/Ni la cláusula máxima cubre/);
  assert.doesNotMatch(advice,/subir|182\.560\.500/);
  assert.match(html.textContent,/Máximo · 71\.684\.992 €/);
  assert.equal(html.querySelectorAll('.cw-steps tbody tr').length,4);
  find(r,'similar').clause=71684992;
  assert.match(view().querySelector('.cw-target').textContent,/subir la cláusula a 71\.684\.992 €/);
  find(r,'similar').clause++;
  assert.doesNotMatch(view().querySelector('.cw-target').textContent,/subir/);
  p.clause=71684992;
  const capped=view();
  assert.match(capped.querySelector('.cw-target').textContent,/Ya tienes la cláusula al máximo/);
  assert.equal(capped.querySelector('.cw-steps'),null);
});

test('respeta la cotización real, los redondeos y las bases sin confirmar',()=>{
  const p={id:'p9',ownerId:'me',clause:15e6,value:10e6,price:99e6};
  assert.equal(observedSteps(p,market).max,40e6);
  assert.equal(observedSteps(p,{}).max,40e6);
  assert.equal(stepsFromPurchase({...p,clause:19251824},12834549).level,0);
  for(const bad of [0,null,NaN,-1,2.1,Number.MAX_SAFE_INTEGER])assert.equal(stepsFromPurchase(p,bad),null);
  assert.equal(stepsFromPurchase({...p,clause:1e6,value:250000},500000),null);
  const ambiguous={...p,clause:10e6,value:3e6};
  const last=market.history.events[0];
  for(const events of [[],[{...last,to:'them'}],[{...last,date:null}],[last,{...last,to:'them'}],
    [{...last,amount:6e6}],[last,{...last,date:'2026-12-11',to:'them'}]]){
    assert.equal(observedSteps(ambiguous,{history:{events}}),null);
  }
});

test('un precio ambiguo no produce una cifra inventada y se puede comprobar sin guardar datos',t=>{
  const dom=new JSDOM('<section></section>'),w=dom.window,host=w.document.querySelector('section');
  t.after(()=>w.close());
  const r=fixture();
  find(r,'p9').clause=12e6;
  find(r,'similar').clause=16.5e6;
  const original=structuredClone(r);
  const ui={market:{...market,history:{events:[]}},escape:String,time:()=>'',portrait:()=>'',signal:new AbortController().signal};
  mountWatch(host,analyze(r),ui)(now);
  const input=host.querySelector('.cw-purchase input'),estimate=host.querySelector('.cw-estimate');
  const type=value=>{input.value=value;input.dispatchEvent(new w.Event('input'));};
  assert.doesNotMatch(estimate.textContent,/subir la cláusula a /);
  type('6.000.000');
  assert.match(estimate.textContent,/Máximo · 24\.000\.000 €/);
  assert.match(estimate.textContent,/18\.000\.000 €.+2\.400\.000 € o 80 créditos/);
  type('9000000');
  assert.match(estimate.textContent,/no coincide/);
  type('');
  assert.equal(estimate.querySelector('table'),null);
  assert.deepEqual(r,original);
});

function betweenRounds(){
  const r=fixture();
  r.round.day=18;
  for(const p of r.players)Object.assign(p,{fixture:{odds:new Map()},probability:null,games:4,starts:4,chance:5/6});
  return r;
}

test('sin onces publicados los 19 perfiles comparan titular y sustitutos con su historial, sin inventar porcentajes',()=>{
  for(let id=1;id<=19;id++){
    const r=betweenRounds();
    r.participantId=id;
    const managers=[{id:'me',participantId:id},{id:'them',participantId:id===1?2:1}];
    const before=structuredClone(r);
    const read=at=>clauseWatch(analyze(r),{market:{...market,managers}},at);
    const result=read(now);
    assert.equal(result.provisional,true);
    assert.equal(result.horizon,5);
    const [item]=result.items;
    assert.equal(item.risk,'high');
    assert.equal(item.player.id,'p9');
    assert.equal(item.reference.player.id,'similar');
    for(const p of [item.player,item.reference.player,item.auction.player,...item.peers.map(x=>x.player)])
      assert.equal(p.probability,null);
    assert.equal(read(r.round.cutoff).items[0].risk,item.risk);
    assert.deepEqual(r,before);
  }
  const r=betweenRounds();
  r.players=r.players.filter(p=>p.position!=='PT');
  const result=run(r);
  assert.equal(result.partial.size,10);
  const view=JSDOM.fragment(renderWatch(result,r.round,{escape:String,time:()=>'',portrait:()=>''}));
  assert.match(view.querySelector('.cw-provisional').textContent,/Riesgo provisional.*J18/);
  assert.ok(view.querySelector('summary .cw-badge'));
  assert.doesNotMatch(view.textContent,/Sin jugadores que cumplan|NaN|undefined/);
});

test('un pronóstico publicado manda por club, incluso con 0 %, y se retira la etiqueta al completarse',()=>{
  const r=betweenRounds(),owner=find(r,'p9'),other=find(r,'similar');
  const publish=(p,value)=>{p.fixture.odds.set(p.id,value);p.probability=value;p.chance=value/100;};
  publish(other,0);
  assert.equal(run(r).items[0].reference.player.id,'better');
  publish(owner,69);
  assert.equal(run(r).items.length,0);
  publish(owner,90);
  assert.ok(run(r).provisional);
  assert.equal(run(r).items[0].player.probability,90);
  for(const p of r.players)publish(p,94);
  const result=run(r);
  assert.equal(result.provisional,false);
  assert.equal(result.items[0].reference.player.id,'similar');
  assert.doesNotMatch(renderWatch(result,r.round,{escape:String,time:()=>'',portrait:()=>''}),/Riesgo provisional/);
});

test('el historial no rescata omitidos, bajas, muestras insuficientes ni opciones por debajo del 70 %',()=>{
  for(const patch of [{probability:0},{probability:69},{unlistedBy:3},{fixture:{odds:new Map([['otro',95]])}},
    {games:1},{scores:[8]},{chance:.69},{status:'injured'},{status:'suspended'},{status:'doubt'}]){
    const r=betweenRounds();
    Object.assign(find(r,'similar'),patch);
    assert.equal(run(r).items[0].reference.player.id,'better',JSON.stringify(patch));
    Object.assign(find(r,'p9'),patch);
    assert.ok(!run(r).items.some(i=>i.player.id==='p9'),JSON.stringify(patch));
  }
  const r=betweenRounds();
  for(const p of r.players)p.chance=.65;
  const view=JSDOM.fragment(renderWatch(run(r),r.round,{escape:String,time:()=>'',portrait:()=>''}));
  assert.match(view.textContent,/Riesgo pendiente/);
  assert.equal(view.querySelector('.cw-badge'),null);
  assert.equal(run({...r,capturedAt:now-day}).status,'stale');
});
