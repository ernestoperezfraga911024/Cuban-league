'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {prepare,analyze,shortlist,budget}=require('../director/core.mjs');
const {upcoming}=require('../director/round.mjs');
const {sports,mount}=require('../director/league.mjs');
const {start}=require('../director/panel.mjs');
const {pitch,playerReport}=require('../director/pitch.mjs');
const {simulate}=require('../director/simulate.mjs');

const config={url:'https://example.test',publishableKey:'public'};
const now=Date.parse('2026-12-16T14:00Z');
function showMarket(el,source){
  const find=s=>el.querySelector(s);
  assert.equal(find('[data-view=transfers]').textContent,'Mercado');
  assert.equal(find('[data-view=free],[data-view=deals]'),null);
  assert.equal(el.querySelectorAll('.dd-tabs [data-view]').length,5);
  assert.equal(find('[data-view=clauses]').textContent,'Cláusulas');
  find('[data-view=transfers]').click();
  assert.equal(find('[data-area=transfers]').hidden,false);
  assert.equal(find('[data-mi=within]').checked,true);
  const select=find('[data-mi=source]');
  find('[data-mi=catalog]').open=true;
  select.value=source;
  select.dispatchEvent(new el.ownerDocument.defaultView.Event('change',{bubbles:true}));
  assert.equal(select.value,source);
}
function input(){
  const participant={id:2,name:'Azul'};
  const managers=[{id:'owner',participantId:2,name:'Azul'},{id:'4776132',participantId:1,name:'Ernesto'},
    {id:'other',participantId:3,name:'Verde'},{id:'gone',participantId:20,name:'Retirado'}];
  const roles=['PT','DF','DF','DF','MC','MC','MC','MC','MC','DL','DL'];
  const players=[...roles,'DF','DF','DF','DF'].map((position,i)=>({
    id:String(i+1),name:'Jugador '+(i+1),club:'Villarreal',position,clause:1200000,value:1000000,
    ownerId:i<11?'owner':[null,'4776132','gone','other'][i-11]}));
  const entries=players.map(p=>({id:'p'+p.id,misterId:p.id,clubId:'villarreal'}));
  const catalog={players:entries,clubsById:new Map([['osasuna',{name:'Osasuna'}]])};
  const round=upcoming([],now);
  entries.forEach(p=>round.clubs.get('villarreal').odds.set(p.id,90));
  const market={managers,players,season:'2026-27',capturedAt:new Date(now).toISOString()};
  const scoring={season:market.season,at:market.capturedAt,
    cards:Object.fromEntries(players.map(p=>[p.id,'1:7s:1490,2:5s:2,3:6s:48,4:8s:6']))};
  const rows=[{participant_name:'Verde',matchday:14,lineup:roles.map(position=>({position}))}];
  return {participant,market,rows,model:{playersByMisterId:new Map()},scoring,round,catalog,now};
}

test('el dueño se resuelve por ID y nombre, sin asumir la plantilla del administrador',()=>{
  const a=input(),result=analyze(prepare(a));
  assert.equal(result.xi.formation,'3-5-2');assert.equal(result.xi.lineup.length,11);
  assert.ok(result.xi.lineup.every(p=>p.ownerId==='owner'));
  assert.ok(result.captains.every(p=>p.own));
  assert.equal(simulate(result).length,11);
  assert.deepEqual(new Set(result.deals.map(p=>p.ownerId)),new Set(['4776132','other',null]));
  assert.ok(!result.players.some(p=>p.ownerId==='gone'));
  const own=prepare({...a,participant:undefined});
  assert.equal(own.players.find(p=>p.own).ownerId,'4776132');assert.deepEqual([...own.shapes],[...result.shapes]);
  assert.ok(own.shapes.has('3-5-2'));
  for(const peer of [null,{id:1,name:'Ernesto'},{id:20,name:'Retirado'},{id:2,name:'Otro'},
    {id:3,name:'Verde',active:false},{id:'2',name:'Azul'}]){
    assert.throws(()=>prepare({...a,participant:peer}),/participant|owner/);
  }
  a.market.managers.push({...a.market.managers[0],id:'second'});
  assert.throws(()=>prepare(a),/owner_mismatch/);
});

test('una baja real muestra la plaza vacante y ordena fichajes que completan el once sin inventar ganancias',()=>{
  const a=input();a.market.players[2].ownerId=null;
  const result=analyze(prepare(a));
  assert.equal(result.xi,null);
  assert.deepEqual(result.draft.gaps,['DF']);assert.equal(result.draft.lineup.length,10);
  const shortlistFree=shortlist(result,budget(2000000,0,0),true,now);
  assert.equal(shortlistFree.pick,null);assert.equal(shortlistFree.list[0].completes,true);
  assert.ok(result.deals.every(p=>p.gain===null));
  const escape=x=>String(x),portrait=()=>'',state=()=>'',match=()=>'',millions=()=>'',limits=()=>'';
  const dom=new JSDOM(pitch(result,{escape,portrait,state}));
  assert.equal(dom.window.document.querySelectorAll('.dd-starter').length,10);
  assert.equal(dom.window.document.querySelector('.dd-open-slot').textContent,'+Falta DF');
  assert.match(playerReport(result,result.draft.captain,null,{escape,portrait,match,limits,millions}),/Completa el once/);
  dom.window.close();
});

