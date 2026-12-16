'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {bestXI}=require('../director/core.mjs');
const {roles}=require('../director/continuity.mjs');
const {plan}=require('../director/planner.mjs');
const {projections}=require('../director/strategy.mjs');
const {results}=require('../director/transfers.mjs');

const now=Date.parse('2026-12-16T10:00Z');
const M=1000000;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' vs '+b);
function player(id,position,base,score,cost=4*M,seq='sssssssssx'){
  const history=[...seq].map((role,i)=>({day:i+1,at:now-(20-i)*86400000,role,base:role==='x'?null:score}));
  return {name:id,id,position,history,scores:[score,score],club:id,team:id,value:12*M,base,
    mult:1.5,eligible:true,extra:base/2,probability:90,chance:.9,supported:true,cost};
}
function fixture(deals,bench=[]){
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','MC','DL']
    .map((pos,i)=>player('p'+i,pos,4,4)).concat(bench).map(p=>({...p,own:true}));
  return {deals,own,players:[...own,...deals],shapes:new Map([['4-5-1',[1,4,5,1]]]),
    capturedAt:now,scoredAt:now,round:{day:17,start:now+2*86400000,cutoff:now+86400000}};
}
const opts={now,cash:10*M,sell:false};
const exit={...opts,loss:'p10'};
const ui={escape:String,portrait:()=>''};
test('las notas negativas, ceros y el redondeo de capitán se ponderan una vez y las incógnitas se omiten',()=>{
  const p=player('a','DF',9,1,1,'sssxbuu');
  p.history[0].base=-1;p.history[1].base=0;p.history[4].base=3;
  const byId=roles([p]),m=projections([p],byId).get('a');
  const c=.75*.9+.25*.6;
  close(m.normal.chance,c);
  close(m.normal.base,c*3/4+(1-c)*1.5);
  close(m.normal.extra,c*3/4+(1-c));
  close(m.starting.base,.75);
  assert.equal(m.returning,null);
});
test('la mejor compra posterior puede comenzar en el banquillo y ser capitán después',()=>{
  const r=fixture([player('futuro','DL',2,12)]),copy=structuredClone(r);
  const a=plan(r,{...opts,horizon:3}),b=plan(r,opts);
  assert.equal(b.horizon,5);
  assert.equal(a.best,null);
  assert.equal(a.prudent.adds[0].id,'futuro');
  assert.equal(a.prudent.total,a.current.total);
  assert.equal(a.prudent.later.captain.id,'futuro');
  close(a.prudent.sum,a.current.total+2*a.prudent.later.total);
  close(b.prudent.sum-a.prudent.sum,2*a.prudent.later.total);
  close(a.prudent.roi.rate,(a.prudent.sum-a.stay.sum)*10/4);
  assert.deepEqual(r,copy);
});
test('un fichaje asequible puede perder a tres jornadas frente a uno más barato',()=>{
  const r=fixture([player('hoy','DL',9,2,9*M),player('fondo','DL',7,9,6*M)]);
  const a=plan(r,exit);
  assert.equal(a.stay,null);assert.equal(a.best.adds[0].id,'hoy');
  assert.equal(a.prudent.adds[0].id,'fondo');
  assert.equal(a.cheapest,a.prudent);
  const inspection=a.inspect('hoy');
  assert.equal(inspection.alternative,a.prudent);
  assert.ok(inspection.p.total>a.prudent.total&&inspection.p.sum<a.prudent.sum);
  assert.equal(inspection.roi.extra,3*M);assert.ok(inspection.roi.rate<0);
  assert.match(results(a,ui),/Puedes pagarlo, pero no te conviene/);
  assert.equal(a.prudent.roi,null);
  assert.equal(a.prudent.absences[0].xi,null);
});
test('el regreso de un compañero es un escenario independiente que cambia el once y el extra',()=>{
  const candidate=player('relevo','DL',10,12,8*M,'xxxxxxssss');
  const teammate={...player('habitual','DL',4,4,7*M,'ssssssxxxx'),team:candidate.team,status:'injured',chance:0};
  const r=fixture([candidate,teammate]);
  const a=plan(r,opts),w=a.wager;
  assert.equal(w.risk,'Alto');assert.equal(w.later.captain.id,candidate.id);
  assert.ok(w.high>w.sum&&w.low<w.sum);
  const [back]=w.returns;
  assert.equal(back.alert.withN,6);
  assert.match(w.riskReason,/relevo podría ceder su puesto a habitual/);
  close(back.replacement.chance,3*(.75*.9+.25*.4)/9);
  const pool=[...r.own.map(p=>a.estimates.get(p.id).normal),back.replacement];
  const xi=bestXI(pool,r.shapes);
  assert.notEqual(xi.captain.id,candidate.id);
  close(back.sum,w.total+(a.horizon-1)*xi.total);
  assert.ok(back.sum<w.sum);
  assert.match(results(a,ui),/Apuesta de riesgo/);
});
test('al empatar dos ventas conserva el recambio fiable y respeta los intocables',()=>{
  const backup=player('recambio','DF',2,2),doubt={...player('duda','DF',1,1),status:'doubt',probability:25,chance:.25};
  const r=fixture([player('nuevo','DL',10,9,12*M)],[backup,doubt]);
  const sale={...exit,sell:true,offers:new Map([['recambio',2*M],['duda',3*M]]),
    keep:r.own.filter(q=>q.id.startsWith('p')).map(q=>q.id)};
  const o=plan(r,sale);
  assert.equal(o.prudent.sold.id,'duda');
  assert.equal(o.prudent.net,9*M);assert.equal(o.prudent.remaining,M);
  assert.equal(o.prudent.avoided.covered,0);
  assert.equal(o.prudent.fragile.length,7);
  const locked=plan(r,{...sale,keep:[...sale.keep,'duda']});
  assert.equal(locked.prudent.sold.id,'recambio');
  assert.equal(locked.prudent.fragile.length,11);
  close(locked.prudent.sum,o.prudent.sum);
  assert.equal(locked.prudent.risk,'Alto');
  assert.equal(o.prudent.roi,null);
});
test('la cobertura por puesto coincide con volver a alinear tras cada baja incluso cambiando el sistema',()=>{
  const r=fixture([player('dc','DL',9,6),player('central','DF',7,8)],
    [{...player('otro','PT',3,2),chance:.1,probability:10}]);
  r.shapes.set('4-4-2',[1,4,4,2]);
  const o=plan(r,opts),p=o.best;
  const all=[...r.own,...p.adds];
  for(const q of p.xi.lineup){
    const without=all.filter(x=>x.id!==q.id);
    assert.equal(p.critical.includes(q),!bestXI(without,r.shapes));
    assert.equal(p.fragile.includes(q),!bestXI(without.filter(x=>x.probability>=70),r.shapes));
  }
  assert.ok(p.fragile.length>p.critical.length);
  assert.ok(p.absences.every(a=>a.xi&&a.subs.length));
});
test('sin datos o sin jornadas futuras no se presenta una proyección inventada',()=>{
  const r=fixture([player('corto','DL',9,8,7*M,'ssu')]);
  const o=plan(r,exit);
  assert.ok(o.best);assert.equal(o.best.sum,null);assert.equal(o.top,null);
  assert.match(results(o,ui),/Sin datos suficientes/);
  assert.match(plan(r,{...opts,horizon:12}).error,/jornadas/);
  r.round.day=38;
  assert.equal(plan(r,exit).horizon,1);
  r.round.day=37;
  assert.equal(plan(r,exit).horizon,2);
});
test('se puede conservar el once y descartar al jugador que no entra ni ahora ni después',()=>{
  const o=plan(fixture([player('reserva','DL',1,1)]),opts);
  assert.equal(o.prudent,o.stay);
  assert.equal(o.inspect('reserva').p.used,false);
  assert.equal(o.plans.length,0);
  assert.match(results(o,ui),/Mantendría/);
});

