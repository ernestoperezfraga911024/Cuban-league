'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{JSDOM}=require('jsdom');
const core=require('../market-core.js'),fixture=require('./helpers/market-fixture.cjs');
const root=path.join(__dirname,'..'),tick=()=>new Promise(resolve=>setImmediate(resolve));
const event=(reference,date,amount=1000,from='1',to='2')=>({reference,playerId:'1',date,amount,from,to});
function publication(events,observedAt='2026-11-23T04:30:00Z'){
 const p=fixture();p.schemaVersion=2;p.history.source='reconciled';p.history.reconciliation='minimum_confirmed';
 p.capturedAt=observedAt;p.history.observedAt=observedAt;p.history.events=events;return p;
}
function setup(p){
 const dom=new JSDOM('<body data-section="home"><section id="market"><button data-market-action="reload">Actualizar</button><button data-market-view="players">Futbolistas</button><button data-market-view="history">Clausulazos</button><div id="marketBody"></div></section></body>',{runScripts:'outside-only',url:'https://league.example/'});
 let reads=0;dom.window.fetch=async()=>{reads++;return {ok:true,json:async()=>[{payload:structuredClone(p)}]};};
 dom.window.CUBAN_LEAGUE_SUPABASE={url:'https://db.example',publishableKey:'public-test'};
 dom.window.DATA={participants:[{id:1,shield:'team-01.png'},{id:2,shield:'team-02.png'}]};
 for(const file of ['market-core.js','market.js'])dom.window.eval(fs.readFileSync(path.join(root,file),'utf8'));
 return {dom,reads:()=>reads};
}
async function openActivity(d){d.body.dataset.section='market';await tick();await tick();d.querySelector('[data-market-view="history"]').click();d.querySelector('[data-market-history="activity"]').click();}
const change=(w,id,value)=>{const element=w.document.getElementById(id);element.value=value;element.dispatchEvent(new w.Event('change',{bubbles:true}));};

