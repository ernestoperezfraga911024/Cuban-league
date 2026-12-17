'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {mountFuture}=require('../director/future-controls.mjs');
function setup(t,day=17){
  const dom=new JSDOM('<section><div></div></section>'),w=dom.window,host=w.document.querySelector('div');
  const stop=new w.AbortController(),changes=[];
  t.after(()=>{stop.abort();w.close();});
  const players=[
    {id:'1',name:'A. Danjuma',value:4941000,club:'Valencia'},
    {id:'2',name:'L. Yamal',value:24998000,status:'injured',club:'Barcelona'},
    {id:'3',name:'<img onerror=alert(1)>',status:'doubt',value:10000000,club:'Alavés'}
  ];
  const outer=host.parentNode;
  for(const name of ['input','click','change'])outer.addEventListener(name,()=>assert.fail('leaked event'));
  const escape=s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;');
  const ui=mountFuture(host,{round:{day},players},{signal:stop.signal,escape,onChange:()=>changes.push(ui.read())});
  const el=k=>host.querySelector('[data-mf="'+k+'"]');
  const set=(k,v)=>{const e=el(k);e.value=v;e.dispatchEvent(new w.Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));};
  return {host,el,set,ui,changes};
}
test('future returns start after the current round, can be withdrawn and never mutate a previous selection',t=>{
  const {host,el,set,ui,changes}=setup(t);
  assert.equal(el('patient').options.length,3);
  assert.equal(el('returnDay').value,'18');
  assert.equal(el('valueDay').lastElementChild.value,'26');
  set('patient','2');set('returnDay','19');el('applyReturn').click();
  set('patient','3');set('returnDay','39');el('applyReturn').click();
  assert.deepEqual([...ui.read().returns],[['2',19],['3',39]]);
  assert.equal(host.querySelector('img'),null);
  host.querySelector('[data-remove-return="2"]').click();
  assert.deepEqual([...ui.read().returns],[['3',39]]);
  assert.equal(changes[0].returns.get('2'),19);
  ui.reset();assert.equal(changes.length,3);assert.equal(ui.read().returns.size,0);
});
test('a player value override uses integer euros, supports the current day, and can be updated or removed',t=>{
  const {el,set,host,ui,changes}=setup(t,37);
  assert.equal(el('valueDay').options.length,2);
  set('query','danjuma');assert.equal(el('value').value,'4,941');
  set('value','-2');assert.equal(el('applyValue').disabled,true);
  set('value','5');assert.match(el('bonus').textContent,/×3.*×2/);
  el('applyValue').click();
  assert.deepEqual(ui.read().thresholds.get('1'),{day:37,value:5000000});
  set('player','1');set('valueDay','38');set('value','10.000001');el('applyValue').click();
  assert.match(el('values').textContent,/×1,5/);
  assert.equal(ui.read().thresholds.size,1);
  assert.equal(changes[0].thresholds.get('1').value,5000000);
  host.querySelector('[data-remove-value="1"]').click();
  assert.equal(ui.read().thresholds.size,0);
  assert.equal(changes.length,3);
});
test('J38 cannot offer a fictional return in the following season',t=>{
  const {el}=setup(t,38);
  assert.equal(el('patient'),null);
  assert.equal(el('valueDay').options.length,1);
  assert.equal(el('valueDay').value,'38');
});