test('los perfiles sin selección y las bajas no montan el director común',()=>{
  for(const [id,selected] of [[1,true],[2,false],[20,true],[null,true]]){
    const visit=new AbortController();
    mount({host:{isConnected:true},participant:{id,name:'Azul'},visit,selected:()=>selected});
    assert.equal(visit.signal.aborted,true);
  }
});

test('la petición deportiva es común, sin credenciales ni identificadores de participante',async t=>{
  const {scoring}=input();
  let response=[{scoring,calendar:[],balance:12500000,reports:['private'],owner_id:'hidden'}];
  t.mock.method(global,'fetch',async(url,options)=>{
    assert.equal(url.pathname,'/rest/v1/director_league_sports');
    assert.equal(url.searchParams.get('select'),'scoring,calendar,venues,venueAt:venue_at');
    assert.doesNotMatch(url.href,/participant|manager|budget|owner|balance/);
    assert.equal(options.credentials,'omit');
    assert.deepEqual(options.headers,{apikey:'public'});
    assert.equal(options.body,undefined);assert.equal(options.method,undefined);
    return {ok:true,json:async()=>response};
  });
  const read=()=>sports(config,new AbortController().signal);
  assert.doesNotMatch(JSON.stringify(await read()),/balance|private|hidden/);
  response=[];await assert.rejects(read(),/sports_missing/);
});

