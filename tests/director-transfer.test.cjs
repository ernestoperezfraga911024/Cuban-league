'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {plan}=require('../director/planner.mjs');
const {continuity,roles}=require('../director/continuity.mjs');
const {bestXI}=require('../director/core.mjs');
const {mount}=require('../director/transfers.mjs');
const now=Date.parse('2026-12-16T08:00:00Z'),hour=3600000;
const history=roles=>[...roles].map((role,i)=>({day:i+1,at:now-(20-i)*86400000,role}));
const player=(id,position,base,cost,sequence='ssssssssss')=>({
  id,position,base,cost,team:'club-'+id,club:'Club',name:id,eligible:false,extra:0,supported:true,
  scores:[2,3],chance:.9,probability:90,mult:2,value:1000000,free:false,history:history(sequence)
});
function sample(){
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','MC','DL'].map((pos,i)=>({
    ...player('p'+i,pos,i===1?1:4),own:true,clause:11000000
  }));
  own[2].eligible=true;own[2].extra=5;
  const deals=[player('A','DL',8,8e6),player('B','DL',5,3e6),player('C','DF',5,3e6,'xxxxxxxsss'),
    player('D','DF',4,3e6),player('E','DF',7,4e6),{...player('F','DL',6,4e6),free:true}];
  return {own,deals,players:[...own,...deals],participantId:1,shapes:new Map([['4-5-1',[1,4,5,1]],['4-4-2',[1,4,4,2]]]),
    capturedAt:now,scoredAt:now,round:{day:17,start:now+36*hour,cutoff:now+12*hour}};
}
const input={now,loss:'p10',credit:11000000,cash:0};
const ids=p=>p.adds.map(x=>x.id).sort().join('');
test('una oportunidad de jornada y un puesto habitual son indicadores distintos',()=>{
  const p=player('A','DL',8,1,'xxxxxxxxxxxxssss');
  p.probability=88;
  const r=continuity(p);
  assert.equal(r.title,'En ascenso');assert.equal(r.recent,4);assert.equal(r.n,16);
  assert.equal(r.estimate,.7225);
  assert.equal(continuity({...p,history:history('usxus')}).estimate,null);
  assert.equal(continuity({...p,probability:null}).estimate,null);
  assert.equal(continuity({...p,unlistedBy:3}).estimate,null);
  assert.equal(continuity({...p,status:'injured'}).estimate,null);
  assert.equal(continuity({...p,history:history('ssssssxbu')}).title,'Habitual');
  assert.equal(continuity({...p,history:history('ssssssssxxxb')}).title,'Menos titularidades');
  assert.equal(p.probability,88);
});

test('posible relevo solo con un patrón real de coincidencias y una baja o previsión baja',()=>{
  const p=player('A','DF',6,1,'bbbbbbxxsss');
  const q={...player('B','DF',6,1,'ssssssssxxx'),team:p.team,status:'injured'};
  const check=q=>roles([p,q]).get(p.id);
  assert.equal(check(q).title,'Posible relevo');
  assert.deepEqual([check(q).alert.withStarts,check(q).alert.withN,check(q).alert.withoutStarts],[0,8,3]);
  for(const patch of [{position:'MC'},{team:'b'},{status:'available'},{history:history('sssssssssuu')},
    {history:q.history.map(g=>({...g,at:g.at+1234}))}])assert.equal(check({...q,...patch}).alert,null);
  assert.equal(check({...q,status:undefined,probability:25}).alert.absence,'con baja previsión de titularidad');
});

test('la pérdida del único delantero exige reponerlo y se comparan puntos, continuidad, cobertura y venta',()=>{
  const r=sample(),before=structuredClone(r);
  const options=plan(r,input);
  assert.equal(options.hold,null);
  assert.equal(ids(options.best),'AC');assert.equal(ids(options.stable),'BE'); // Tied with AD, saves 4 M.
  assert.equal(options.best.total-options.stable.total,1);
  assert.equal(options.best.missing[0].id,'A');
  const cover=options.plans.find(p=>p.title==='Con recambio');
  assert.equal(ids(cover),'AB');assert.equal(cover.xi.formation,'4-4-2');
  assert.equal(ids(options.sale),'AE');assert.equal(options.sale.sold.id,'p1');
  for(const p of options.plans){
    assert.ok(p.remaining>=0);assert.equal(p.xi.lineup.length,11);
    assert.ok(p.adds.every(x=>p.xi.lineup.includes(x)));
    assert.equal(p.xi.captain.id,'p2');
    assert.equal(p.total,bestXI([...r.own.filter(x=>x.id!=='p10'&&x!==p.sold),...p.adds],r.shapes).total);
  }
  assert.deepEqual(before,r);
});

