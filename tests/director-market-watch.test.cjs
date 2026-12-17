'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {watchMarket}=require('../director/market-watch.mjs');

const config={url:'https://example.test',publishableKey:'public'};
const now=Date.parse('2026-12-16T14:00Z'),capturedAt=now-60000;
const rows=at=>[{captured_at:new Date(at).toISOString()}];
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(t){
  t.mock.method(Date,'now',()=>now);
  t.mock.timers.enable({apis:['setTimeout']});
  const c=new AbortController(),calls=[],updates=[];
  const state={active:false,response:rows(now),calls,updates,
    abort:()=>c.abort(),tick:async()=>{t.mock.timers.tick(120000);await settle();}};
  t.mock.method(global,'fetch',async(url,opts)=>{
    calls.push({url,opts});
    if(state.fail)throw Error('offline');
    return {ok:true,json:async()=>state.response};
  });
  watchMarket({config,signal:c.signal,capturedAt,active:()=>state.active,update:at=>updates.push(at)});
  t.after(()=>c.abort());
  return state;
}
test('solo consulta la fecha pública sin credenciales cuando hay una comparación visible',async t=>{
  const s=fixture(t);
  await s.tick();
  assert.equal(s.calls.length,0);
  s.active=true;
  t.mock.timers.tick(119999);
  assert.equal(s.calls.length,0);
  t.mock.timers.tick(1);await settle();
  const [{url,opts}]=s.calls;
  assert.equal(s.calls.length,1);
  assert.equal(url.href,'https://example.test/rest/v1/mister_market_public?select=captured_at&league_id=eq.649733&season=eq.2026-27&limit=1');
  assert.deepEqual(opts.headers,{apikey:'public'});
  assert.equal(opts.credentials,'omit');assert.equal(opts.body,undefined);
  assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.cache,'no-store');
  assert.deepEqual(s.updates,[now]);
  s.abort();await s.tick();assert.equal(s.calls.length,1);
});
test('omite fechas futuras, antiguas, inválidas o ambiguas y reintenta tras un fallo',async t=>{
  const s=fixture(t);s.active=true;
  for(const response of [[],{},[{}],rows(capturedAt),rows(now+1),rows(capturedAt-1),[...rows(now),...rows(now)]]){
    s.response=response;
    await s.tick();
  }
  s.fail=true;await s.tick();
  assert.deepEqual(s.updates,[]);
  s.fail=false;s.response=rows(now);await s.tick();
  assert.deepEqual(s.updates,[now]);
});
test('no solapa peticiones e ignora una respuesta si se oculta o se cierra el perfil',async t=>{
  const s=fixture(t);
  let resume;
  s.active=true;
  s.response=new Promise(resolve=>resume=resolve);
  await s.tick();s.active=false;resume(rows(now));await settle();
  assert.deepEqual(s.updates,[]);
  s.active=true;s.response=new Promise(resolve=>resume=resolve);
  await s.tick();await s.tick();
  assert.equal(s.calls.length,2);
  assert.equal(s.calls[1].opts.signal.aborted,true);
  resume(rows(now));await settle();assert.deepEqual(s.updates,[]);
  s.response=new Promise(resolve=>resume=resolve);
  await s.tick();
  assert.equal(s.calls[2].opts.signal.aborted,false);
  s.abort();resume(rows(now));await s.tick();
  assert.equal(s.calls[2].opts.signal.aborted,true);
  assert.deepEqual(s.updates,[]);assert.equal(s.calls.length,3);
});

test('el panel conserva un plan en fallos, lo recalcula al publicar y limpia al cerrar',async t=>{
  const {JSDOM}=require('jsdom'),{start}=require('../director/panel.mjs');
  const w=new JSDOM('<main></main>',{pretendToBeVisual:true,url:'https://example.test/'}).window;
  const doc=global.document,visit=new w.AbortController(),panel=w.document.querySelector('main');
  global.document=w.document;
  t.after(()=>{visit.abort();w.close();global.document=doc;});
  t.mock.method(Date,'now',()=>now);
  const initial=new Date(capturedAt).toISOString(),latest=new Date(now).toISOString();
  const positions=['PT','DF','DF','DF','MC','MC','MC','MC','MC','DL','DL','DF'];
  const players=positions.map((position,i)=>({id:String(i+1),name:'Jugador '+(i+1),position,
    club:'Villarreal',value:1000000,ownerId:i<11?'owner':null,clause:null}));
  const people=players.map(p=>({id:'p'+p.id,misterId:p.id,clubId:'villarreal'}));
  const forecasts=[{team:'villarreal',home:'osasuna',away:'villarreal',season:'2026-27',matchday:17,
    kickoff_at:'2026-12-19T17:30Z',status:'published',players:people.slice(0,11).map(p=>({id:p.id,probability:90})),
    candidates:[{id:people[11].id,probability:90}]}];
  const scoring={season:'2026-27',at:initial,cards:Object.fromEntries(players.map(p=>
    [p.id,'1:7s:1490,2:5s:2,3:6s:48,4:8s:6,5:1b:4,6:5s:13']))};
  const participant={id:2,name:'Azul'};
  const managers=[{id:'owner',participantId:2,name:participant.name}];
  const readRows=async()=>[{participant_name:'Azul',matchday:14,lineup:positions.slice(0,11).map(position=>({position}))}];
  let poll,checks=0,stamp=initial,fail=false;
  const timeout=global.setTimeout;
  t.mock.method(global,'setTimeout',(fn,ms,...args)=>{
    if(ms===120000){poll=fn;return;}
    return timeout(fn,ms,...args);
  });
  t.mock.method(global,'fetch',async url=>{
    const probe=url.pathname.endsWith('mister_market_public');
    if(probe)checks++;
    return {ok:true,json:async()=>probe?rows(now):url.pathname.endsWith('forecast_season_public')?forecasts:[]};
  });
  start(panel,{visit,config,verify:()=>true,participant,
    market:{read:async()=>{if(fail)throw Error('offline');return {players,managers,season:'2026-27',capturedAt:stamp};}},
    points:{readRows,snapshot:()=>({model:{playersByMisterId:new Map()}})},
    readSports:async()=>({scoring,calendar:[]}),catalog:()=>({players:people,clubsById:new Map()})});
  const find=s=>panel.querySelector(s),cash=()=>find('[data-mi=cash]');
  await t.waitFor(()=>assert.equal(panel.dataset.mode,'captains'));
  find('[data-view=transfers]').click();
  await poll();assert.equal(checks,0);
  cash().value='1,25';cash().dispatchEvent(new w.Event('input',{bubbles:true}));
  find('[data-mi=run]').click();
  const ready=()=>t.waitFor(()=>assert.ok(find('.mir-feature'),find('[data-mi=status]')?.textContent),{timeout:5000});
  await ready();
  find('[data-view=team]').click();await poll();assert.equal(checks,0);
  find('[data-view=transfers]').click();
  const old=cash();fail=true;
  await poll();
  assert.equal(checks,1);assert.equal(cash(),old);assert.ok(find('.mir-feature'));
  assert.match(find('[data-mi=status]').textContent,/captura anterior/);
  fail=false;stamp=latest;await poll();await ready();
  assert.equal(checks,2);assert.notEqual(cash(),old);assert.equal(cash().value,'1,25');
  const updated=cash();
  find('[data-act=refresh]').click();
  await t.waitFor(()=>assert.ok(!updated.isConnected));
  await ready();assert.equal(cash().value,'1,25');
  assert.equal(w.sessionStorage.length+w.localStorage.length,0);
  visit.abort();await poll();assert.equal(checks,2);assert.equal(panel.innerHTML,'');
});
