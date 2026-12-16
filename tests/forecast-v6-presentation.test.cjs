'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const round=require('../forecast-round-core.js'),{publication}=require('./fixtures/forecast-round.cjs');
function fixture(ballots=6){
 const p=publication('real-madrid');p.schema_version=4;p.season='2026-27';p.method_version='editorial-v6';
 p.players.forEach(x=>{x.method=p.method_version;x.reason='Estimación de titularidad según las fuentes y votos observados.';});
 p.sources.push({id:'predicted11',url:'https://www.predicted11.com/es/laliga/',status:ballots?'read':'pending',ballots,fetched_at:p.evidence_at,source_updated_at:null});
 p.players[0].source_summary=[{id:'futbolfantasy',prediction:'starter',probability:80},{id:'jornadaperfecta',prediction:'starter',probability:80},{id:'comuniate',prediction:'starter',probability:80},{id:'predicted11',prediction:ballots?'consensus':'not_available',probability:null,votes:ballots?5:null,ballots}];
 const alternative=p.players[2].alternative;
 p.candidates=[{...alternative,probability:40,reason:'Estimación del candidato según las fuentes observadas.',method:'editorial-v6'}];
 return p;
}
function browser(){const dom=new JSDOM('<main></main>',{runScripts:'outside-only',url:'https://test.invalid/'}),w=dom.window;for(const file of ['forecast-publish-core.js','forecast-round-config.js','forecast-round-core.js','forecast-pitch.js','forecast-context.js'])w.eval(fs.readFileSync(file,'utf8'));return {dom,w,host:w.document.querySelector('main')};}
test('v6 shows another starter by name as an alternative and keeps the estimate in the detail',()=>{
 const p=fixture(),target=p.players[2],other=p.players[3];target.alternative={id:other.id,name:other.name};
 assert.equal(round.validate(p),p);const before=JSON.stringify(p),b=browser();try{
  b.w.CubanForecastPitch.render(b.host,p,null,{preview:true});
  assert.equal(b.host.querySelectorAll('.fp-player').length,11);
  const node=[...b.host.querySelectorAll('.fp-player')].find(x=>x.dataset.playerId===target.id);
  assert.equal(node.querySelector('.fp-alt-name').textContent,other.name);
  node.click();assert.ok(b.host.querySelector('.fp-alternative').textContent.includes(other.probability+'%'));
  assert.equal(JSON.stringify(p),before);
 }finally{b.dom.window.close();}
 for(const wrong of [target.id,'unknown']){const q=structuredClone(p);q.players[2].alternative.id=wrong;assert.throws(()=>round.validate(q));}
 const legacy=structuredClone(p);legacy.method_version='editorial-v5';[...legacy.players,...legacy.candidates].forEach(x=>x.method='editorial-v5');assert.throws(()=>round.validate(legacy));
});
test('v6 public projections accept source summaries and candidates without private health assessments',()=>{
 const p=fixture(),before=JSON.stringify(p);assert.equal(round.validate(p),p);assert.equal(JSON.stringify(p),before);
 assert.equal(p.players[0].assessment,undefined);
 const previous=fixture();previous.method_version='editorial-v5';[...previous.players,...previous.candidates].forEach(x=>x.method='editorial-v5');assert.equal(round.validate(previous),previous);
 for(const change of [p=>p.method_version='editorial-v7',p=>p.players[0].method='editorial-v5',p=>p.candidates[0].method='editorial-v5',p=>p.candidates=[]]){const bad=fixture();change(bad);assert.throws(()=>round.validate(bad));}
});
test('v6 renders FF icons without changing any selection, percentage, alternative or position',()=>{
 const b=browser();try{
  for(const ballots of [0,6])for(const status of ['injured','doubt','available']){
   const p=fixture(ballots),before=JSON.stringify(p),id=p.players[0].id;
   b.w.Date.now=()=>Date.parse(p.evidence_at);
   const direct={team:p.team,player_id:id,published_at:p.evidence_at,payload:{season:'2026-27',team:p.team,matchday:13,id,name:p.players[0].name,status,detail:'Estado físico observado directamente en FutbolFantasy.',source:{id:'futbolfantasy',url:'https://www.futbolfantasy.com/laliga/equipos/real-madrid',fetched_at:p.evidence_at}}};
   const context=b.w.CubanForecastContext.create(p.team,[],null,false,[direct]);
   b.w.CubanForecastPitch.render(b.host,p,null,{playerContext:context});
   const buttons=[...b.host.querySelectorAll('.fp-player')];assert.equal(buttons.length,11);
   assert.deepEqual(buttons.map(x=>x.dataset.playerId),round.lines(p.formation).reverse().flat().map(slot=>p.players.find(x=>x.slot===slot).id));
   for(const player of p.players){const node=buttons.find(x=>x.dataset.playerId===player.id);assert.equal(node.querySelector('.fp-prob').textContent,player.probability+'%');if(player.alternative)assert.match(node.querySelector('.fp-alt-name').textContent,new RegExp(player.alternative.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));}
   const selected=buttons.find(x=>x.dataset.playerId===id);assert.equal(selected.querySelector('.fc-health')?.textContent??null,status==='available'?null:status==='injured'?'+':'?');
   selected.click();const detail=b.host.querySelector('.fp-detail');assert.ok(detail.querySelector('.fp-source-summary'));
   assert.match(detail.textContent,ballots?/Predicted11 30% · FutbolFantasy 30%/:/FutbolFantasy 42,86%/);
   assert.match(detail.textContent,/Calculado solo con las fuentes/);assert.doesNotMatch(detail.textContent,/Revisión editorial manual/);
   assert.equal(JSON.stringify(p),before);
  }
 }finally{b.dom.window.close();}
});