test('modo de liga ignora informes y saldo hasta con datos inesperados, no transmite la simulación',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'}),w=dom.window;
  const visit=new w.AbortController(),original=global.document;
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  let requests=0,privateCalls=0;
  t.mock.method(global,'fetch',async url=>{requests++;assert.match(url.pathname,/forecast_|\/director_price_days$/);return {ok:true,json:async()=>[]};});
  const el=w.document.querySelector('#panel'),find=s=>el.querySelector(s);
  const unexpected=()=>{privateCalls++;throw Error('private');};
  start(el,{visit,config,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readPrivate:unexpected,reportTools:{currentReports:unexpected},
    readSports:async()=>({scoring:a.scoring,calendar:[],reports:[{reason:'secret'}],balance:3450000,
      observedAt:a.market.capturedAt,marketAt:a.market.capturedAt,status:'ok'})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(find('.dd-odds'));assert.ok(!find('.dd-brief,[data-act=auto],[data-area=brief]'));
  assert.equal(find('[data-view=transfers]').textContent,'Mercado');
  assert.ok(find('[data-area=transfers]').hidden);
  assert.ok(!find('[data-mi=cash]'));
  assert.doesNotMatch(el.textContent,/secret|Usar saldo de Mister|\bIA\b/);
  showMarket(el,'clause');
  assert.ok(!find('[data-act=auto]'));
  assert.ok(!find('[data-mi=clauses]'));
  assert.doesNotMatch(el.textContent,/secret|Usar saldo de Mister/);
  const balance=find('[data-field=balance]');assert.equal(balance.value,'');
  balance.value='7,2354';balance.dispatchEvent(new w.Event('input',{bubbles:true}));
  const matches=()=>[...el.querySelectorAll('[data-mi=players] .dd-row > summary')].map(row=>row.textContent);
  assert.equal(matches().length,2);
  assert.match(matches().join(' '),/Jugador 13/);
  assert.match(matches().join(' '),/Jugador 15/);
  showMarket(el,'free');
  assert.equal(matches().length,1);
  assert.match(matches()[0],/Jugador 12/);
  find('[data-view=clauses]').click();
  const clauses=find('[data-area=clauses]');
  await t.waitFor(()=>assert.match(clauses.textContent,/Mis cláusulas/));
  assert.equal(clauses.hidden,false);
  assert.equal(find('[data-area=transfers]').hidden,true);
  assert.equal(find('[data-view=clauses]').getAttribute('aria-pressed'),'true');
  assert.equal(find('[data-area=transfers] .cw-watch'),null);
  assert.doesNotMatch(clauses.textContent,/7,2354|secret|saldo|3450000/i);
  find('[data-view=transfers]').click();
  assert.equal(clauses.hidden,true);
  assert.equal(find('[data-mi=cash]').value,'7,2354');
  assert.equal(find('[data-mi=source]').value,'free');
  find('[data-view=team]').click();
  assert.equal(el.querySelectorAll('.dd-starter').length,11);
  assert.equal(privateCalls,0);assert.equal(requests,4);
  assert.equal(w.localStorage.length+w.sessionStorage.length,0);
  visit.abort();assert.equal(el.innerHTML,'');
});

test('Mercado usa la plantilla del participante y un presupuesto temporal sin consultar datos privados',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'}),w=dom.window;
  const original=global.document,controller=global.AbortController;
  global.document=w.document;global.AbortController=w.AbortController;
  let visit,requests=0;
  t.after(()=>{visit?.abort();global.document=original;global.AbortController=controller;w.close();});
  t.mock.method(Date,'now',()=>now);
  // La plantilla necesita un defensa. El jugador 12 está libre y el 13 es de Ernesto.
  a.market.players[1].ownerId='other';
  for(const p of a.market.players)a.scoring.cards[p.id]+=',5:1b:4,6:5s:13';
  const starters=a.catalog.players.slice(0,12).filter(p=>p.misterId!=='2');
  const forecasts=[{team:'villarreal',home:'osasuna',away:'villarreal',season:'2026-27',matchday:17,
    kickoff_at:'2026-12-19T17:30Z',status:'published',players:starters.map(p=>({id:p.id,probability:90}))}];
  t.mock.method(global,'fetch',async url=>{
    requests++;
    assert.match(url.pathname,/forecast_|\/director_price_days$/);
    return {ok:true,json:async()=>url.pathname.endsWith('forecast_season_public')?forecasts:[]};
  });
  const el=w.document.querySelector('#panel'),find=s=>el.querySelector(s);
  const open=async(initialTab)=>{
    visit=new w.AbortController();
    start(el,{visit,config,initialTab,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
      points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
      readSports:async()=>({scoring:a.scoring,calendar:[]})});
    await t.waitFor(()=>assert.equal(el.dataset.mode,initialTab||'captains'),{timeout:5000});
    if(initialTab==='clauses'){
      await t.waitFor(()=>assert.ok(find('[data-area=clauses] .cw-target')));
      assert.equal(find('[data-mi=cash]'),null);
      assert.match(find('.cw-body').textContent,/Comparación parcial de 10 puestos/);
    }
    showMarket(el,'free');
    assert.ok(find('[data-mi=run]'),find('[data-area=transfers]').textContent);
    assert.equal(find('[data-mi=cash]').value,'');
    assert.equal(find('[data-mi=available]').textContent,'0 M');
  };
  await open();
  const own=a.market.players.filter(p=>p.ownerId==='owner').map(p=>p.id);
  assert.deepEqual([...find('[data-mi=leaving]').options].slice(1).map(o=>o.value),own);
  assert.equal(el.querySelectorAll('[data-keep]').length,own.length);
  assert.ok(!find('[data-area=brief],[data-act=auto]'));
  find('[data-mi=cash]').value='1,5';
  find('[data-mi=cash]').dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(find('[data-mi=horizon]').value,'5');
  assert.equal(el.querySelectorAll('[data-mi=players] .mi-player').length,1);
  assert.ok(find('[data-pin="12"]'));
  find('[data-mi=sales]').open=true;
  find('[data-keep]').click();
  find('[data-mi=run]').click();
  await t.waitFor(()=>assert.ok(!find('[data-mi=run]').disabled&&find('[data-mi=out]').hasChildNodes(),
    find('[data-mi=status]').textContent),{timeout:5000});
  assert.equal(find('.mir-feature .mir-sign b').textContent,'Jugador 12');
  assert.equal(find('[data-mir-week]').options.length,5);
  assert.match(find('[data-mi=out]').textContent,/J17–J21/);
  assert.match(find('[data-mi=out]').textContent,/5 de 5 jornadas/);
  assert.match(find('.mir-balance').textContent,/0,50 M/);
  assert.doesNotMatch(find('[data-mi=out]').textContent,/Jugador 13|NaN|undefined/);
  find('[data-view=clauses]').click();
  await t.waitFor(()=>assert.ok(find('.cw-target')));
  assert.match(find('.cw-body').textContent,/Recomendación/);
  assert.doesNotMatch(find('.cw-body').textContent,/saldo|NaN|undefined/i);
  find('[data-view=team]').click();
  assert.ok(find('[data-area=transfers]').hidden);
  find('[data-view=transfers]').click();
  assert.equal(find('[data-mi=cash]').value,'1,5');
  assert.equal(find('[data-mi=source]').value,'free');
  assert.ok(find('[data-keep]').checked);
  assert.equal(find('.mir-feature .mir-sign b').textContent,'Jugador 12');
  assert.equal(requests,4);
  assert.equal(w.localStorage.length+w.sessionStorage.length,0);
  visit.abort();assert.equal(el.innerHTML,'');
  await open('clauses');
  assert.ok(!find('[data-keep]').checked);
  assert.equal(find('[data-mi=out]').textContent,'');
});

