'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {showResults}=require('../director/market-results.mjs');

function render(t,outlook){
  const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main');
  t.after(()=>dom.window.close());
  const escape=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;');
  const week=(name,mult)=>({captain:{name,mult},total:65,lineup:[],formation:'4-4-2'});
  const original={xi:week('Lucas',2),weeks:[week('L. Yamal',1.5)],total:65,sum:130};
  const plan={xi:week('A. Danjuma',2),weeks:[week('Otro',3)],total:65,sum:132,
    adds:[],net:0,remaining:0,risk:'Bajo',title:'Recomendado',riskReason:'Cobertura',outlook};
  showResults(host,{initial:original,plans:[plan,{...plan,title:'Opción',outlook:null}],day:17,horizon:2,count:2},
    {escape,portrait:()=>''});
  return s=>host.querySelector(s);
}

test('return and value assumptions stay visible while each variant uses its own original XI',t=>{
  const get=render(t,{notes:[
    {name:'L. Yamal',back:{day:18,opening:.65,rate:.93,sample:{starts:28,n:43},detail:'<img src=x> a finales de diciembre.'}},
    {name:'A. Danjuma',price:{day:17,from:3,to:2,gap:59000,delta:206000}}
  ],cases:[{label:'<svg> Si se retrasa',base:108,sum:128},{label:'Si sigue ×3',base:null,sum:144}]});
  assert.equal(get('.mir-outlook details').open,false);
  assert.match(get('.mir-outlook>div').textContent,/Yamal.*regreso en J18/);
  assert.match(get('.mir-outlook>div+div').textContent,/×3 → ×2 desde J17.*59\.000 €/);
  assert.match(get('.mir-outlook details').textContent,/65 % de titularidad/);
  assert.match(get('.mir-outlook details').textContent,/28 de 43 regresos/);
  assert.match(get('.mir-outlook details').textContent,/\+206\.000 €/);
  assert.match(get('.mir-captains').textContent,/Lucas ×2.*Danjuma ×2.*Yamal ×1,5.*Otro ×3/);
  assert.equal(get('.mir-alternatives>div:nth-child(3) .mir-up').textContent,'+20,0');
  assert.equal(get('.mir-alternatives>div:last-child b:last-child').textContent,'—');
  assert.equal(get('.mir-outlook small img,.mir-alternatives svg'),null);
  get('[data-mir-plan="1"]').click();
  assert.equal(get('.mir-outlook'),null);
});

test('manual unavailability and a value close to a threshold do not promise a return or a crossing',t=>{
  const get=render(t,{notes:[
    {name:'<img src=x>',back:{day:39,manual:true,detail:'Ignorar la fecha automática'}},
    {name:'Otro',watch:{gap:5000,from:2,to:1.5}}
  ]});
  const el=get('.mir-outlook');
  assert.match(el.textContent,/Sin regreso en J17–J18 \(manual\)/);
  assert.match(el.textContent,/Mantiene ×2.*5\.000 € del ×1,5/);
  assert.doesNotMatch(el.textContent,/Ignorar|J39/);
  assert.equal(get('.mir-outlook img,.mir-alternatives'),null);
});
