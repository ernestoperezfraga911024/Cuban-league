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
  assert.equal(own.players.find(p=>p.own).ownerId,'4776132');assert.equal(own.shapes.size,0);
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
  t.mock.method(global,'fetch',async url=>{requests++;assert.match(url.pathname,/forecast_/);return {ok:true,json:async()=>[]};});
  const el=w.document.querySelector('#panel'),find=s=>el.querySelector(s);
  const unexpected=()=>{privateCalls++;throw Error('private');};
  start(el,{visit,config,verify:()=>true,participant:a.participant,market:{read:async()=>a.market},
    points:{readRows:async()=>a.rows,snapshot:()=>({model:a.model})},catalog:()=>a.catalog,
    readPrivate:unexpected,reportTools:{currentReports:unexpected},
    readSports:async()=>({scoring:a.scoring,calendar:[],reports:[{reason:'secret'}],balance:3450000,
      observedAt:a.market.capturedAt,marketAt:a.market.capturedAt,status:'ok'})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(find('.dd-odds'));assert.ok(!find('.dd-brief,[data-act=auto],[data-area=brief]'));
  assert.doesNotMatch(el.textContent,/secret|Usar saldo de Mister|\bIA\b/);
  find('[data-view=deals]').click();
  const balance=find('[data-field=balance]');assert.equal(balance.value,'');
  balance.value='7,2354';balance.dispatchEvent(new w.Event('input',{bubbles:true}));
  find('[data-view=free]').click();find('[data-view=team]').click();
  assert.equal(el.querySelectorAll('.dd-starter').length,11);
  assert.equal(privateCalls,0);assert.equal(requests,3);
  assert.equal(w.localStorage.length+w.sessionStorage.length,0);
  visit.abort();assert.equal(el.innerHTML,'');
});