test('el precio de venta, los intocables, las deudas y el cierre limitan las combinaciones',()=>{
  const r=sample();
  const keep=r.own.filter(x=>x.id!=='p1').map(x=>x.id);
  const offer=n=>plan(r,{...input,keep,offers:new Map([['p1',n]])});
  assert.equal(offer(999999).sale,null);
  assert.equal(offer(1000000).sale.remaining,0);
  assert.equal(plan(r,{...input,keep:['p1',...keep]}).sale,null);
  assert.equal(plan(r,{...input,reserve:4000000,sell:false}).budget,7000000);
  assert.equal(plan(r,{...input,cash:-12000000,sell:false}).plans.length,0);
  assert.match(plan(r,{...input,loss:''}).error,/ingreso/);
  assert.match(plan(r,{...input,credit:-1}).error,/importes/);
  assert.match(plan(r,{...input,now:r.round.start}).error,/cerrada/);
  assert.match(plan({...r,capturedAt:now-25*hour},input).error,/precios/);
  assert.match(plan({...r,scoredAt:null},input).error,/fichas/);
  const late=plan({...r,round:{...r.round,cutoff:now}},{...input,source:'mixed'});
  assert.equal(ids(late.best),'F');assert.ok(late.locked);
});

test('no se proponen lesionados, sancionados, dudosos, sin previsión o sin dos notas',()=>{
  for(const patch of [{status:'injured'},{status:'suspended'},{status:'doubt'},{unlistedBy:4},
    {scores:[1]},{chance:.69},{probability:null}]){
    const r=sample();Object.assign(r.deals[0],patch);
    assert.ok(plan(r,input).plans.every(p=>!ids(p).includes('A')));
  }
});

test('el panel no guarda datos ni hace solicitudes y retira planes vencidos',async t=>{
  const r=sample(),dom=new JSDOM('<div id="dt"></div>',{url:'https://example.test/'});
  const w=dom.window,ctrl=new w.AbortController(),doc=global.document;
  global.document=w.document;
  t.after(()=>{ctrl.abort();global.document=doc;w.close();});
  t.mock.method(Date,'now',()=>now);t.mock.method(global,'fetch',()=>assert.fail('network'));
  const host=document.getElementById('dt'),find=s=>host.querySelector(s);
  const check=mount(host,r,{escape:x=>String(x),portrait:()=>'',time:String,signal:ctrl.signal});
  const select=find('[data-dt=loss]');
  select.value='p10';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.equal(find('[data-dt=credit]').value,'11');
  find('.dt-run').click();await new Promise(resolve=>setTimeout(resolve,50));
  assert.ok(find('.dt-card'));check();assert.ok(find('.dt-card'));
  Date.now.mock.mockImplementation(()=>r.round.cutoff);
  check();assert.ok(!find('.dt-card'));
  assert.equal(w.localStorage.length+w.sessionStorage.length,0);
});

test('Otros planes muestra cada foto con su nombre y conserva la posición si no carga',async t=>{
  const r=sample(),dom=new JSDOM('<div id="dt"></div>');
  const w=dom.window,ctrl=new w.AbortController(),doc=global.document;
  global.document=w.document;
  t.after(()=>{ctrl.abort();global.document=doc;w.close();});
  t.mock.method(Date,'now',()=>now);
  const host=w.document.getElementById('dt');
  const portrait=p=>'<img alt="" data-player="'+p.id+'">';
  mount(host,r,{escape:String,portrait,time:String,signal:ctrl.signal});
  const select=host.querySelector('[data-dt=loss]');
  select.value='p10';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  host.querySelector('.dt-run').click();
  await new Promise(resolve=>setTimeout(resolve,60));
  const counts=new Set();
  for(const summary of host.querySelectorAll('.dt-option > summary')){
    const photos=[...summary.querySelectorAll('.dt-choice img')];
    const names=[...summary.querySelectorAll('.dt-names b')].map(b=>b.textContent);
    assert.deepEqual(photos.map(img=>img.dataset.player),names);
    counts.add(photos.length);
    const first=photos[0],face=first.parentElement;
    first.dispatchEvent(new w.Event('error'));
    assert.equal(face.textContent,r.deals.find(p=>p.id===names[0]).position);
    assert.equal(summary.querySelectorAll('img').length,names.length-1);
  }
  assert.deepEqual(counts,new Set([1,2]));
});