test('el consejo, la pizarra y el duelo reutilizan el mismo once y preservan el simulador',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>'),w=dom.window;
  const visit=new w.AbortController(),original=global.document;
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  let requests=0,reads=0;
  const forecasts=[...a.round.clubs].map(([team,f])=>({
    team,home:f.home?team:f.opponent,away:f.home?f.opponent:team,season:'2026-27',
    matchday:17,kickoff_at:'2026-12-19T13:00Z',status:'published',
    players:a.catalog.players.slice(0,11).map((p,i)=>({id:p.id,probability:i?85:93}))
  }));
  t.mock.method(global,'fetch',async url=>{
    requests++;
    return {ok:true,json:async()=>url.pathname.endsWith('forecast_season_public')?forecasts:[]};
  });
  for(const p of a.catalog.players){
    p.photo='catalog/faces/'+p.id+'.webp';
    p.crest='catalog/crests/villarreal.webp';
  }
  a.market.players[1].name='<img src=x onerror=alert(1)>';
  const host=w.document.querySelector('#panel'),find=s=>host.querySelector(s);
  start(host,{visit,config,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readSports:async()=>{reads++;return {scoring:a.scoring,calendar:[]};}});
  await new Promise(resolve=>setImmediate(resolve));
  const name=find('.dd-identity strong').textContent;
  const hero=find('.dd-totals').textContent;
  assert.ok(find('.dd-identity .dd-kit img[src^="catalog/faces/"]'));
  assert.ok(find('.dd-identity .dd-badge'));
  assert.ok(find('.dd-form .dd-bars'));
  assert.ok(find('.dd-odds .dd-grid'));
  assert.ok(!find('[onerror]'));
  const price=find('[data-field=value]');
  price.value='8,25';
  find('.dd-alternative').click();
  assert.equal(host.dataset.mode,'duel');
  assert.equal(find('.dd-contenders strong').textContent,name);
  assert.equal(host.querySelectorAll('.dd-measure').length,5);
  assert.equal(find('.dd-trials').textContent,'10.000 simulaciones');
  assert.equal(host.querySelectorAll('.dd-odds .dd-grid>div').length,12);
  find('[data-act=change-pair]').click();
  for(const side of [0,1]){
    const select=find('[data-side="'+side+'"]');
    const other=find('[data-side="'+(1-side)+'"]');
    assert.equal(select.options[other.selectedIndex].disabled,true);
    select.selectedIndex=side+2;
    const next=select.options[select.selectedIndex].textContent;
    select.dispatchEvent(new w.Event('change',{bubbles:true}));
    assert.equal(host.querySelectorAll('.dd-contenders strong')[side].textContent,next);
    assert.equal(find('#dd-pickers').hidden,false);
  }
  assert.ok(!find('[onerror]'));
  find('[data-act=advice]').click();
  assert.equal(find('.dd-identity strong').textContent,name);
  assert.equal(find('.dd-totals').textContent,hero);
  find('[data-view=team]').click();
  assert.equal(host.querySelectorAll('.dd-starter').length,11);
  assert.equal(find('.dd-skipper .dd-surname').textContent,name);
  find('[data-act=compare]').click();
  assert.equal(find('.dd-contenders strong').textContent,name);
  assert.equal(find('[data-field=value]'),price);
  assert.equal(price.value,'8,25');
  assert.equal(reads,1);assert.equal(requests,4);
  assert.ok(!find('[data-area=brief]'));
});

test('sin pronóstico publicado o sin simulaciones no inventa porcentajes ni contrincantes',()=>{
  const {captainCard,duelView,compareLink,pairFor}=require('../director/views.mjs');
  const {historyBars}=require('../director/insights.mjs');
  const p={id:'5',name:'Cinco',club:'Azul',extra:3,mult:2,base:3,probability:null,starts:3,games:4};
  const q={...p,id:'6',name:'Seis'};
  const helpers={escape:v=>v,portrait:()=>'',match:()=>''};
  assert.equal(compareLink(1),'');
  const html=captainCard(p,null,false,false,helpers);
  assert.match(html,/Capitán provisional/);assert.match(html,/3\/4 de inicio/);
  assert.doesNotMatch(html,/dd-alternative|undefined|NaN/);
  const pair=pairFor([q,p],q,['retirado','6']);
  assert.deepEqual(pair,[q,p]);
  const duel=duelView({captains:[p,q],round:{day:17}},q,pair,helpers);
  assert.match(duel,/Sin pronóstico/);
  assert.doesNotMatch(duel,/simulaciones|undefined|NaN|data-act="change-pair"/);
  const bars=historyBars([{day:1,base:null},{day:2,base:0},{day:3,base:-1}]);
  assert.match(bars,/empty/);assert.match(bars,/<b>0<\/b>/);assert.match(bars,/minus/);
});

