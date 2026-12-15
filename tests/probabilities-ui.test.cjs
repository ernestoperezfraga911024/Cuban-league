'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs'),{JSDOM}=require('jsdom');
const {people,hash}=require('../scripts/probabilities/model.cjs');
const example=require('../data/probabilities.json');
const read=f=>readFileSync(require.resolve('../'+f),'utf8');
function setup(){
 const dom=new JSDOM(read('index.html'),{runScripts:'outside-only',url:'https://league.test/'});
 const w=dom.window,doc=w.document,host=doc.getElementById('probContent');
 const live=example.closed.concat(example.partial).flatMap(day=>people.map((p,i)=>({matchday:day,
  participantName:p.name,points:40+i,goals:1,cleanSheets:2,negativeBalanceNoScore:false,
  hasPostponedMatches:example.partial.includes(day),updatedAt:'2026-12-14'})));
 const input=[...new Set(live.map(r=>r.matchday))].sort((a,b)=>a-b).map(d=>[d,...people.map((_,i)=>[40+i,1,2,0,+example.partial.includes(d),'2026-12-14'])]);
 const p=structuredClone(example);p.revision=hash(input);
 const calls=[];
 w.fetch=async url=>{calls.push(url);return {ok:true,text:async()=>JSON.stringify(p)};};
 w.TextEncoder=TextEncoder;Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.CubanLeagueViewer={getChoice:()=>({kind:'participant',participantId:people[0].id})};
 w.eval(read('probabilities.js'));
 return {w,p,host,doc,calls,live,open:()=>w.CubanProbabilities.open(host,people,live,'ready'),close:()=>dom.window.close()};
}
test('módulo aislado, consulta única, perfil, 19 participantes, orden y detalle sin alterar resultados',async t=>{
 const a=setup();t.after(a.close);
 const {host,calls,live}=a;
 const before=JSON.stringify(live);
 const click=key=>host.querySelector('[data-prob="'+key+'"]').click();
 assert.equal(calls.length,0);
 await Promise.all([a.open(),a.open()]);
 assert.equal(calls.length,1);
 assert.equal(host.querySelector('.pb-hero .pb-person b').textContent,people[0].name);
 assert.equal(host.querySelectorAll('.pb-player').length,7);
 click('all');assert.equal(host.querySelectorAll('.pb-player').length,19);
 for(const [i,key] of ['title','podium','down'].entries()){
  click('sort'+i);
  const values=[...host.querySelectorAll('.pb-player')].map(el=>a.p.teams[Number(el.dataset.prob.slice(6))][key]);
  assert.deepEqual(values,values.slice().sort((x,y)=>i===0?x-y:y-x));
 }
 click('person0');
 assert.equal(host.querySelectorAll('.pb-evolution circle').length,a.p.history.length);
 assert.ok(host.querySelector('.pb-detail').textContent.includes(String(a.p.teams[0].range[0])));
 click('person0');assert.equal(host.querySelector('.pb-detail'),null);
 click('info');assert.match(host.querySelector('#pbInfo').textContent,/15.º/);
 await a.open();
 assert.equal(calls.length,1);assert.equal(JSON.stringify(live),before);
});
test('una corrección o despublicación retira una proyección anterior incluso si la caché es reciente',async t=>{
 const a=setup();t.after(a.close);await a.open();
 a.live[0].points++;await a.open();
 assert.equal(a.host.querySelector('.pb-player'),null);assert.match(a.host.textContent,/pendiente de cálculo/);
 assert.match(a.host.textContent,/martes a las 3:00 p. m. de Miami/);
 a.live.pop();await a.open();assert.equal(a.host.querySelector('.pb-hero'),null);
});
test('copia local identificada y rechazada si hay cifras imposibles o cambia la identidad',async t=>{
 const a=setup();t.after(a.close);const fetch=a.w.fetch;
 a.w.fetch=url=>url.startsWith('https:')?Promise.reject(Error('red')):fetch(url);
 await a.open();assert.ok(a.host.querySelector('.pb-notice'));assert.ok(a.host.querySelector('.pb-hero'));
 for(const mutate of [p=>{p.teams[0].id=99;},p=>{p.history.at(-1).values[0][0]++;},p=>{p.closed[0]='<img>';}]){
  const b=setup();t.after(b.close);mutate(b.p);await b.open();
  assert.equal(b.host.querySelector('.pb-player'),null);assert.match(b.host.textContent,/No se pudo verificar/);
 }
});
test('sin datos verificados la portada y el panel no descargan predicciones ni simulan en el navegador',async t=>{
 const a=setup();t.after(a.close);
 assert.doesNotMatch(read('index.html'),/src="probabilities|href="probabilities/);
 assert.doesNotMatch(read('sw.js').split('self.addEventListener')[0],/probabilities\.(js|css|webp|json)/);
 assert.doesNotMatch(read('probabilities.js'),/scripts\/probabilities|simulate\(/);
 for(const s of ['loading','stale','error'])await a.w.CubanProbabilities.open(a.host,people,[],s);
 assert.equal(a.calls.length,0);assert.equal(a.host.querySelector('.pb-hero'),null);
});

test('la periodicidad semanal no marca una comprobación reciente como vencida a las 36 horas',async t=>{
 for(const [days,notice] of [[3,false],[6,false],[8,true]]){
  const a=setup();t.after(a.close);
  a.p.generated=new Date(Date.now()-12*86400000).toISOString();
  a.p.checkedAt=new Date(Date.now()-days*86400000).toISOString();
  await a.open();
  assert.equal(Boolean(a.host.querySelector('.pb-notice')),notice);
  assert.match(a.host.querySelector('#pbInfo').textContent,/martes a las 3:00 p. m. de Miami/);
 }
});