test('Madrid shows the approved weights with a leader and proportional weights without one',()=>{
 const b=browser();try{
  for(const ballots of [1,0]){
   const p=fixture(ballots);p.weight_policy='club-weights-v1';
   p.source_weights=require('../data/forecast-club-weights-v1.json')['real-madrid'];
   if(ballots)p.players[0].source_summary[3].votes=1;
   assert.equal(round.validate(p),p);
   b.w.CubanForecastPitch.render(b.host,p,null,{preview:true});
   b.host.querySelector('.fp-player').click();
   const detail=b.host.querySelector('.fp-detail-method').textContent;
   assert.match(detail,ballots?/FutbolFantasy 30% · Comuniate 20% · Jornada Perfecta 30% · Predicted11 20%/:/FutbolFantasy 37,5% · Comuniate 25% · Jornada Perfecta 37,5%/);
  }
 }finally{b.dom.window.close();}
});

test('only a validated exception displays a low probability without a replacement',()=>{
 const p=fixture(0),target=p.players[0];
 p.weight_policy='club-weights-v1';p.signal_policy='base-signals-90-40-25';
 p.source_weights=require('../data/forecast-club-weights-v1.json')[p.team];
 Object.assign(target,{alternative:null,alternative_status:'no_supported_option',probability:67,
   reason:'Las fuentes no respaldan una alternativa válida para este puesto.'});
 assert.equal(round.validate(p),p);
 const b=browser();
 try{
  b.w.CubanForecastPitch.render(b.host,p,null,{preview:true});
  assert.equal(b.host.querySelectorAll('.fp-player').length,11);
  const node=[...b.host.querySelectorAll('.fp-player')].find(x=>x.dataset.playerId===target.id);
  assert.equal(node.querySelector('.fp-prob').textContent,'67%');
  assert.equal(node.querySelector('.fp-alt-name'),null);
  node.click();assert.equal(b.host.querySelector('.fp-alternative'),null);
  assert.equal(b.host.querySelector('.fp-detail-reason').textContent,target.reason);
 }finally{b.dom.window.close();}
 for(const change of [q=>delete q.players[0].alternative_status,q=>q.players[0].alternative_status='unknown',
  q=>q.players[0].probability=70,q=>delete q.signal_policy,q=>q.players[0].alternative=q.players[2].alternative,
  q=>q.players[0].source_summary[1]=q.players[0].source_summary[0]]){
  const bad=structuredClone(p);change(bad);assert.throws(()=>round.validate(bad));
 }
});
test('J17 shows the promoted player and the original, higher alternative probability',()=>{
 const p=fixture(1);
 p.matchday=17;p.fixture_key=p.fixture_key.replace('-j13-','-j17-');
 p.weight_policy='club-weights-v1';p.signal_policy='base-signals-90-40-25';
 p.source_weights=require('../data/forecast-club-weights-v1.json')[p.team];
 const target=p.players[2],reserve=p.candidates[0];
 target.probability=49;reserve.probability=52;
 assert.equal(round.validate(p),p);
 const b=browser();
 try{
  b.w.CubanForecastPitch.render(b.host,p,null,{preview:true});
  const node=[...b.host.querySelectorAll('.fp-player')].find(x=>x.dataset.playerId===target.id);
  assert.equal(node.querySelector('.fp-alt-name').textContent,reserve.name);
  node.click();assert.ok(b.host.querySelector('.fp-alternative').textContent.includes('52%'));
 }finally{b.dom.window.close();}
});