test('el estilo se comparte entre vistas, se recuerda por jornada y no cambia el mercado ni las peticiones',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'}),w=dom.window;
  const original=global.document;
  global.document=w.document;
  let visit,requests=0;
  t.after(()=>{visit?.abort();global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'fetch',async()=>{requests++;return {ok:true,json:async()=>[]};});
  const el=w.document.querySelector('#panel'),find=s=>el.querySelector(s);
  const selected=()=>find('[data-style][aria-pressed=true]').dataset.style;
  const open=async()=>{
    visit?.abort();
    visit=new w.AbortController();
    start(el,{visit,config,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
      points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
      readSports:async()=>({scoring:a.scoring,calendar:[]})});
    await new Promise(resolve=>setImmediate(resolve));
  };
  await open();
  assert.equal(selected(),'balanced');
  assert.deepEqual([...el.querySelectorAll('[data-style]')].map(b=>b.textContent),['Conservador','Equilibrado','Agresivo']);
  const initial=find('.dd-pick').textContent;
  find('[data-style=safe]').click();
  assert.match(find('.dd-tip').textContent,/más difíciles/);
  find('[data-view=team]').click();
  assert.equal(selected(),'safe');
  find('[data-act=compare]').click();
  find('[data-style=bold]').click();
  assert.equal(selected(),'bold');
  assert.match(find('.dd-tip').textContent,/más favorables/);
  showMarket(el,'free');
  assert.ok(find('[data-area=coach]').hidden);
  find('[data-view=captains]').click();
  assert.equal(selected(),'bold');
  assert.equal(requests,4);
  assert.equal(w.localStorage.length,1);
  const key=w.localStorage.key(0);
  assert.equal(w.localStorage.getItem(key),'17:bold');
  await open();
  assert.equal(selected(),'bold');
  find('[data-style=balanced]').click();
  assert.equal(find('.dd-pick').textContent,initial);
  w.localStorage.setItem(key,'16:bold');
  await open();
  assert.equal(selected(),'balanced');
  assert.equal(w.localStorage.length,1);
  Object.defineProperty(w,'localStorage',{get(){throw new Error('disabled');}});
  await open();
  find('[data-style=safe]').click();
  assert.equal(selected(),'safe');
});

test('Ernesto mantiene la IA común y descarta informes privados incluso al simular y restaurar',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'}),w=dom.window;
  const doc=global.document,visit=new w.AbortController();
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=doc;w.close();});
  const kickoff=a.round.start,at=kickoff-47*3600000,stamp=new Date(at).toISOString();
  t.mock.method(Date,'now',()=>at);
  a.market.capturedAt=a.scoring.at=stamp;
  a.market.players.forEach(p=>{p.ownerId=p.ownerId==='owner'?'4776132':null;});
  a.participant=undefined;
  a.rows[0].participant_name='Ernesto';
  const forecasts=[...a.round.clubs].map(([team,f])=>({
    team,home:f.home?team:f.opponent,away:f.home?f.opponent:team,season:'2026-27',matchday:17,
    kickoff_at:new Date(kickoff).toISOString(),status:'published',
    players:a.catalog.players.slice(0,11).map(p=>({id:p.id,probability:90}))
  }));
  t.mock.method(global,'fetch',async url=>({ok:true,json:async()=>url.pathname.endsWith('forecast_season_public')?forecasts:[]}));
  const tools=require('../director/brief.mjs');
  const initial=analyze(prepare({...a,now:at}));
  const model=tools.snapshot(initial.xi);
  const report={version:'director-v1',day:17,kickoff:new Date(kickoff).toISOString(),stage:48,marketAt:stamp,
    createdAt:stamp,status:'complete',reason:'Prueba privada',risk:'Prueba',model,pick:{...model,captain:model.alt}};
  const before=JSON.stringify(report);
  const {signature}=require('../director/daily.mjs');
  const common=initial.own.find(p=>p.eligible&&p.id!==model.captain&&p.id!==model.alt).id;
  const daily={day:17,kickoff:report.kickoff,market_at:stamp,created_at:stamp,
    reports:Array.from({length:19},(_,i)=>({id:i+1,exclude:[],captain:common,sources:['https://example.org/'],
      reason:'Revisión común '+(i+1),risk:'Rotación',signature:signature(initial)}))};
  const el=w.document.querySelector('#panel'),find=s=>el.querySelector(s);
  const clean=()=>{
    assert.equal(find('[data-area=brief],[data-text=report],[data-area=report]'),null);
    assert.doesNotMatch(el.textContent,/Informe exclusivo|Previa ·|Prueba privada/);
  };
  start(el,{visit,config,verify:()=>true,market:{read:async()=>a.market},reportTools:tools,
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readUpdates:async()=>({daily}),readPrivate:async()=>({scoring:a.scoring,calendar:[],
      reports:[report,{...report,stage:25,reason:'Informe exclusivo'}]})});
  await new Promise(resolve=>setImmediate(resolve));
  clean();
  assert.match(el.textContent,/Revisión común 1/);
  assert.equal(find('[data-view=transfers]').textContent,'Mercado');
  assert.equal(find('.dd-identity strong').textContent,'Jugador '+common);
  find('[data-style=bold]').click();clean();
  // Bold compares with the mathematical baseline, as it does on the other profiles.
  assert.equal(find('[data-text=difference]').textContent,'Misma elección que en Equilibrado.');
  assert.equal(find('.dd-identity strong').textContent,'Jugador '+model.captain);
  find('[data-field=value]').value='12';
  find('[data-act=apply]').click();clean();
  assert.equal(find('[data-style=bold]').getAttribute('aria-pressed'),'true');
  find('[data-act=restore]').click();
  find('[data-style=balanced]').click();clean();
  assert.equal(find('.dd-identity strong').textContent,'Jugador '+common);
  find('[data-view=team]').click();clean();
  assert.equal(el.querySelectorAll('.dd-armband').length,1);
  showMarket(el,'clause');clean();
  assert.ok(find('[data-act=auto]'));
  assert.equal(find('[data-mi=clauses]'),null);
  find('[data-view=clauses]').click();
  await t.waitFor(()=>assert.match(find('[data-area=clauses]').textContent,/Cómo se calcula|Pulsa Actualizar para volver/));
  assert.equal(find('[data-area=transfers]').hidden,true);
  assert.equal(find('[data-area=tools]').hidden,true);
  find('[data-view=captains]').click();
  assert.equal(find('[data-area=clauses]').hidden,true);
  assert.equal(find('[data-area=tools]').hidden,false);
  assert.equal(JSON.stringify(report),before);
});