test('activity preserves every ledger event and exact money, separating unusable dates without mutating history',()=>{
 const p=publication([event('a','2026-11-20',1234567),event('b','2026-11-20',0),event('c','2026-11-21',998),event('d',null,500),event('e','2026-02-30',700),event('f','2026-11-23',800)]);
 const before=JSON.stringify(p),a=core.clauseActivity(p);
 assert.equal(a.end,'2026-11-22');assert.equal(a.start,'2026-11-20');
 assert.equal(a.totalCount,6);assert.equal(a.datedCount,3);assert.equal(a.undated.length,3);
 assert.equal(a.byDay.get('2026-11-20').count,2);assert.equal(a.byDay.get('2026-11-20').amount,1234567);
 assert.equal(a.totalAmount,a.datedAmount+a.undated.reduce((sum,e)=>sum+e.amount,0));
 assert.deepEqual(a.byDay.get('2026-11-20').events.map(e=>e.reference),['a','b']);
 assert.equal(JSON.stringify(p),before);
});
test('participant filters use payer for made and seller for received, one count per operation and a common period',()=>{
 const p=publication([event('early','2026-11-01',100,'3','4'),event('paid','2026-11-20',200,'2','1'),event('sold','2026-11-21',300,'1','2'),event('unknown',null,400,'1','3')]);
 const made=core.clauseActivity(p,{participant:'1',direction:'made'}),received=core.clauseActivity(p,{participant:'1',direction:'received'}),both=core.clauseActivity(p,{participant:'1'});
 assert.equal(made.totalCount,1);assert.equal(made.totalAmount,200);assert.equal(received.totalCount,2);assert.equal(received.totalAmount,700);
 assert.equal(both.totalCount,3);assert.equal(both.totalAmount,900);assert.equal(both.start,'2026-11-01');
 const empty=core.clauseActivity(p,{participant:'20'});assert.equal(empty.start,both.start);assert.equal(empty.totalCount,0);assert.ok(empty.weekdays.every(row=>row.average===0));
});
test('weekday averages include zero recorded days, divide by each weekday occurrence and omit the partial capture day',()=>{
 const p=publication([event('f1','2026-11-13'),...Array.from({length:3},(_,i)=>event('f2-'+i,'2026-11-20')),event('s1','2026-11-21'),event('s2','2026-11-21'),...Array.from({length:12},(_,i)=>event('partial-'+i,'2026-11-22'))]);
 const a=core.clauseActivity(p),friday=a.weekdays[4],saturday=a.weekdays[5],sunday=a.weekdays[6];
 assert.equal(a.completedDays,9);assert.deepEqual([friday.days,friday.count,friday.average,friday.averageAmount],[2,4,2,2000]);
 assert.deepEqual([saturday.days,saturday.count,saturday.average],[2,2,1]);
 assert.deepEqual([sunday.days,sunday.count,sunday.average],[1,0,0]);assert.equal(a.datedCount,18);
});
test('records keep ties and distinguish operation volume from money; empty and capture-only histories do not invent averages',()=>{
 const p=publication([event('a','2026-11-19',100),event('b','2026-11-19',200),event('c','2026-11-20',900),event('d','2026-11-20',800)]),a=core.clauseActivity(p);
 assert.deepEqual(a.records.count.map(x=>x.date),['2026-11-19','2026-11-20']);assert.equal(a.records.amount[0].date,'2026-11-20');
 for(const events of [[],[event('only',null)],[event('only','2026-11-22')]]){
  const result=core.clauseActivity(publication(events));assert.ok(result.weekdays.every(row=>row.average===null));
 }
});
test('civil dates, leap months and Miami capture boundaries stay stable across browser timezones and DST',()=>{
 assert.equal(core.activityDate('2026-02-30'),null);assert.equal(core.activityDate('2028-02-29'),'2028-02-29');assert.equal(core.activityDate('2026-11-01T00:00:00Z'),null);
 assert.equal(core.activityShift('2026-11-01',1),'2026-11-02');assert.equal(core.activityShift('2026-03-08',1),'2026-03-09');assert.equal(core.activityShift('2028-02-28',1),'2028-02-29');
 assert.equal(core.activityWeek('2026-11-01'),'2026-10-26');assert.equal(core.activityWeek('2026-11-02'),'2026-11-02');
 const script=`const c=require('./market-core.js'),p=require('./tests/helpers/market-fixture.cjs')();p.history.observedAt='2026-11-02T04:30:00Z';console.log(JSON.stringify([c.clauseActivity(p).end,c.activityWeek('2026-11-01')]));`;
 for(const TZ of ['UTC','America/Los_Angeles','Asia/Tokyo'])assert.equal(execFileSync(process.execPath,['-e',script],{cwd:root,env:{...process.env,TZ},encoding:'utf8'}).trim(),'["2026-11-01","2026-10-26"]');
});
test('activity UI uses shared capture, defaults to bars, preserves filters, escapes names and exposes exact day operations',async()=>{
 const p=publication([event('a','2026-11-16',1234567),event('b','2026-11-20',2000),event('c','2026-11-20',3000,'2','1'),event('d',null,4000)]);
 p.players[0].name='<img src=x onerror=alert(1)>';p.managers[0].name='<b>Ernesto</b>';
 const {dom,reads}=setup(p),w=dom.window,d=w.document;
 try{
  await openActivity(d);assert.equal(reads(),1);assert.equal(d.querySelector('[data-activity-view="bars"]').getAttribute('aria-pressed'),'true');
  assert.equal(d.querySelectorAll('.market-activity-bar').length,7);assert.match(d.querySelector('.market-activity-total').textContent,/3 clausulazos/);
  d.querySelector('[data-activity-date="2026-11-20"]').click();assert.equal(d.activeElement.dataset.activityDate,'2026-11-20');
  assert.equal(d.querySelectorAll('.market-activity-events li').length,2);assert.equal(d.querySelector('[onerror]'),null);
  assert.equal(d.querySelector('.market-activity-events strong').textContent,p.players[0].name);
  const first=d.querySelector('.market-activity-events li');assert.match(first.textContent,/Pagó <b>Ernesto<\/b>/);assert.match(first.textContent,/Cobró Participante 2/);
  assert.equal(first.querySelector('.market-price-exact').textContent,'3000 €');assert.equal(first.querySelector('.market-participant-logo').getAttribute('src'),'team-01.png');
  d.querySelector('[data-activity-date="2026-11-17"]').click();assert.match(d.getElementById('marketActivityDetail').textContent,/0 clausulazos registrados/);
  change(w,'marketActivityParticipant','1');change(w,'marketActivityDirection','made');assert.equal(d.activeElement.id,'marketActivityDirection');
  assert.match(d.querySelector('.market-activity-total').textContent,/1 clausulazos/);
  d.querySelector('[data-activity-metric="amount"]').click();assert.equal(d.querySelector('[data-activity-metric="amount"]').getAttribute('aria-pressed'),'true');
  d.querySelector('[data-market-history="ranking"]').click();assert.equal(d.querySelectorAll('.market-ranking>li').length,20);
  d.querySelector('[data-market-history="activity"]').click();assert.equal(d.getElementById('marketActivityParticipant').value,'1');assert.equal(d.getElementById('marketActivityDirection').value,'made');
  assert.equal(reads(),1);assert.match(d.querySelector('.market-activity-coverage').textContent,/Cobertura parcial/);
 }finally{w.close();}
});
test('calendar aligns weekdays, disables outside the observation window, navigates months and records without extra reads',async()=>{
 const p=publication([event('a','2026-10-31'),event('b','2026-11-01'),event('c','2026-11-01')]);
 const {dom,reads}=setup(p),w=dom.window,d=w.document;
 try{
  await openActivity(d);d.querySelector('[data-activity-view="calendar"]').click();
  assert.equal(d.querySelectorAll('.market-activity-days>*').length,42);assert.equal(d.querySelector('.market-activity-days').children[6].dataset.activityDate,'2026-11-01');
  assert.equal(d.querySelector('[data-activity-date="2026-11-23"]').disabled,true);assert.equal(d.querySelector('[data-activity-date="2026-11-22"]').disabled,false);
  d.querySelector('[data-activity-period="-1"]').click();assert.match(d.querySelector('.market-activity-period h4').textContent,/octubre/);
  assert.equal(d.querySelector('[data-activity-period="-1"]').disabled,true);assert.equal(d.querySelector('[data-activity-date="2026-10-30"]').disabled,true);
  d.querySelector('[data-activity-record]').click();assert.equal(d.querySelector('[data-activity-date="2026-11-01"]').getAttribute('aria-pressed'),'true');
  assert.equal(d.querySelectorAll('.market-activity-events li').length,2);
  d.querySelector('[data-activity-view="bars"]').click();assert.equal(d.querySelector('[data-activity-date="2026-11-01"]').getAttribute('aria-pressed'),'true');assert.equal(reads(),1);
 }finally{w.close();}
});
test('undated operations stay accessible and paginated; a refreshed capture invalidates aggregates without changing the selected view',async()=>{
 const p=publication([...Array.from({length:23},(_,i)=>event('unknown-'+i,null,i*100)),event('dated','2026-11-20')]);
 const {dom,reads}=setup(p),w=dom.window,d=w.document;
 try{
  await openActivity(d);assert.match(d.querySelector('.market-activity-total').textContent,/1 clausulazos/);
  d.querySelector('[data-activity-undated]').click();assert.equal(d.querySelectorAll('.market-activity-events li').length,10);
  d.querySelector('[data-activity-more]').click();assert.equal(d.querySelectorAll('.market-activity-events li').length,20);
  d.querySelector('[data-activity-more]').click();assert.equal(d.querySelectorAll('.market-activity-events li').length,23);
  p.history.events[0].date='2026-11-20';d.querySelector('[data-market-action="reload"]').click();await tick();await tick();
  assert.equal(reads(),2);assert.match(d.querySelector('.market-activity-total').textContent,/2 clausulazos/);
  assert.equal(d.querySelectorAll('.market-activity-events li').length,22);assert.match(d.querySelector('.market-activity-coverage').textContent,/2 de 24/);
  assert.equal(d.querySelector('[data-activity-view="bars"]').getAttribute('aria-pressed'),'true');
 }finally{w.close();}
});
test('empty or entirely undated snapshots render honestly; no day is presented as a known zero',async()=>{
 for(const events of [[],[event('unknown',null)]]){
  const {dom}=setup(publication(events)),w=dom.window,d=w.document;
  try{
   await openActivity(d);assert.equal(d.querySelectorAll('[data-activity-date]:not([disabled])').length,0);
   assert.match(d.querySelector('.market-activity-patterns').textContent,/Aún no hay actividad/);
   assert.equal(d.querySelector('[data-activity-record]'),null);
   if(events.length){d.querySelector('[data-activity-undated]').click();assert.equal(d.querySelectorAll('.market-activity-events li').length,1);}
  }finally{w.close();}
 }
});