test('responsive tabs pin the pitch only when the card fits, preserve disclosure and restore the originating control',()=>{
 const b=browser(),p=fixture(),reserve=p.candidates[0],before=JSON.stringify(p);
 const context={rosterAvailable:true,roster:[{...reserve,position:'DF'}],badge:()=>null,detail:()=>null};
 try{
  let resize,observed;
  b.w.ResizeObserver=class{
   constructor(cb){resize=width=>cb([{contentRect:{width}}]);}
   observe(target){observed=target;}
  };
  b.w.CubanSetPieces={mount(){}};
  b.w.CubanForecastPitch.render(b.host,p,null,{playerContext:context});
  const tabs=[...b.host.querySelectorAll('[role=tab]')];
  const [pitch,duels,pieces]=tabs.map(t=>b.w.document.getElementById(t.getAttribute('aria-controls')));
  const check=(visible,index)=>{
   assert.deepEqual([pitch,duels,pieces].map(n=>!n.hidden),visible);
   assert.deepEqual(tabs.filter(t=>t.tabIndex===0),[tabs[index]]);
   assert.equal(tabs[index].getAttribute('aria-selected'),'true');
  };
  assert.equal(observed,b.host.querySelector('.fp-live'));
  assert.deepEqual(tabs.map(t=>t.textContent),['Once','Alternativas','Balón parado']);
  const squad=pitch.querySelector('.fp-squad');
  assert.equal(pitch.firstElementChild.querySelectorAll('.fp-player').length,11);
  assert.equal(pitch.lastElementChild,squad);
  assert.match(squad.querySelector('h3').textContent,/Suplentes/);
  const reserveButton=squad.querySelector('.fp-reserve');reserveButton.click();
  const back=b.host.querySelector('dialog .fp-link');
  assert.equal(back.textContent,'Volver a suplentes');back.click();assert.equal(b.w.document.activeElement,reserveButton);
  for(const width of [320,390,430,768]){resize(width);check([true,false,false],0);}
  tabs[0].dispatchEvent(new b.w.KeyboardEvent('keydown',{key:'ArrowRight',cancelable:true}));
  check([false,true,false],1);assert.equal(b.w.document.activeElement,tabs[1]);
  const pair=duels.querySelectorAll('.fp-alternative-player');
  assert.equal(pair.length,2);assert.equal(pair[1].dataset.playerId,reserve.id);
  assert.equal(duels.querySelector('.fp-meter').style.gridTemplateColumns,'60fr 40fr');
  assert.equal(duels.querySelector('.fp-other'),null);
  pair[1].click();const sheet=b.host.querySelector('dialog');
  assert.equal(sheet.querySelector('h3').textContent,reserve.name);
  assert.match(sheet.querySelector('.fp-detail-prob').textContent,/40%/);
  assert.match(sheet.querySelector('.fp-link').textContent,/alternativas/);
  sheet.querySelector('.fp-link').click();assert.equal(b.w.document.activeElement,pair[1]);
  tabs[0].click();
  const group=squad.querySelector('details');assert.match(group.querySelector('summary').textContent,/Defensas.*1/);
  assert.equal(group.open,true);group.querySelector('summary').click();assert.equal(group.open,false);
  tabs[2].click();check([false,false,true],2);
  resize(1110);check([true,false,true],2);assert.equal(tabs[0].hidden,true);
  tabs[2].dispatchEvent(new b.w.KeyboardEvent('keydown',{key:'ArrowRight',cancelable:true}));
  check([true,true,false],1);assert.equal(group.open,false);group.querySelector('summary').click();assert.ok(group.open);
  resize(390);check([false,true,false],1);tabs[0].click();resize(1024);check([true,true,false],1);
  resize(390);check([true,false,false],0);
  assert.equal(JSON.stringify(p),before);
 }finally{b.dom.window.close();}
});