test('el sancionado prevalece sobre salud y pronóstico, queda fuera sin IA y aparece en el perfil',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'}),w=dom.window;
  const visit=new w.AbortController(),original=global.document;
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  const ban={season:'2026-27',matchday:17,team:'villarreal',player_id:'p1',status:'suspended',reason:'Roja directa'};
  const bans={season:ban.season,day:17,at:new Date(now).toISOString(),rows:[ban],unmatched:[]};
  const r=analyze(prepare({...a,health:[ban,{...ban,status:'available'}]}));
  assert.equal(r.own[0].chance,0);assert.equal(r.own[0].base,0);assert.equal(r.own[0].eligible,false);
  assert.deepEqual(r.draft.gaps,['PT']);assert.equal(r.draft.lineup.length,10);
  assert.ok(analyze(prepare({...a,health:[{...ban,matchday:16}]})).xi);
  t.mock.method(global,'fetch',async()=>({ok:true,json:async()=>[]}));
  const el=w.document.querySelector('#panel');
  start(el,{visit,config,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readSports:async()=>({scoring:a.scoring,calendar:[]}),readUpdates:async()=>({bans,daily:null})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(el.textContent,/Jugador 1 · Sancionado · J17 · Roja directa/);
  el.querySelector('[data-view=team]').click();
  assert.equal(el.querySelectorAll('.dd-starter').length,10);
  assert.match(el.textContent,/Falta PT/);
  assert.match(el.textContent,/Sancionados · J17/);
});
test('la revisión pública respeta capitán elegible y vuelve al once base al cambiar la plantilla',()=>{
  const {signature,dailyReview}=require('../director/daily.mjs');
  const a=input(),r=analyze(prepare(a)),alt=r.captains.find(p=>p!==r.xi.captain);
  const reports=Array.from({length:19},(_,i)=>({id:i+1,signature:signature(r),reason:'Titular consolidado',
    risk:'Riesgo de rotaciones',sources:['https://example.org/'],captain:alt.id,exclude:[]}));
  const batch={day:17,kickoff:new Date(r.round.start).toISOString(),market_at:a.market.capturedAt,created_at:a.market.capturedAt,reports};
  assert.equal(dailyReview(r,batch,now).applied.xi.captain,alt);
  assert.equal(dailyReview(analyze(prepare(a),new Map([[alt.id,5e6]])),batch,now).applied,null);
  const banned={team:alt.team,season:'2026-27',matchday:17,player_id:alt.person.id,status:'suspended'};
  const changed=analyze(prepare({...a,health:[banned]}));
  assert.equal(dailyReview(changed,batch,now).applied,null);
  assert.ok(!changed.captains.some(x=>x.id===alt.id));
});

test('cada participante puede abrir Aciertos y errores sin pedir informes privados ni inventar jornadas',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'}),w=dom.window;
  const visit=new w.AbortController(),original=global.document;
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'fetch',async url=>{assert.match(url.pathname,/forecast_|\/director_price_days$/);return {ok:true,json:async()=>[]};});
  const el=w.document.querySelector('#panel');
  start(el,{visit,config,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readSports:async()=>({scoring:a.scoring,calendar:[]}),readChallenge:()=>assert.fail('private call')});
  await new Promise(resolve=>setImmediate(resolve));
  const fold=el.querySelector('[data-area=record]');
  const ready=new Promise(resolve=>fold.addEventListener('toggle',resolve,{once:true}));
  fold.open=true;await ready;
  await t.waitFor(()=>assert.match(fold.textContent,/Desde la J17/),{timeout:5000});
  assert.match(fold.textContent,/Aciertos y errores/);
  assert.doesNotMatch(fold.textContent,/0 %/);
  el.querySelector('[data-view=team]').click();
  assert.ok(fold.open&&fold.isConnected);
});

