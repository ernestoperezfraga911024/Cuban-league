'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom'),core=require('../market-core.js'),fixture=require('./helpers/market-fixture.cjs');
const {bindManagers}=require('../scripts/mister-market/publication.cjs');
const {prepare}=require('../scripts/mister-market/publication.cjs'),{restoreArchive}=require('../scripts/mister-market/restore-archive.cjs'),{hash}=require('../scripts/mister-market/core.cjs'),{clauseReport}=require('../scripts/mister-market/clause-stats.cjs');
test('Market publication: verified squads, immutable evidence, lossless restore and no cross-source sum',()=>{
 const p=fixture(),s={schemaVersion:1,leagueId:p.leagueId,season:p.season,catalogComplete:true,publicationReady:false,startedAt:'2026-11-15T19:00:00Z',completedAt:p.capturedAt,
  managers:p.managers.map(m=>({id:m.id,name:m.name})),clubs:[{id:'1',name:'Club'}],movements:[],players:p.players.map(x=>({playerId:x.id,name:x.name,position:x.position,clubId:'1',photoUrl:null,marketValue:x.value,clauseValue:x.clause,ownerId:x.ownerId}))};s.snapshotHash=hash(s);
 const ledger={schemaVersion:1,leagueId:p.leagueId,season:p.season,publicationReady:false,completedAt:p.capturedAt,events:[],headEventIds:[]};ledger.ledgerHash=hash(ledger);
 const v={leagueId:p.leagueId,snapshotHash:s.snapshotHash,completedAt:p.capturedAt,teams:p.managers.map(m=>({managerId:m.id,verified:true,playerCount:p.players.filter(x=>x.ownerId===m.id).length})),
  histories:p.players.map(x=>({playerId:x.id,movements:p.history.events.filter(e=>e.playerId===x.id).map(e=>({type:'clause',amount:e.amount,occurredOn:e.date,from:{managerId:e.from,name:'Participante '+e.from},to:{managerId:e.to,name:'Participante '+e.to}}))}))};
 const backup={schemaVersion:1,leagueId:p.leagueId,season:p.season,exportedAt:p.capturedAt,completeSeason:false,captures:[s],verification:v,feedLedger:ledger,clauseStatistics:clauseReport(s,ledger,v)};
 const participants=p.managers.map(m=>({id:m.participantId,name:m.name}));
 const prepared=prepare(backup,participants);assert.equal(prepared.payload.history.events.length,3);assert.equal(prepared.review.visible,false);assert.deepEqual(restoreArchive(prepared.archive),backup);
 assert.throws(()=>restoreArchive({...prepared.archive,rawBytes:1}));assert.throws(()=>restoreArchive({...prepared.archive,compressedBase64:'invalid'}));
 const missing=structuredClone(backup);missing.verification.teams.pop();assert.throws(()=>prepare(missing,participants));
 const later=structuredClone(s);later.startedAt='2026-11-15T20:00:00Z';later.completedAt='2026-11-15T20:01:00Z';delete later.snapshotHash;later.snapshotHash=hash(later);
 const same=structuredClone(backup);same.captures.push(later);assert.equal(prepare(same,participants).payload.snapshotHash,later.snapshotHash);
 later.players[0].marketValue++;delete later.snapshotHash;later.snapshotHash=hash(later);assert.throws(()=>prepare(same,participants),/unverified_market_changes/);
 assert.throws(()=>prepare({...backup,auth:{}},participants),/unexpected_backup_field/);
});
test('Market: exact identities, prices, filters, historical totals and ties',()=>{
 const p=core.validate(fixture());
 assert.equal(core.select(p,{owner:'free'}).length,20);
 assert.equal(core.select(p,{owner:'1'}).length,4);
 assert.equal(core.select(p,{search:'azul',position:'DF'}).length,25);
 assert.equal(core.select(p,{sort:'value'})[0].id,'100');
 assert.equal(core.select(p,{sort:'clause'})[0].id,'80');
 const stats=core.stats(p);assert.equal(stats.reduce((sum,x)=>sum+x.spent,0),11000);assert.equal(stats.reduce((sum,x)=>sum+x.collected,0),11000);
 assert.equal(stats.reduce((sum,x)=>sum+x.made,0),3);assert.equal(stats.reduce((sum,x)=>sum+x.received,0),3);
 assert.deepEqual(core.rank(p,'spent').slice(0,3).map(x=>x.rank),[1,1,3]);
 assert.equal(stats[0].spent,5000);assert.equal(stats[0].collected,1000);
 for(const mutate of [x=>x.players.push(x.players[0]),x=>x.managers[1].participantId=1,x=>x.players[0].ownerId='unknown',x=>x.players[0].value=null,x=>x.players[80].clause=0,x=>x.history.completeSeason=true,x=>x.history.events.push(x.history.events[0]),x=>x.players[0].photo='javascript:alert(1)']){const x=fixture();mutate(x);assert.throws(()=>core.validate(x));}
 assert.deepEqual(bindManagers([{id:'1',name:'Álvaro 🇨🇺'}],[{id:2,name:'Alvaro'}]),[{id:'1',participantId:2,name:'Alvaro'}]);
 assert.throws(()=>bindManagers([{id:'1',name:'Alvaro'}],[{id:1,name:'Álvaro'},{id:2,name:'Alvaro'}]));
 assert.throws(()=>bindManagers([{id:'1',name:'Alvaro Jr'}],[{id:1,name:'Alvaro'}]));
});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Most expensive clauses: top ten by historical amount, shared ranks, unknown dates and repeated players',()=>{
 const p=fixture();p.schemaVersion=2;p.history.source='reconciled';p.history.reconciliation='minimum_confirmed';
 p.history.events=Array.from({length:12},(_,i)=>({reference:'event-'+i,playerId:'1',date:'2026-08-16',from:'1',to:'2',amount:(i+1)*1000}));
 p.history.events[0].amount=100000000;p.history.events[0].date=null;p.history.events[1].amount=12000;
 core.validate(p);const original=JSON.stringify(p),top=core.topClauses(p);
 assert.equal(top.length,10);assert.equal(top[0].reference,'event-0');assert.equal(top[0].date,null);
 assert.deepEqual(top.slice(0,4).map(event=>event.rank),[1,2,2,4]);
 assert.deepEqual(top.map(event=>event.amount),[100000000,12000,12000,11000,10000,9000,8000,7000,6000,5000]);
 assert.equal(new Set(top.map(event=>event.reference)).size,10);assert.equal(top.filter(event=>event.playerId==='1').length,10);
 assert.equal(JSON.stringify(p),original);p.history.events=[];assert.deepEqual(core.topClauses(p),[]);
});
test('Market rivals: incoming direction, all 20, top three by count, alphabetical ties and repeated footballers',()=>{
 const p=fixture();p.schemaVersion=2;p.history.source='reconciled';p.history.reconciliation='minimum_confirmed';
 ['Receptor','Líder','Zeta','Beta','Alfa'].forEach((name,i)=>p.managers[i].name=name);
 p.history.events=[2,2,2,3,3,4,4,5,5].map((to,i)=>({reference:'clause-'+i,playerId:'1',date:i===0?null:'2026-08-16',from:'1',to:String(to),amount:to===3?999999:1000}));
 p.history.events.push({reference:'reverse',playerId:'2',date:'2026-08-17',from:'2',to:'1',amount:9000000});
 core.validate(p);const before=JSON.stringify(p),rows=core.clauseRivals(p),target=rows.find(row=>row.id==='1');
 assert.equal(rows.length,20);assert.equal(target.received,9);assert.equal(target.rivalCount,4);
 assert.deepEqual(target.top.map(row=>[row.name,row.count]),[['Líder',3],['Alfa',2],['Beta',2]]);
 assert.equal(target.top[0].events.length,3);assert.equal(target.top[0].events.at(-1).date,null);
 assert.equal(target.top[0].events.filter(event=>event.playerId==='1').length,3);
 assert.equal(rows.find(row=>row.id==='2').top[0].id,'1');
 assert.deepEqual(rows.find(row=>row.id==='20').top,[]);
 assert.equal(rows.reduce((sum,row)=>sum+row.received,0),core.stats(p).reduce((sum,row)=>sum+row.received,0));
 assert.equal(JSON.stringify(p),before);
});
function setup(fetch,init){
 const dom=new JSDOM('<body data-section="home"><section id="market"><button data-market-action="reload">Actualizar</button><button data-market-view="players"></button><button data-market-view="history"></button><div id="marketBody"></div></section><div id="team"></div></body>',{runScripts:'outside-only',url:'https://league.example/'});
 dom.window.fetch=fetch;dom.window.CUBAN_LEAGUE_SUPABASE={url:'https://db.example',publishableKey:'public-test'};
 init?.(dom.window);
 for(const file of ['market-core.js','market.js'])dom.window.eval(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
 return dom;
}
test('Mercado: every Mister club uses its own catalog crest, even before a player has a profile',async()=>{
 const labels={
  alaves:'Alavés','athletic-club':'Athletic Club','atletico-madrid':'Atlético','fc-barcelona':'Barcelona',
  'real-betis':'Betis','celta-vigo':'Celta','deportivo-la-coruna':'Deportivo da Coruña',elche:'Elche',
  espanyol:'Espanyol',getafe:'Getafe',levante:'Levante',malaga:'Málaga',osasuna:'Osasuna',
  'racing-santander':'Racing de Santander','rayo-vallecano':'Rayo Vallecano','real-madrid':'Real Madrid',
  'real-sociedad':'Real Sociedad',sevilla:'Sevilla',valencia:'Valencia',villarreal:'Villarreal'
 };
 const p=fixture(),{clubs}=require('../catalog/players.json');
 assert.deepEqual(Object.keys(labels).sort(),clubs.map(c=>c.id).sort());
 const cases=clubs.map(c=>[labels[c.id],c.crest]);
 cases.push(['  ATLETICO  ','crests/atletico-madrid.webp'],['FC Barcelona','crests/fc-barcelona.webp'],['Desconocido',null]);
 cases.forEach(([name],i)=>{p.players[99-i].club=name;});
 // Deliberately delay the catalog. A stale player affiliation must not override the market.
 let release;
 const pending=new Promise(resolve=>{release=resolve;});
 const dom=setup(async url=>String(url).includes('players.json')?pending:{ok:true,json:async()=>[{payload:p}]},w=>{
  w.eval(fs.readFileSync(path.join(__dirname,'..','player-catalog.js'),'utf8'));
  w.PLAYER_CATALOG_PROMISE=w.CubanLeaguePlayerCatalog.load().then(c=>w.PLAYER_CATALOG=c);
 }),w=dom.window,d=w.document;
 try{
  d.body.dataset.section='market';await tick();
  const row=i=>d.querySelector(`[data-market-player-row="${100-i}"]`);
  row(0).querySelector('button').click();
  release({ok:true,json:async()=>({clubs,players:[
   {id:'old',mister_id:'99',display_name:'Traspasado',club_id:'real-madrid',position:'MC'}
  ]})});
  await w.PLAYER_CATALOG_PROMISE;await tick();
  for(const [i,[name,crest]] of cases.entries()){
   const images=row(i).querySelectorAll('.market-player-visual > .st-club');
   assert.equal(images.length,crest?1:0,name);
   if(crest){
    assert.equal(images[0].getAttribute('src'),'catalog/'+crest,name);
    assert.ok(fs.existsSync(path.join(__dirname,'..','catalog',crest)));
   }
  }
  assert.equal(d.querySelector('.st-focus .st-club').getAttribute('src'),'catalog/'+cases[0][1]);
  d.querySelector('#marketSearch').value='Barcelona';
  d.querySelector('#marketSearch').dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(d.querySelectorAll('[data-market-player-row] .st-club[src="catalog/crests/fc-barcelona.webp"]').length,2);
 }finally{w.close();}
});
test('Most expensive clauses UI: payer/payee logos, safe names, exact prices and refresh from shared history',async()=>{
 const p=fixture();p.schemaVersion=2;p.history.source='reconciled';p.history.reconciliation='minimum_confirmed';
 p.players[1].name='<img src=x onerror=alert(1)>';let reads=0;
 const dom=setup(async()=>{reads++;return {ok:true,json:async()=>[{payload:structuredClone(p)}]};}),w=dom.window,d=w.document;
 w.DATA={participants:[{id:1,shield:'team-01.png'},{id:2,shield:'team-02.png'}]};
 try{
  d.body.dataset.section='market';await tick();await tick();d.querySelector('[data-market-view="history"]').click();
  d.querySelector('[data-market-metric="collected"]').click();d.querySelector('[data-market-history="expensive"]').click();
  assert.equal(d.activeElement.dataset.marketHistory,'expensive');assert.equal(d.querySelectorAll('.market-expensive>li').length,3);
  const first=d.querySelector('.market-expensive>li');assert.equal(first.querySelector('.market-event-player strong').textContent,p.players[1].name);assert.equal(d.querySelector('[onerror]'),null);
  const parties=first.querySelectorAll('.market-expensive-parties>div');assert.equal(parties[0].textContent,'PagóParticipante 1');assert.equal(parties[1].textContent,'CobróParticipante 2');
  assert.equal(parties[0].querySelector('img').getAttribute('src'),'team-01.png');assert.equal(parties[1].querySelector('img').getAttribute('src'),'team-02.png');
  assert.equal(first.querySelector('.market-price-exact').textContent,'5000 €');assert.equal(reads,1);
  p.history.events.push({reference:'new-expensive',playerId:'5',from:'3',to:'4',amount:98765432,date:null});
  d.querySelector('[data-market-action="reload"]').click();await tick();await tick();
  assert.equal(d.querySelector('.market-expensive .market-event-player strong').textContent,'Futbolista 5');assert.match(d.querySelector('.market-expensive>li').textContent,/Fecha no disponible/);
  assert.equal(d.querySelector('.market-expensive .market-price summary').textContent,'98,77 M €');assert.equal(d.querySelector('.market-expensive .market-price-exact').textContent,'98.765.432 €');assert.equal(reads,2);
  d.querySelector('[data-market-history="ranking"]').click();assert.equal(d.querySelector('[data-market-metric="collected"]').getAttribute('aria-pressed'),'true');
  d.querySelector('[data-market-history="expensive"]').click();p.history.events=[];d.querySelector('[data-market-action="reload"]').click();await tick();await tick();
  assert.equal(d.querySelector('.market-expensive'),null);assert.match(d.getElementById('marketBody').textContent,/Todavía no hay clausulazos registrados/);
 }finally{w.close();}
});
test('Ranking details: all 20 participants, one expanded, safe names and fresh history without extra reads',async()=>{
 const p=fixture();let reads=0;p.schemaVersion=2;p.history.source='reconciled';p.history.reconciliation='minimum_confirmed';
 p.history.events[0].date=null;p.managers[1].name='<img src=x onerror=alert(1)>';p.players[0].name='<b>Futbolista</b>';
 const dom=setup(async()=>{reads++;return {ok:true,json:async()=>[{payload:structuredClone(p)}]};}),w=dom.window,d=w.document;
 w.DATA={participants:[{id:1,shield:'team-01.png'}]};
 const openTarget=id=>{const button=d.querySelector(`[data-market-participant="${id}"]`);if(button.getAttribute('aria-expanded')!=='true')button.click();return d.getElementById(button.getAttribute('aria-controls'));};
 try{
  d.body.dataset.section='market';await tick();await tick();d.querySelector('[data-market-view="history"]').click();
  assert.equal(d.querySelector('[data-market-history="participants"]'),null);
  assert.equal(d.querySelectorAll('[data-market-participant]').length,20);assert.equal(d.querySelectorAll('.market-rival').length,0);
  assert.doesNotMatch(d.getElementById('marketBody').textContent,/Quién te ha hecho|Quiénes le han dado/);
  // Every manager can open their own details, including those with no events.
  for(const manager of p.managers){
   const detail=openTarget(manager.id),expected=core.clauseRivals(p).find(row=>row.id===manager.id);
   assert.equal(detail.hidden,false);assert.equal(d.querySelectorAll('.market-ranking-detail:not([hidden])').length,1);
   assert.equal(d.querySelectorAll('[data-market-participant][aria-expanded="true"]').length,1);
   assert.deepEqual([...detail.querySelectorAll('.market-rival-heading strong')].map(el=>el.textContent),expected.top.map(rival=>rival.name));
   assert.equal(detail.querySelectorAll('.market-rival-players>li').length,expected.top.reduce((sum,rival)=>sum+rival.events.length,0));
   if(!expected.top.length)assert.match(detail.textContent,/Sin clausulazos recibidos/);
  }
  const detail=openTarget('1');assert.equal(d.querySelector('[data-market-row="1"] img').getAttribute('src'),'team-01.png');
  assert.equal(detail.querySelector('.market-rival-heading strong').textContent,p.managers[1].name);
  assert.equal(detail.querySelector('.market-rival-players strong').textContent,p.players[0].name);
  assert.match(detail.textContent,/Fecha no disponible/);assert.equal(detail.querySelector('.market-price-exact').textContent,'1000 €');
  assert.equal(d.querySelector('[onerror]'),null);assert.equal(reads,1);
  d.querySelector('[data-market-participant="1"]').click();assert.equal(detail.hidden,true);
  d.querySelector('[data-market-row="1"] img').click();assert.equal(detail.hidden,false);
  const exact=d.querySelector('[data-market-row="1"] .market-ranking-money summary');exact.click();assert.equal(detail.hidden,false);
  d.querySelector('[data-market-metric="received"]').click();assert.equal(openTarget('1').hidden,false);
  p.history.events.push({reference:'new-1',playerId:'2',date:'2026-08-18',from:'1',to:'3',amount:12345000},{reference:'new-2',playerId:'3',date:'2026-08-19',from:'1',to:'3',amount:2000});
  d.querySelector('[data-market-action="reload"]').click();await tick();await tick();
  const refreshed=d.getElementById('marketParticipant1');assert.equal(refreshed.hidden,false);
  assert.equal(refreshed.querySelector('.market-rival-heading strong').textContent,'Participante 3');assert.equal(refreshed.querySelectorAll('.market-rival').length,2);
  assert.equal(refreshed.querySelectorAll('.market-rival-players li').length,3);assert.equal(reads,2);
  d.querySelector('[data-market-history="events"]').click();assert.equal(d.querySelectorAll('.market-events li').length,5);
  d.querySelector('[data-market-history="ranking"]').click();assert.equal(d.querySelectorAll('.market-ranking>li').length,20);
  const balance=d.querySelector('[data-market-row="1"] .market-balance');
  assert.ok(balance.classList.contains('is-positive'));assert.equal(balance.querySelector('.market-price-exact').textContent,'+12.343.000 €');
 }finally{w.close();}
});
test('Market balances: collected minus spent, visible signs, exact amounts and neutral zero',async()=>{
 const p=fixture();p.history.events[0].amount=25136000;
 const original=JSON.stringify(p),dom=setup(async()=>({ok:true,json:async()=>[{payload:p}]})),w=dom.window,d=w.document;
 try{
  d.body.dataset.section='market';await tick();await tick();d.querySelector('[data-market-view="history"]').click();
  const rows=[...d.querySelectorAll('.market-ranking>li')],balance=id=>rows.find(row=>row.querySelector('strong').textContent==='Participante '+id).querySelector('.market-balance');
  assert.ok(balance(1).classList.contains('is-positive'));assert.equal(balance(1).querySelector('summary').textContent,'+25,1 M €');assert.equal(balance(1).querySelector('.market-price-exact').textContent,'+25.131.000 €');
  assert.ok(balance(2).classList.contains('is-negative'));assert.equal(balance(2).querySelector('summary').textContent,'−25,1 M €');assert.equal(balance(2).querySelector('.market-price-exact').textContent,'−25.131.000 €');
  assert.equal(balance(2).querySelector('summary').getAttribute('aria-label'),'−25.131.000 €. Ver importe exacto');
  assert.ok(balance(20).classList.contains('is-zero'));assert.equal(balance(20).querySelector('summary').textContent,'0 €');
  assert.equal(core.stats(p).reduce((sum,row)=>sum+row.net,0),0);assert.equal(JSON.stringify(p),original);
 }finally{w.close();}
});
test('Market: lazy fetch, same capture for concurrent team/page, text escaping and filters',async()=>{
 const p=fixture();p.players[0].name='<img src=x onerror=alert(1)>';
 let count=0,resolve;const dom=setup(async()=>{count++;return new Promise(r=>resolve=r);}),w=dom.window,d=w.document;
 try{
  assert.equal(count,0);d.body.dataset.section='market';await tick();
  const team=w.CubanLeagueMarket.showTeam(d.getElementById('team'),1);assert.equal(count,1);
  resolve({ok:true,json:async()=>[{payload:p}]});await team;await tick();
  assert.equal(count,1);assert.match(d.getElementById('team').textContent,/4Futbolistas/);assert.equal(d.querySelectorAll('[onerror]').length,0);
  const search=d.getElementById('marketSearch');search.value='Futbolista 100';search.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(d.querySelectorAll('#marketResults tbody tr').length,1);
  d.querySelector('[data-market-view="history"]').click();assert.match(d.getElementById('marketBody').textContent,/Cobertura parcial/);assert.equal(d.querySelectorAll('.market-ranking>li').length,20);
 }finally{w.close();}
});
test('Market: transport failure is not an empty squad, retry succeeds and removed hosts stay untouched',async()=>{
 let fail=true,resolve;const dom=setup(async()=>fail?{ok:false}:new Promise(r=>resolve=r)),w=dom.window,d=w.document,target=d.getElementById('team');
 try{
  await w.CubanLeagueMarket.showTeam(target,1);assert.match(target.textContent,/No se pudo cargar/);assert.ok(target.querySelector('button'));
  fail=false;const result=w.CubanLeagueMarket.showTeam(target,1,true);target.remove();const before=target.innerHTML;resolve({ok:true,json:async()=>[{payload:fixture()}]});await result;assert.equal(target.innerHTML,before);
  const next=d.createElement('div');d.body.append(next);await w.CubanLeagueMarket.showTeam(next,1);assert.match(next.textContent,/4Futbolistas/);
 }finally{w.close();}
});
test('Market editorial: stable participant logos, archive navigation, exact prices and preserved filters',async()=>{
 const p=fixture();p.players[99].value=25136000;p.players[79].clause=121200000;
 p.history.events=Array.from({length:45},(_,i)=>({...p.history.events[i%3],reference:'event-'+i,date:i===44?null:p.history.events[i%3].date}));
 p.schemaVersion=2;p.history.source='reconciled';p.history.reconciliation='minimum_confirmed';
 const original=JSON.stringify(p);let reads=0;
 const dom=setup(async()=>{reads++;return {ok:true,json:async()=>[{payload:p}]};}),w=dom.window,d=w.document;
 w.DATA={participants:[{id:4,shield:'team-04.png'},{id:1,shield:'team-01.png'},{id:2,shield:'javascript:alert(1)'}]};
 try{
  d.body.dataset.section='market';await tick();await tick();
  assert.equal(d.querySelector('#marketResults .market-price summary').textContent,'25,14 M €');
  assert.equal(d.querySelector('#marketResults .market-price-exact').textContent,'25.136.000 €');
  assert.equal(d.querySelector('#marketResults .market-price summary').getAttribute('aria-label'),'25.136.000 €. Ver importe exacto');
  const search=d.getElementById('marketSearch');search.value='Futbolista 100';search.dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(d.querySelector('.market-result-count').textContent,'1 futbolista');
  d.querySelector('[data-market-view="history"]').click();
  assert.equal(d.querySelector('#marketHistoryInfo').hidden,true);
  assert.equal(d.querySelector('.market-events'),null);
  assert.equal(d.querySelector('.market-updated'),null);
  const rows=[...d.querySelectorAll('.market-ranking>li')];
  assert.equal(rows.find(row=>row.querySelector('strong').textContent==='Participante 1').querySelector('img').getAttribute('src'),'team-01.png');
  assert.equal(rows.find(row=>row.querySelector('strong').textContent==='Participante 4').querySelector('img').getAttribute('src'),'team-04.png');
  assert.ok(rows.find(row=>row.querySelector('strong').textContent==='Participante 2').querySelector('.market-participant-fallback'));
  d.querySelector('[data-market-action="info"]').click();assert.equal(d.querySelector('#marketHistoryInfo').hidden,false);
  d.querySelector('[data-market-action="info"]').click();assert.equal(d.querySelector('#marketHistoryInfo').hidden,true);
  d.querySelector('[data-market-metric="spent"]').click();
  assert.equal(d.querySelector('.market-ranking-value .market-price-exact').textContent,'75.000 €');
  d.querySelector('[data-market-history="events"]').click();
  assert.equal(d.querySelector('.market-ranking'),null);assert.equal(d.querySelectorAll('.market-events li').length,20);
  d.querySelector('[data-market-action="events"]').click();assert.equal(d.querySelectorAll('.market-events li').length,40);
  d.querySelector('[data-market-action="events"]').click();assert.equal(d.querySelectorAll('.market-events li').length,45);
  assert.match(d.querySelector('.market-events li:last-child').textContent,/Fecha no disponible/);
  d.querySelector('[data-market-history="ranking"]').click();assert.equal(d.querySelector('[data-market-metric="spent"]').getAttribute('aria-pressed'),'true');
  d.querySelector('[data-market-view="players"]').click();assert.equal(d.getElementById('marketSearch').value,'Futbolista 100');assert.equal(d.querySelectorAll('#marketResults tbody tr').length,1);
  const details=d.querySelector('.market-price');details.open=true;details.querySelector('summary').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(details.open,false);
  assert.equal(reads,1);assert.equal(JSON.stringify(p),original);
 }finally{w.close();}
});

for(const hasHistory of [true,false])test('Confirmed absence preserves prior evidence and re-entry, with clauses = '+hasHistory,async()=>{
 const p=fixture();p.players.push({...p.players[99],id:'71138',name:'R. Sato'});
 if(hasHistory)p.history.events.push({reference:'71138:row:0',playerId:'71138',from:'1',to:'2',amount:7031500,date:'2026-08-15'});
 const s={schemaVersion:1,leagueId:p.leagueId,season:p.season,catalogComplete:true,publicationReady:false,
  startedAt:'2026-11-15T19:00:00Z',completedAt:p.capturedAt,
  managers:p.managers.map(m=>({id:m.id,name:m.name})),clubs:[{id:'1',name:'Club'}],movements:[],
  players:p.players.map(x=>({playerId:x.id,name:x.name,position:x.position,clubId:'1',photoUrl:null,
   marketValue:x.value,clauseValue:x.clause,ownerId:x.ownerId,ownershipStatus:x.ownerId?'owned':'free'}))};
 s.snapshotHash=hash(s);
 const ledger={schemaVersion:1,leagueId:p.leagueId,season:p.season,publicationReady:false,completedAt:p.capturedAt,events:[],headEventIds:[]};ledger.ledgerHash=hash(ledger);
 const v={leagueId:p.leagueId,snapshotHash:s.snapshotHash,completedAt:p.capturedAt,
  teams:p.managers.map(m=>({managerId:m.id,verified:true,playerCount:p.players.filter(x=>x.ownerId===m.id).length})),
  histories:p.players.map(x=>({playerId:x.id,movements:p.history.events.filter(e=>e.playerId===x.id).map(e=>({type:'clause',amount:e.amount,occurredOn:e.date,from:{managerId:e.from,name:'Participante '+e.from},to:{managerId:e.to,name:'Participante '+e.to}}))}))};
 const backup={schemaVersion:1,leagueId:p.leagueId,season:p.season,exportedAt:p.capturedAt,completeSeason:false,captures:[s],verification:v,feedLedger:ledger,clauseStatistics:clauseReport(s,ledger,v)};
 const participants=p.managers.map(m=>({id:m.participantId,name:m.name})),before=prepare(backup,participants,{reconciled:true});
 const current=structuredClone(s);current.players.pop();current.startedAt=current.completedAt='2026-11-16T14:00:00Z';delete current.snapshotHash;current.snapshotHash=hash(current);
 const result=await require('../scripts/mister-market/catalog-read.cjs').collectComplete({},s,{read:async()=>current});
 const evidence={status:'not_listed_in_search',previousSnapshotHash:s.snapshotHash,lastSeenAt:s.completedAt,
  observedAt:current.completedAt,players:result.absentFreePlayers,readings:result.readings,clubs:[{clubId:"1",playerIds:current.players.map(x=>x.playerId),absentPlayerIds:["71138"]}]};
 const next={...backup,captures:[s,current],rosterVerification:{...v,snapshotHash:current.snapshotHash,feedStable:true},catalogAbsences:[evidence]};
 const prepared=prepare(next,participants,{reconciled:true}),restored=restoreArchive(prepared.archive);
 assert.deepEqual(prepared.payload.history.events,before.payload.history.events);
 assert.deepEqual(restored.catalogAbsences[0].players,[s.players.at(-1)]);
 assert.deepEqual(restored.verification,backup.verification);assert.deepEqual(restored.captures[0],s);
 assert.equal(prepared.payload.players.length,100);assert.equal(prepared.payload.players.some(x=>x.id==='71138'),false);
 assert.deepEqual(prepare(restored,participants,{reconciled:true}).payload,prepared.payload);
 if(hasHistory){
  const pub=prepared.payload;
  assert.equal(pub.history.archivedPlayers.length,1);
  assert.equal(core.historyPlayers(pub).get('71138').name,'R. Sato');
  assert.equal(core.select(pub,{search:'Sato'}).length,0);
  assert.deepEqual(core.stats(pub),core.stats(before.payload));
  assert.equal(core.performance(pub).flatMap(m=>m.events).find(e=>e.playerId==='71138').amount,7031500);
  assert.ok(core.playerOwners(pub,'71138').every(o=>!o.current));
  const bad=structuredClone(pub);bad.history.archivedPlayers[0].value=160000;
  assert.throws(()=>core.validate(bad),/invalid_market_publication/);
  assert.throws(()=>prepare({...next,catalogAbsences:[]},participants,{reconciled:true}),/unverified_history_player/);
  const missingProof=structuredClone(next);missingProof.catalogAbsences[0].clubs=[];
  assert.throws(()=>prepare(missingProof,participants,{reconciled:true}),/invalid_absence_evidence/);
  const dom=setup(async()=>({ok:true,json:async()=>[{payload:pub}]})),d=dom.window.document;
  try{
   d.body.dataset.section='market';await tick();
   d.querySelector('[data-market-view="history"]').click();d.querySelector('[data-market-history="events"]').click();
   assert.match(d.querySelector('.market-events').textContent,/R. Sato/);
  }finally{dom.window.close()}
  const returned=structuredClone(s);returned.startedAt=returned.completedAt='2026-11-17T14:00:00Z';
  returned.players.at(-1).marketValue=200000;delete returned.snapshotHash;returned.snapshotHash=hash(returned);
  const back=prepare({...restored,captures:[s,returned],rosterVerification:{...v,snapshotHash:returned.snapshotHash,feedStable:true}},participants,{reconciled:true});
  assert.equal(back.payload.history.archivedPlayers,undefined);
  assert.deepEqual(back.payload.history.events,pub.history.events);
  assert.equal(core.select(back.payload,{search:'Sato'})[0].value,200000);
  assert.deepEqual(restoreArchive(back.archive).catalogAbsences,restored.catalogAbsences);
 }else assert.equal(prepared.payload.history.archivedPlayers,undefined);
 const invalid=structuredClone(next);invalid.rosterVerification.teams.pop();assert.throws(()=>prepare(invalid,participants),/unverified_teams/);
});

test('a profile squad keeps the source photo and existing missing-photo fallback',async()=>{
 const p=fixture(),player=p.players[0];
 player.photo='https://cdn-mister.mundodeportivo.com/file/cdn-common/players/'+player.id+'.png';
 const dom=setup(async()=>({ok:true,json:async()=>[{payload:p}]})),w=dom.window;
 try{
  const host=w.document.getElementById('team');
  await w.CubanLeagueMarket.showTeam(host,1);
  assert.equal(host.querySelector('.market-player-visual img').getAttribute('src'),player.photo);
  assert.equal(host.querySelectorAll('.market-avatar').length,3);
 }finally{w.close();}
});