test('la recomendación distingue precio de venta, compra, margen y puestos con recambio',()=>{
  const {JSDOM}=require('jsdom');
  const r=fixture([player('nuevo','DL',12,10,12*M)],[player('banquillo','DF',2,2)]);
  const o=plan(r,{...exit,sell:true,offers:new Map([['banquillo',3*M]]),
    keep:r.own.filter(p=>p.id!=='banquillo').map(p=>p.id)});
  const root=JSDOM.fragment(results(o,ui)),pick=root.querySelector('.dt-pick');
  assert.match(pick.querySelector('h4').textContent,/nuevo/);
  assert.match(pick.querySelector('.dt-move').textContent,/banquillo.*3,00\sM.*12,00\sM/);
  assert.match(pick.querySelector('.dt-scores').textContent,/Te quedan1,00\sM/);
  assert.equal(pick.querySelectorAll('.dt-bar i').length,11);
  assert.equal(pick.querySelectorAll('.dt-bar .gap').length,o.prudent.critical.length);
  assert.equal(pick.querySelectorAll('.dt-bar .good').length,11-o.prudent.fragile.length);
  assert.equal(pick.querySelectorAll('.dt-fold').length,4);
  assert.equal(pick.querySelector('details[open]'),null);
  assert.equal(root.querySelector('.dt-alternatives'),null);
});