test('independent percentages, additional candidates, repeated alternatives and empty states stay faithful to the publication',()=>{
 const b=browser(),p=fixture(),starter=p.players[2],rival=p.candidates[0];
 const extra={...rival,id:'extra',name:'Sin pareja',probability:27};
 p.candidates.push(extra);rival.probability=52;
 p.players[5].probability=62;p.players[5].alternative={...starter.alternative};
 const context={rosterAvailable:true,roster:[{...extra,position:'MC'},{...rival,position:'MC'}],detail:()=>null,badge:()=>null};
 try{
  const render=()=>b.w.CubanForecastPitch.render(b.host,p,null,{playerContext:context});
  render();
  assert.equal(b.host.querySelectorAll('.fp-comparison').length,2);
  assert.equal(b.host.querySelectorAll('.fp-other').length,1);
  assert.equal(b.host.querySelector('.fp-other').dataset.playerId,extra.id);
  assert.equal(b.host.querySelector('.fp-reserve').dataset.playerId,rival.id);
  const b1=b.host.querySelector('.fp-player[data-player-id="'+starter.id+'"]');b1.click();
  const sheet=b.host.querySelector('.fp-detail');
  assert.deepEqual([...sheet.querySelectorAll('.fp-meter i')].map(x=>x.style.width),['60%','52%']);
  assert.deepEqual([...sheet.querySelectorAll('.fp-alternative-copy strong')].map(x=>x.textContent),['60%','52%']);
  assert.equal(sheet.querySelector('.fp-meter').style.gridTemplateColumns,'');
  for(const x of p.players){x.alternative=null;x.probability=85;}
  render();assert.equal(b.host.querySelectorAll('.fp-other').length,2);assert.equal(b.host.querySelector('.fp-meter'),null);
  assert.match(b.host.querySelector('.fp-duels').textContent,/No hay alternativas/);
  p.candidates=[];render();assert.equal(b.host.querySelector('.fp-candidates-title'),null);
  assert.equal(b.host.querySelectorAll('.fp-player').length,11);
 }finally{b.dom.window.close();}
});

test('compared starters retain their own slot, missing odds stay blank and the player sheet puts the pairing before sources',()=>{
 const b=browser(),p=fixture(),target=p.players[0],other=p.players[3];
 target.probability=66;target.alternative={name:other.name,id:other.id};
 try{
  b.w.CubanForecastPitch.render(b.host,p,null);
  const pair=b.host.querySelector('.fp-alternative-player[data-player-id="'+target.id+'"]').closest('.fp-comparison');
  assert.ok(pair.textContent.includes(other.name+'80%'));assert.match(pair.textContent,/también figura/);
  b.host.querySelector('.fp-player[data-player-id="'+target.id+'"]').click();
  assert.ok(b.host.querySelector('.fp-detail .fp-alternative + .fp-source-summary'));
  const old=publication('alaves','5-3-2');
  b.w.CubanForecastPitch.render(b.host,old,null);
  assert.match(b.host.querySelector('.fp-duels').textContent,/Sin estimación/);
  assert.equal(b.host.querySelector('.fp-meter'),null);
  assert.equal(b.host.querySelectorAll('[data-size="5"] .fp-player').length,5);
 }finally{b.dom.window.close();}
});

test('live layout CSS and the shared public, admin and offline assets stay in sync',()=>{
 const read=file=>fs.readFileSync(file,'utf8'),css=read('forecast-publish.css');
 const rules=Array.from(require('rrweb-cssom').parse(css).cssRules);
 assert.ok(rules.some(r=>r.selectorText==='.fp-live .fp-layout.fp-split'&&r.style.display==='grid'));
 for(const name of ['forecast-pitch.js','forecast-context.css','forecast-publish.css']){
  const asset=read('index.html').match(new RegExp(name+'[?]v=[^"]+'))[0];
  for(const file of ['admin.html','sw.js'])assert.ok(read(file).includes(asset),file+' · '+asset);
 }
});

test('the gold forecast tabs do not inherit or modify the league-wide solid selection',()=>{
 const b=browser();
 try{
  const {document}=b.w;document.body.classList.add('f05-theme');
  for(const file of ['brand-f05.css','forecast-publish.css']){
   const style=document.createElement('style');style.textContent=fs.readFileSync(file,'utf8');document.head.append(style);
  }
  b.w.CubanForecastPitch.render(b.host,fixture(),null);
  const tabs=b.host.querySelectorAll('.fp-views [role=tab]'),outside=tabs[0].cloneNode(true);
  document.body.append(outside);
  for(const tab of tabs){
   tab.click();assert.equal(tab.getAttribute('aria-selected'),'true');
   assert.equal(b.w.getComputedStyle(tab).backgroundColor,'rgba(0, 0, 0, 0)');
  }
  assert.notEqual(b.w.getComputedStyle(outside).backgroundColor,'rgba(0, 0, 0, 0)');
 }finally{b.dom.window.close();}
});