test('History shows provisional Miami dates and imported rows without treating imports as new purchases',async()=>{
 const p=publication([event('known','2026-12-21'),{...event('feed',null),detectedOn:'2026-12-22'},
  {...event('initial',null),detectedOn:'2026-11-15',initialImport:true}],'2026-12-23T02:02:49Z');
 const model=core.clauseActivity(core.validate(p));
 assert.equal(model.byDay.get('2026-12-22').count,1);
 assert.equal(model.byDay.has('2026-11-15'),false);
 assert.deepEqual(model.undated.map(e=>e.reference),['initial']);
 const {dom}=setup(p),d=dom.window.document;
 try{
  await openActivity(d);
  assert.match(d.querySelector('#marketActivityDetail').textContent,/Detectado el 22\/12\/2026 · provisional/);
  d.querySelector('[data-market-history="events"]').click();
  const rows=()=>[...d.querySelectorAll('.market-events>li')].map(x=>x.textContent);
  assert.match(rows()[0],/Detectado el 22\/12\/2026/);
  assert.match(rows()[1],/21\/12\/2026/);
  assert.match(rows()[2],/Importado el 15\/11\/2026 · fecha pendiente/);
  const toggle=()=>d.querySelector('[data-market-action="pending"]');
  toggle().click();assert.equal(rows().length,2);assert.equal(toggle().getAttribute('aria-pressed'),'true');
  toggle().click();assert.equal(rows().length,3);
  toggle().click();
  p.history.events=[event('known','2026-12-21'),event('official','2026-12-22')];
  d.querySelector('[data-market-action="reload"]').click();await tick();await tick();
  assert.equal(toggle(),null);assert.equal(rows().length,2);
  assert.equal(d.querySelector('.market-detection'),null);
 }finally{dom.window.close();}
});
test('Rejects invalid or future detection hints and mixed confirmed/provisional evidence',()=>{
 for(const bad of [{detectedOn:'2026-02-30'},{detectedOn:'2026-11-23'},{initialImport:true},
  {detectedOn:'2026-11-21',date:'2026-11-20'},{detectedOn:'<img onerror=1>'}]){
  assert.throws(()=>core.validate(publication([{...event('a',null),...bad}])),/invalid_market_publication/);
 }
});
