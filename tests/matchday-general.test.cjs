const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const CSSOM=require('rrweb-cssom');
const {createHash}=require('node:crypto');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const source=JSON.parse(read('data.json'));
const roster=source.participants.filter(p=>p.active!==false);
const plain=x=>JSON.parse(JSON.stringify(x));
const freeze=x=>{Object.freeze(x);Object.values(x).forEach(v=>{if(v&&typeof v==='object'&&!Object.isFrozen(v))freeze(v);});return x;};
function builder(){const sandbox={Intl};vm.runInNewContext(read('matchday-general.js'),sandbox);return sandbox.CubanMatchdayGeneral.build;}
test('Chart redesign preserves the complete original aggregation and ranking implementation byte-for-byte',()=>{
  const script=read('matchday-general.js');
  assert.equal(createHash('sha256').update(script.slice(0,script.indexOf('  let host=null'))).digest('hex'),'9e05199e9e5305ec4c14609bd550e230b9a804ffb3c971d11374d18615a64a95');
});
const people=['A','B','C','D'].map((name,order)=>({name,order}));
function fixture(scores){
  const rows=scores.flatMap((points,i)=>points.map((value,j)=>({participantName:people[j].name,matchday:i+1,points:value,hasPostponedMatches:false})));
  const standings=day=>people.map(p=>({...p,points:rows.filter(r=>r.participantName===p.name&&r.matchday<=day).reduce((n,r)=>n+r.points,0)}))
    .sort((a,b)=>b.points-a.points||a.order-b.order).map((p,i)=>({...p,position:i+1}));
  return {participants:people,rows,standings,season:'2026/27'};
}
test('records use distinct participants, preserve real zeros/negatives, and share ties without dropping cutoff ties',()=>{
  const input=fixture([[80,70,70,-4],[80,90,70,0],[20,10,70,-1]]);freeze(input.rows);freeze(input.participants);
  const before=JSON.stringify(input.rows),m=builder()(input);
  assert.deepEqual(plain(m.best.map(p=>[p.name,p.best.points,p.rank])),[['B',90,1],['A',80,2],['C',70,3],['D',0,4]]);
  assert.deepEqual(plain(m.best[1].best.days),[1,2]);
  assert.deepEqual(plain(m.worst.map(p=>[p.name,p.worst.points])),[['D',-4],['B',10],['A',20],['C',70]]);
  assert.equal(JSON.stringify(input.rows),before);
  const tied=builder()(fixture([[100,90,80,80]]));assert.equal(tied.best.filter(p=>p.rank<=3).length,4);
});
test('weekly co-winners, cumulative leaders, total leadership and longest/active streaks are distinct',()=>{
  const m=builder()(fixture([[10,9,0,0],[10,10,0,0],[0,10,0,0],[20,0,0,0]]));
  assert.deepEqual(plain(m.wins.map(p=>[p.name,p.wins])),[['A',3],['B',2]]);
  assert.deepEqual(plain(m.leads.map(p=>[p.name,p.leads])),[['A',3],['B',1]]);
  assert.equal(m.streaks[0].bestRun,2);assert.equal(m.streaks[0].bestStart,1);assert.equal(m.streaks[0].bestEnd,2);
  assert.equal(m.active.name,'A');assert.equal(m.active.run,1);assert.equal(m.active.runStart,4);
});
test('missing rows, unplayed rounds and ambiguous duplicates never invent zeros or cumulative leaders',()=>{
  const input=fixture([[10,9,8,7],[10,9,8,7],[10,9,8,7]]);
  input.rows=input.rows.filter(r=>!(r.matchday===2&&r.participantName==='D'));
  let m=builder()(input);assert.equal(m.incomplete,true);assert.equal(m.frames[0].complete,true);
  assert.equal(m.frames[1].table.length,0);assert.equal(m.frames[2].table.length,0);assert.equal(m.active,null);
  assert.equal(m.worst.find(p=>p.name==='D').worst.points,7);assert.equal(m.leads[0].leads,1);
  input.rows=input.rows.filter(r=>r.matchday!==2);m=builder()(input);assert.equal(m.frames.length,3);assert.equal(m.frames[1].complete,false);
  const duplicate=fixture([[10,9,8,7]]);duplicate.rows.push({...duplicate.rows[0]});m=builder()(duplicate);
  assert.equal(m.best.some(p=>p.name==='A'),false);assert.equal(m.frames[0].complete,false);
  const missing=fixture([[10,null,8,7]]);m=builder()(missing);assert.equal(m.worst.some(p=>p.name==='B'),false);
});
test('pending results, corrections, undo and a new season recalculate without retaining old awards',()=>{
  const input=fixture([[10,9,8,7],[10,9,8,7]]);input.rows[0].hasPostponedMatches=true;
  let m=builder()(input);assert.equal(m.provisional,true);assert.equal(m.frames[1].provisional,true);
  input.rows[0].hasPostponedMatches=false;input.rows.find(r=>r.matchday===2&&r.participantName==='B').points=100;
  m=builder()(input);assert.equal(m.provisional,false);assert.equal(m.best[0].name,'B');assert.equal(m.active.name,'B');
  input.rows=input.rows.filter(r=>r.matchday===1);m=builder()(input);assert.equal(m.latest,1);assert.equal(m.active.name,'A');
  m=builder()({...input,season:'2027/28',rows:[]});assert.equal(m.best.length,0);assert.equal(m.leads.length,0);assert.equal(m.active,null);
});
function dayRows(day){return roster.map((p,i)=>({participant_name:p.name,matchday:day,points:100-i-day,goals:i===1?2:0,clean_sheets:0,red_cards:0}));}
async function setup({reduced=false,init=false}={}){
  const dom=new JSDOM(read('index.html'),{url:'https://example.test/',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,doc=w.document,frames=new Map();let next=0,requests=0;
  w.matchMedia=()=>({matches:reduced,addEventListener(){}});w.scrollTo=()=>{};
  w.HTMLElement.prototype.scrollIntoView=()=>{};w.HTMLCanvasElement.prototype.getContext=()=>null;
  w.requestAnimationFrame=fn=>{frames.set(++next,fn);return next;};w.cancelAnimationFrame=id=>frames.delete(id);
  w.fetch=async url=>{assert.match(String(url),/^data\.json\?/);requests++;return {ok:true,json:async()=>plain(source)};};
  if(init)w.eval(read('league-roster.js'));
  w.eval(read('matchday-general.js'));
  let builds=0;const build=w.CubanMatchdayGeneral.build;w.CubanMatchdayGeneral.build=(...args)=>{builds++;return build(...args);};
  w.eval(read('app.js').replace(/init\(\);\s*$/,`window.generalTest={
    set(rows,status='ready'){DATA=DATA||${JSON.stringify(source)};LIVE_MATCHDAY_ROWS=normalizeMatchdayRows(rows);PUBLISHED_MATCHDAYS=[...new Set(LIVE_MATCHDAY_ROWS.map(r=>r.matchday))].sort((a,b)=>a-b);LIVE_STATS_STATUS=status;LIVE_STATS_HAS_SYNCED=true;SELECTED_MATCHDAY=PUBLISHED_MATCHDAYS.at(-1)||null;},
    go,setMatchdayView,renderMatchdayGeneral,renderMatchdayCenter,cumulativeStandings,buildAchievementSnapshot,
    snapshot(){return JSON.stringify([DATA,LIVE_MATCHDAY_ROWS]);},model(){return MATCHDAY_GENERAL_CACHE?.model;}
  };`));
  if(init)await w.init();else w.generalTest.set([]);
  const advance=time=>{const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(time));};
  return {dom,w,doc,api:w.generalTest,frames,advance,builds:()=>builds,requests:()=>requests};
}
test('lazy integration preserves official ranks/weekly award rules and caches the 38-round snapshot',async()=>{
  const t=await setup();try{
    const rows=Array.from({length:38},(_,i)=>dayRows(i+1)).flat();
    // A tie on points is resolved by the original goals comparator in cumulative standings.
    rows[1].points=rows[0].points;
    t.api.set(rows);const before=t.api.snapshot();t.api.renderMatchdayCenter();assert.equal(t.builds(),0);
    t.api.go('matchdays');assert.equal(t.builds(),1);const m=t.api.model();
    assert.deepEqual(plain(m.frames[0].table),plain(t.api.cumulativeStandings(1).map(({name,position,points})=>({name,position,points}))));
    const awards=t.api.buildAchievementSnapshot();
    for(const p of m.wins)assert.equal(Number(awards.players.get(p.name).get('matchday_king').progress.split(' ')[0]),p.wins);
    t.api.renderMatchdayGeneral();t.api.setMatchdayView('summary');t.api.setMatchdayView('general');assert.equal(t.builds(),1);
    assert.equal(t.api.snapshot(),before);assert.equal(t.requests(),0);
    assert.equal(t.doc.querySelectorAll('#matchdayGeneralPanel .mg-section').length,5);assert.equal(m.frames.length,38);
  }finally{t.dom.window.close();}
});
test('CSS charts retain cached DOM without animation work or heavy chart dependencies',async()=>{
  const t=await setup();try{
    t.api.set([1,2,3].flatMap(dayRows));t.api.go('matchdays');
    const host=t.doc.getElementById('matchdayGeneralPanel'),sheet=host.querySelector('.mg-sheet');
    assert.equal(host.querySelector('canvas,[data-mg-play],.mg-card'),null);
    assert.doesNotMatch(host.textContent,/La carrera por la liga|Reproducir/);
    assert.equal(host.querySelectorAll('.mg-section').length,5);
    assert.equal(host.querySelectorAll('.mg-live').length,1);assert.equal(t.frames.size,0);
    t.api.renderMatchdayGeneral();assert.equal(host.querySelector('.mg-sheet'),sheet);
    t.api.setMatchdayView('calendar');assert.equal(host.hidden,true);
    t.api.setMatchdayView('general');t.api.go('home');assert.equal(t.frames.size,0);
    assert.doesNotMatch(read('matchday-general.js'),/requestAnimationFrame|ResizeObserver|setInterval|setTimeout/);
  }finally{t.dom.window.close();}
});
test('snapshot refresh updates compact values and handles stale, loading and empty data',async()=>{
  const t=await setup();try{
    const rows=dayRows(1);t.api.set(rows);t.api.go('matchdays');const host=t.doc.getElementById('matchdayGeneralPanel');
    rows[0].points=777;t.api.set(rows);t.api.renderMatchdayGeneral();
    assert.equal(host.querySelector('.mg-best .mg-value').textContent,'777');
    t.api.set(rows,'stale');t.api.renderMatchdayGeneral();assert.match(host.querySelector('[data-mg-status]').textContent,/Sin conexión/);
    t.api.set([],'loading');t.api.renderMatchdayGeneral();assert.match(host.textContent,/Consultando/);assert.equal(host.querySelector('.mg-sheet'),null);
    t.api.set([],'error');t.api.renderMatchdayGeneral();assert.match(host.textContent,/No se pudieron/);
  }finally{t.dom.window.close();}
});
test('compact ranking keeps every cutoff tie accessible and record/profile destinations intact',async()=>{
  const t=await setup();try{
    t.api.set(dayRows(1).map(row=>({...row,points:50})));t.api.go('matchdays');
    const host=t.doc.getElementById('matchdayGeneralPanel'),section=host.querySelector('.mg-best');
    assert.equal(section.querySelector(':scope > ol').children.length,3);
    assert.equal(section.querySelector('details').querySelectorAll('li').length,17);
    section.querySelector('summary').click();assert.equal(section.querySelector('details').open,true);
    assert.equal(section.querySelectorAll('.mg-rank').length,20);
    assert.equal(section.querySelector('[data-matchday-lineup-player]').dataset.matchday,'1');
    assert.ok(host.querySelector('[data-profile-player]'));
    const css=read('matchday-general.css');
    assert.match(css,/min-height:44px/);assert.match(css,/min-height:48px/);
    assert.match(css,/width:30px;height:30px/);assert.match(css,/overflow-wrap:anywhere/);
    assert.doesNotMatch(css,/box-shadow:0|mg-card|@keyframes/);
  }finally{t.dom.window.close();}
});
test('compact overview retains keyboard-accessible three-tab navigation with reduced motion',async()=>{
  const t=await setup({reduced:true,init:true});try{
    t.api.set([1,2].flatMap(dayRows));t.api.go('matchdays');const requests=t.requests();
    assert.equal(t.doc.querySelector('[data-mg-play]'),null);assert.equal(t.frames.size,0);
    const general=t.doc.getElementById('matchdayGeneralTab');general.focus();general.dispatchEvent(new t.w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
    assert.equal(t.doc.activeElement.id,'matchdaySummaryTab');assert.equal(t.doc.getElementById('matchdaySummaryPanel').hidden,false);
    t.doc.activeElement.dispatchEvent(new t.w.KeyboardEvent('keydown',{key:'End',bubbles:true}));assert.equal(t.doc.activeElement.id,'matchdayCalendarTab');
    t.doc.activeElement.dispatchEvent(new t.w.KeyboardEvent('keydown',{key:'Home',bubbles:true}));assert.equal(t.doc.activeElement.id,'matchdayGeneralTab');
    assert.equal(t.requests(),requests);
  }finally{t.dom.window.close();}
});
test('new UI escapes names, rejects unsafe photos, scopes styles and versions all offline resources',()=>{
  const dom=new JSDOM('<body data-section="matchdays"><div id="matchdayGeneralPanel"></div>',{runScripts:'outside-only',pretendToBeVisual:true});
  try{
    const w=dom.window;w.matchMedia=()=>({matches:true,addEventListener(){}});w.eval(read('matchday-general.js'));
    const name='<img src=x onerror=alert(1)>';const input={participants:[{name,photo:'javascript:alert(1)'}],rows:[{participantName:name,matchday:1,points:3}],standings:()=>[{name,position:1,points:3}],season:'2026/27'};
    w.CubanMatchdayGeneral.render(w.document.getElementById('matchdayGeneralPanel'),w.CubanMatchdayGeneral.build(input),'ready');
    assert.equal(w.document.querySelector('[onerror]'),null);assert.equal(w.document.querySelector('img'),null);assert.match(w.document.body.textContent,/<img/);
    const walk=rules=>{for(const r of rules){if(r.selectorText)assert.ok(r.selectorText.split(',').every(s=>s.trim().startsWith('#matchdayGeneralPanel')||s.trim().startsWith('.official-matchday-xi ')||s.trim().startsWith('#matchdays[data-matchday-mode=')||s.trim()==='#matchdays>.matchday-view-tabs button'),r.selectorText);if(r.cssRules)walk(r.cssRules);}};
    walk(CSSOM.parse(read('matchday-general.css')).cssRules);
    for(const asset of ['matchday-general.js?v=240-20261117-summary-charts','matchday-general.css?v=251-20261119-official-pitch']){assert.ok(read('index.html').includes(asset));assert.ok(read('sw.js').includes(asset));}
  }finally{dom.window.close();}
});

test('chart scales preserve equal scores, real zero and negative scores on a shared axis',()=>{
  const dom=new JSDOM('<div id="matchdayGeneralPanel"></div>',{runScripts:'outside-only'});
  try{
    const w=dom.window;w.eval(read('matchday-general.js'));
    const host=w.document.getElementById('matchdayGeneralPanel');
    const input=fixture([[91,91,90,-4],[10,0,15,-1]]);
    const model=w.CubanMatchdayGeneral.build(input);freeze(model);
    w.CubanMatchdayGeneral.render(host,model,'ready');
    const best=[...host.querySelectorAll('.mg-best > .mg-ranking > li')];
    const sizes=best.map(li=>li.querySelector('.mg-track').style.getPropertyValue('--mg-size'));
    assert.equal(sizes[0],sizes[1]);assert.ok(parseFloat(sizes[2])<parseFloat(sizes[0]));
    const worst=[...host.querySelectorAll('.mg-worst > .mg-ranking > li')];
    assert.equal(worst[0].querySelector('.mg-value').textContent,'-4');
    const negative=worst[0].querySelector('.mg-track').style;
    assert.ok(parseFloat(negative.getPropertyValue('--mg-end'))<parseFloat(negative.getPropertyValue('--mg-zero')));
    assert.equal(worst[1].querySelector('.mg-value').textContent,'0');
    assert.equal(worst[1].querySelector('.mg-track').style.getPropertyValue('--mg-size'),'0%');
    assert.equal(host.querySelector('.mg-best .mg-axis').textContent,host.querySelector('.mg-worst .mg-axis').textContent);
    for(const track of host.querySelectorAll('.mg-track')){
      for(const name of ['--mg-start','--mg-size','--mg-end','--mg-zero']){
        const value=parseFloat(track.style.getPropertyValue(name));assert.ok(value>=0&&value<=100);
      }
    }
    assert.equal(host.querySelectorAll('.mg-timeline-marks i').length,model.active.run);
  }finally{dom.window.close();}
});
test('win columns use proportional heights and preserve all tied profile links',()=>{
  const dom=new JSDOM('<div id="matchdayGeneralPanel"></div>',{runScripts:'outside-only'});
  try{
    const w=dom.window;w.eval(read('matchday-general.js'));
    const host=w.document.getElementById('matchdayGeneralPanel');
    const model=w.CubanMatchdayGeneral.build(fixture([[10,9,0,0],[10,10,0,0],[0,10,0,0],[20,0,0,0]]));
    w.CubanMatchdayGeneral.render(host,model,'ready');
    const columns=[...host.querySelectorAll('.mg-wins .mg-column')];
    assert.deepEqual(columns.map(c=>c.querySelector('.mg-value').textContent),['3','2']);
    const heights=columns.map(c=>parseFloat(c.querySelector('.mg-column-plot').style.getPropertyValue('--mg-height')));
    assert.ok(Math.abs(heights[0]/heights[1]-1.5)<1e-8);
    assert.deepEqual(columns.map(c=>c.querySelector('button').dataset.profilePlayer),['A','B']);
    const full=w.CubanMatchdayGeneral.build(fixture(Array.from({length:38},()=>[10,9,8,7])));
    w.CubanMatchdayGeneral.render(host,full,'ready');
    assert.equal(host.querySelectorAll('.mg-timeline-marks i').length,38);
    assert.match(host.querySelector('.mg-timeline').getAttribute('aria-label'),/J1 a J38/);
  }finally{dom.window.close();}
});