test('el indicador permanece al cambiar de pestaña y se actualiza a las 11 sin vaciar el saldo manual',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/',pretendToBeVisual:true}),w=dom.window;
  const visit=new w.AbortController(),original=global.document;
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=original;w.close();});
  let clock=now;
  t.mock.method(Date,'now',()=>clock);
  const el=w.document.querySelector('#panel'),find=s=>el.querySelector(s);
  let published=false;
  const batch={day:17,kickoff:new Date(a.round.start).toISOString(),market_at:a.market.capturedAt,created_at:new Date(now+7200000).toISOString(),
    reports:Array.from({length:19},(_,i)=>({id:i+1,reason:'Perfil '+(i+1),risk:'Sin novedades',sources:[],exclude:[],captain:null}))};
  t.mock.method(global,'fetch',async url=>({ok:true,json:async()=>url.pathname.endsWith('director_daily')&&published?[batch]:[]}));
  const check= start(el,{visit,config,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readSports:async()=>({scoring:a.scoring,calendar:[]}),readUpdates:async()=>({daily:null,bans:null})});
  await new Promise(resolve=>setImmediate(resolve));
  const status=find('[data-area=daily]');
  assert.ok(!status.hidden);assert.match(status.textContent,/IA programada/);
  assert.match(status.textContent,/16 dic.*11:00/);
  showMarket(el,'clause');
  const money=find('[data-field=balance]');money.value='8,3';money.dispatchEvent(new w.Event('input',{bubbles:true}));
  published=true;clock=now+7200000;await check();
  assert.equal(find('[data-mi=cash]'),money);
  assert.equal(money.value,'8,3');
  assert.equal(status.dataset.tone,'ok');
  assert.match(status.textContent,/Sin cambios/);
  find('[data-view=team]').click();
  assert.ok(status.isConnected&&!status.hidden);
  assert.match(el.textContent,/Perfil 2/);
  assert.doesNotMatch(el.textContent,/Perfil 9/);
});

test('el panel diferencia el informe original del once vigente y del capitán revisado',async t=>{
  const {signature,decisionBasis}=require('../director/daily.mjs');
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'}),w=dom.window;
  const visit=new w.AbortController(),original=global.document;
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  a.market.players[11].ownerId='owner';
  a.market.players[12].ownerId='owner';
  for(const id of ['12','13'])a.scoring.cards[id]='1:3s:1490,2:2b:2,3:1s:48,4:x:6';
  const row={team:'villarreal',home:'osasuna',away:'villarreal',season:'2026-27',matchday:17,
    kickoff_at:'2026-12-19T17:30Z',status:'published',players:a.catalog.players.slice(0,11).map(p=>({id:p.id,probability:90})),
    candidates:[{id:'p12',probability:35},{id:'p13',probability:29}]};
  const r=analyze(prepare({...a,round:upcoming([row],now)}));
  const e={exclude:['2'],include:['12'],captain:'1',sources:['https://example.org/'],signature:signature(r),
    reason:'Prueba de relevo del defensa',risk:'Riesgo de rotación'};
  const daily={day:17,kickoff:new Date(r.round.start).toISOString(),market_at:a.market.capturedAt,created_at:a.market.capturedAt,
    reports:Array.from({length:19},(_,i)=>({...e,id:i+1})),decision_basis:{2:{...decisionBasis(r,e),signature:e.signature}}};
  row.candidates[1].probability=30;
  t.mock.method(global,'fetch',async url=>({ok:true,json:async()=>url.pathname.endsWith('/forecast_season_public')?[row]:[]}));
  const el=w.document.querySelector('#panel');
  start(el,{visit,config,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readSports:async()=>({scoring:a.scoring,calendar:[]}),readUpdates:async()=>({daily,bans:null})});
  await new Promise(resolve=>setImmediate(resolve));
  el.querySelector('[data-view=team]').click();
  const decisions=el.querySelector('[data-area=decisions]');
  assert.ok(!decisions.hidden);
  decisions.querySelector('summary').click();
  const text=decisions.textContent;
  assert.match(text,/IA mantenida/);
  assert.match(text,/Se mantiene a Jugador 12 por Jugador 2/);
  assert.match(text,/Informe original/);
  // The original starter is still rated at 90%. Only the active review rules him out.
  for(const style of ['safe','bold','balanced']){
    el.querySelector('[data-style='+style+']').click();
    const starters=[...el.querySelectorAll('.dd-starter')];
    assert.equal(starters.length,11);
    assert.ok(!starters.some(b=>b.title.startsWith('Jugador 2 ·')),style);
    assert.equal(el.querySelectorAll('.dd-armband').length,1);
    assert.match(el.querySelector('[data-text=decisionState]').textContent,
      style==='balanced'?/IA mantenida/:/Exclusiones aplicadas/);
    assert.match(el.querySelector('[data-area=output]').textContent,/Descartado por la IA/);
  }
  el.querySelector('[data-view=captains]').click();
  assert.ok(decisions.open);
  el.querySelector('[data-view=team]').click();
  assert.equal(el.querySelectorAll('.dd-starter').length,11);
  assert.doesNotMatch(text,/[Ss]olo consulta|undefined|NaN/);
  // Expiration must clear the exclusion on the next render.
  daily.created_at=new Date(now-97*3600000).toISOString();
  el.querySelector('[data-style=safe]').click();
  assert.ok(decisions.hidden);
  assert.ok([...el.querySelectorAll('.dd-starter')].some(b=>b.title.startsWith('Jugador 2 ·')));
});