test('editar invalida el resultado y ordenar conserva el plan, el horizonte y el presupuesto',async t=>{
  const {JSDOM}=require('jsdom'),{mount}=require('../director/transfers.mjs');
  const dom=new JSDOM('<section></section>'),w=dom.window,prior=global.document;
  const ctrl=new w.AbortController(),host=w.document.querySelector('section');
  global.document=w.document;
  t.after(()=>{ctrl.abort();global.document=prior;w.close();});
  t.mock.method(Date,'now',()=>now);
  const r=fixture([player('máximo','DL',10,11,9*M),player('ahorro','DL',7,6,3*M),
    player('inmediato','DL',12,3,8*M),player('estable','DL',8,7,6*M)]);
  mount(host,r,{...ui,signal:ctrl.signal,time:String});
  const el=k=>host.querySelector('[data-dt="'+k+'"]');
  function set(field,value){
    el(field).value=value;
    el(field).dispatchEvent(new w.Event('change',{bubbles:true}));
  }
  set('cash','11');set('reserve','1');set('loss','p10');set('credit','0');set('horizon','5');
  assert.match(el('available').textContent,/10\.000\.000/);
  host.querySelector('.dt-run').click();
  await new Promise(resolve=>setTimeout(resolve,60));
  const picked=host.querySelector('.dt-pick'),setup=host.querySelector('.dt-setup');
  assert.equal(setup.open,false);
  assert.match(picked.textContent,/5 jornadas/);
  assert.match(picked.textContent,/máximo/);
  const before=el('list').children.length;
  assert.ok(before>=2);
  const first=()=>el('list').firstElementChild.querySelector('summary b').textContent;
  set('order','now');assert.equal(first(),'inmediato');
  set('order','cost');assert.equal(first(),'ahorro');
  set('order','risk');set('order','total');
  assert.equal(el('list').children.length,before);
  assert.equal(host.querySelector('.dt-pick'),picked);
  assert.equal(el('cash').value,'11');
  setup.open=true;set('reserve','3');
  assert.equal(host.querySelector('.dt-pick'),null);
  assert.match(el('available').textContent,/8\.000\.000/);
});

test('cada nivel explica su causa sin abrir el plan, también al conservar el equipo',()=>{
  const {JSDOM}=require('jsdom');
  const backups=['PT','DF','MC','DL'].map(pos=>player('suplente'+pos,pos,1,1));
  const check=(o,level,why)=>{
    const root=JSDOM.fragment(results(o,ui)),pick=root.querySelector('.dt-accent');
    assert.equal(pick.querySelector('.dt-risk').textContent,level);
    assert.match(pick.querySelector('small.dt-risk-reason').textContent,why);
    assert.equal(root.querySelectorAll('.dt-risk').length,root.querySelectorAll('.dt-risk-reason').length);
    for(const option of root.querySelectorAll('.dt-option')){
      assert.equal(option.open,false);
      assert.equal(option.querySelector('summary .dt-risk-reason').textContent,o.plans[option.dataset.plan].riskReason);
    }
  };
  const deals=[player('nueve','DL',9,9,7*M),player('otro','DL',10,5,8*M)];
  check(plan(fixture(deals,backups),exit),'Bajo',/Titularidad estable y 11 puestos/);
  check(plan(fixture([],backups),opts),'Bajo',/11 puestos tienen recambio fiable/);
  check(plan(fixture(deals,backups.slice(0,-1)),exit),'Medio',/nueve no tiene recambio/);
  check(plan(fixture(deals),exit),'Alto',/Ningún puesto tiene recambio fiable/);
  const occasional={...player('ocasional','DL',9,10,7*M,'xxxxxxxsss'),chance:.7,probability:70};
  check(plan(fixture([occasional],backups),exit),'Alto',/ocasional tiene menos del 70 % de continuidad/);
  const recent=player('regular','DL',9,10,7*M,'sssssssxxx');
  check(plan(fixture([recent],backups),exit),'Medio',/regular fue titular en 1 de los últimos 4/);
});
