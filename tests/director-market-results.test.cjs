'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {showResults}=require('../director/market-results.mjs');

function fixture(t){
  const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main');
  t.after(()=>dom.window.close());
  const now=Date.now(),r={round:{day:17},own:[],deals:[],players:[]};
  const messages=[];
  const ui={r,now,escape:x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
    portrait:()=>'<img alt="">',save:(p,i)=>messages.push([p,i]),exclude:id=>messages.push(id),edit:p=>messages.push(p)};
  const q={id:'one',name:'Raphinha',replay:true,cost:141594000,position:'DL',base:7,probability:90};
  const v={id:'two',name:'Lago',free:true,cost:3353000,position:'DF',base:4,probability:80};
  const base=(sum,arr=[])=>{
    const xi={lineup:arr,total:sum/2,formation:'4-4-2'};
    return {sum,xi,total:xi.total,weeks:[{...xi,formation:'3-5-2'}],adds:arr,net:0,remaining:0,risk:'Bajo',riskReason:'Sin bajas.'};
  };
  const a={...base(313,[q,v]),title:'Recomendado',bidLimits:[{id:v.id,limit:3500000,reason:'Saldo disponible.'}]};
  const b={...base(310,[q]),title:'Más ahorro'};
  const c={...base(290),title:'Alternativa'};
  const data={initial:base(303),after:base(272),actual:base(310,[q]),stay:base(310,[q]),plans:[a,b,c],budget:10000000,day:17,horizon:2,count:16};
  return {host,ui,messages,data,a,b,c,get:s=>host.querySelector(s),w:dom.window};
}

test('separates the historical gap from the gain since the current XI and uses the selected plan',t=>{
  const {host,ui,messages,data,a,b,get,w}=fixture(t);
  showResults(host,data,ui);
  assert.equal(get('.mir-metrics .mir-up').textContent,'+10,0');
  assert.match(get('.mir-metrics').textContent,/actual\+3,0/);
  assert.match(get('.mir-feature').textContent,/Compra anterior/);
  assert.match(get('.mir-feature').textContent,/3\.500\.000/);
  assert.match(get('.mir-scenarios').textContent,/Tras las bajas/);
  const image=get('.mir-options img');
  image.dispatchEvent(new w.Event('error'));
  assert.equal(get('.mir-options .dd-face').textContent,'DL');
  get('[data-mir-save]').click();
  get('[data-mir-skip="1"]').click();
  get('[data-mir-plan="1"]').click();
  get('[data-mir-edit]').click();
  assert.deepEqual(messages,[[a,data.initial],'two',b]);
  assert.match(get('.mir-metrics').textContent,/actual0,0/);
  const sel=get('.mir-pair select:last-of-type');
  sel.value='2';sel.dispatchEvent(new w.Event('change'));
  assert.match(get('.mir-table').textContent,/Sin nuevas compras/);
  const week=get('[data-mir-week]');
  week.value='1';week.dispatchEvent(new w.Event('change'));
  assert.match(get('.mir-xi').textContent,/Raphinha/);
  assert.match(get('[data-mir-xi]').textContent,/3-5-2/);
});

test('missing reference, hold plan, empty results and untrusted labels',t=>{
  const {host,ui,data,c,get,w}=fixture(t);
  data.plans=[c];data.initial=null;c.riskReason='<script>bad()</script>';
  showResults(host,data,ui);
  assert.equal(get('script'),null);
  assert.match(get('.mir-metrics').textContent,/original—/);
  assert.equal(get('.mir-options'),null);
  assert.match(get('.mir-feature').textContent,/Sin nuevas compras/);
  const node=get('[data-mir-impact]');
  node.parentElement.open=true;
  node.parentElement.dispatchEvent(new w.Event('toggle'));
  assert.match(node.textContent,/onces completos/);
  showResults(host,{...data,plans:[],message:'Ajusta la reserva.'},ui);
  assert.equal(host.textContent,'Ajusta la reserva.');
});