test('Cláusulas actualiza el riesgo al llegar el once sin borrar la comparación si la consulta falla',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/',pretendToBeVisual:true});
  const w=dom.window,visit=new w.AbortController(),original=global.document;
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  const panel=w.document.querySelector('#panel');
  const timeout=global.setTimeout;
  let check,probes=0,published=false,fail=false;
  t.mock.method(global,'setTimeout',(fn,ms,...args)=>{
    if(ms===120000){check=fn;return;}
    return timeout(fn,ms,...args);
  });
  const row={team:'villarreal',home:'osasuna',away:'villarreal',season:'2026-27',matchday:17,
    kickoff_at:'2026-12-19T17:30Z',status:'published',
    players:a.catalog.players.slice(0,11).map(p=>({id:p.id,probability:90}))};
  const reads=[];
  t.mock.method(global,'fetch',async(url,options)=>{
    const forecast=url.pathname.endsWith('forecast_season_public');
    if(forecast&&url.searchParams.get('select')==='team'){
      probes++;reads.push({url,options});
      if(fail)throw Error('offline');
      return {ok:true,json:async()=>published?[{team:row.team}]:[]};
    }
    return {ok:true,json:async()=>forecast&&published?[row]:[]};
  });
  start(panel,{visit,config,initialTab:'clauses',verify:()=>true,participant:a.participant,
    market:{read:async()=>a.market},points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},
    catalog:()=>a.catalog,readSports:async()=>({scoring:a.scoring,calendar:[]})});
  const find=s=>panel.querySelector(s);
  await t.waitFor(()=>assert.ok(find('.cw-provisional')),{timeout:5000});
  const first=find('.cw-player');
  assert.ok(first);
  fail=true;await check();assert.equal(find('.cw-player'),first);
  fail=false;await check();assert.equal(find('.cw-player'),first);
  assert.equal(probes,2);
  assert.equal(reads[0].options.credentials,'omit');
  assert.equal(reads[0].url.searchParams.get('payload->>matchday'),'eq.17');
  assert.doesNotMatch(reads[0].url.href,/participant|manager|budget|owner|balance/);
  find('[data-view=team]').click();published=true;
  await check();assert.equal(probes,2);
  find('[data-view=clauses]').click();await check();
  assert.equal(probes,3);
  assert.ok(find('.cw-badge'));
  assert.equal(find('.cw-provisional'),null);
  visit.abort();await check();assert.equal(probes,3);
});

test('Oportunidades actualiza precios solo al estar visible y conserva filtros y Mis cláusulas',async t=>{
  const a=input(),dom=new JSDOM('<div id="panel"></div>',{pretendToBeVisual:true});
  const w=dom.window,visit=new w.AbortController(),original=global.document;
  global.document=w.document;
  t.after(()=>{visit.abort();global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  a.market.capturedAt=new Date(now-60000).toISOString();
  for(const id of Object.keys(a.scoring.cards))a.scoring.cards[id]+=',5:6s:4';
  a.market.players[12].clause=600000;
  const fresh=structuredClone(a.market);
  fresh.capturedAt=new Date(now).toISOString();
  fresh.players[12].clause=1500000;
  fresh.players[14].clause=700000;
  const timers=[],timeout=global.setTimeout;
  t.mock.method(global,'setTimeout',(fn,ms,...args)=>{
    if(ms===120000){timers.push(fn);return;}
    return timeout(fn,ms,...args);
  });
  let probes=0,reads=0;
  t.mock.method(global,'fetch',async(url,options)=>{
    let reply=[];
    if(url.pathname.endsWith('mister_market_public')){
      probes++;
      assert.equal(options.credentials,'omit');
      assert.equal(url.searchParams.get('select'),'captured_at');
      assert.doesNotMatch(url.href,/participant|manager|balance/);
      reply=[{captured_at:fresh.capturedAt}];
    }
    return {ok:true,json:async()=>reply};
  });
  const panel=w.document.querySelector('#panel'),find=s=>panel.querySelector(s);
  start(panel,{visit,config,initialTab:'clauses',verify:()=>true,participant:a.participant,
    market:{read:async force=>{reads++;return force?fresh:a.market;}},
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readSports:async()=>({scoring:a.scoring,calendar:[]}),readPrivate:()=>assert.fail('no private reads')});
  await t.waitFor(()=>assert.ok(find('[data-clause=offers]')),{timeout:5000});
  const tick=async()=>{for(const f of timers.splice(0))await f();};
  await tick();assert.equal(probes,0);
  find('[data-clause=offers]').click();
  assert.equal(find('.co-board').hidden,false);
  assert.equal(find('.cw-watch').hidden,true);
  assert.equal(find('.co-card').dataset.offer,'13');
  const scope=find('[data-co=scope]');
  scope.value='rivals';scope.dispatchEvent(new w.Event('change',{bubbles:true}));
  await tick();
  assert.equal(probes,1);assert.equal(reads,2);
  assert.equal(find('[data-co=scope]').value,'rivals');
  assert.equal(find('.co-card').dataset.offer,'15');
  find('[data-clause=risk]').click();
  assert.equal(find('.cw-watch').hidden,false);
  assert.equal(find('.co-board').hidden,true);
  await tick();assert.equal(probes,1);
  visit.abort();await tick();assert.equal(reads,2);
});
