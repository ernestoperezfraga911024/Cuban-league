const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const CSSOM=require('rrweb-cssom');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const data=JSON.parse(read('data.json'));
const KEY='cuban-month-award-seen-v1';
const award=(month='2026-11')=>({season:'2026/27',month,label:'Noviembre de 2026',provisional:false,
  winners:[{name:'Ernesto',points:321,shield:'team-01.png'}]});
function setup({saved=null,reduced=false,blocked=false,profile=1,mobile=false,query=''}={}){
  const dom=new JSDOM(read('index.html'),{url:'https://example.test/Cuban-league/'+query,runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document,timers=new Map();let id=0,choice={kind:'participant',participantId:profile};
  w.matchMedia=query=>({matches:query.includes('reduced-motion')?reduced:mobile});
  w.setTimeout=(fn,delay)=>{timers.set(++id,{fn,delay});return id;};
  w.clearTimeout=id=>timers.delete(id);
  w.fetch=()=>assert.fail('Celebration must reuse results without network requests');
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  w.CubanLeagueViewer={getChoice:()=>choice};
  if(saved!==null)w.localStorage.setItem(KEY,saved);
  if(blocked)for(const method of ['getItem','setItem'])w.Storage.prototype[method]=()=>{throw Error('Blocked');};
  w.eval(read('month-award.js'));w.CubanMonthAward.init();
  const run=()=>{
    const next=[...timers].find(([,value])=>value.delay<1000);
    if(next){timers.delete(next[0]);next[1].fn();}
  };
  return {w,d,dom,api:w.CubanMonthAward,timers,run,dialog:d.getElementById('monthAwardDialog'),
    profile(id){choice={kind:'participant',participantId:id};w.dispatchEvent(new w.Event('cuban-viewer-change'));},
    close(){dom.window.close();}};
}
test('first confirmed award opens with crest, name, points, confetti and focus; closing restores focus',()=>{
  const t=setup();try{
    t.d.getElementById('share').focus();
    const input=award(),before=JSON.stringify(input);t.api.update(input);t.run();
    assert.equal(t.dialog.open,true);
    assert.equal(t.d.querySelector('#monthAwardWinners h3').textContent,'Ernesto');
    assert.equal(t.d.querySelector('#monthAwardWinners img').getAttribute('src'),'award-crest-ernesto.png');
    assert.match(t.d.querySelector('#monthAwardWinners').textContent,/321/);
    const confetti=t.d.getElementById('monthAwardConfetti');
    assert.equal(confetti.parentElement,t.dialog);
    assert.equal(confetti.children.length,84);
    assert.ok(parseFloat(confetti.firstElementChild.style.getPropertyValue('--x'))<2);
    assert.ok(parseFloat(confetti.lastElementChild.style.getPropertyValue('--x'))>98);
    assert.equal(t.d.activeElement.id,'monthAwardContinue');
    assert.equal(JSON.stringify(input),before);
    t.d.getElementById('monthAwardContinue').click();
    assert.equal(t.dialog.open,false);assert.equal(t.d.activeElement.id,'share');
    assert.equal(t.d.querySelectorAll('#monthAwardConfetti i').length,0);
    assert.equal(t.d.body.classList.contains('month-award-open'),false);
    t.api.update(input);t.run();assert.equal(t.dialog.open,false);
  }finally{t.close();}
});
test('refresh remembers receipt; changed points do not replay, next month and season do',()=>{
  const t=setup({saved:JSON.stringify(['participant:1|2026/27|2026-11'])});try{
    const a=award();a.winners[0].points=400;t.api.update(a);t.run();assert.equal(t.dialog.open,false);
    t.api.update(award('2026-12'));t.run();assert.equal(t.dialog.open,true);
    t.d.getElementById('monthAwardClose').click();
    t.api.update({...award(),season:'2027/28'});t.run();assert.equal(t.dialog.open,true);
  }finally{t.close();}
});
test('the replay button restarts confetti even for a saved award and preserves its receipt',()=>{
  const saved=JSON.stringify(['participant:1|2026/27|2026-11']);
  const t=setup({saved});try{
    const replay=t.d.getElementById('monthAwardReplay');
    assert.equal(replay.hidden,true);
    t.api.update(award());t.run();assert.equal(t.dialog.open,false);
    assert.equal(replay.hidden,false);
    for(let i=0;i<2;i++){
      replay.click();t.run();assert.equal(t.dialog.open,true);
      assert.ok(t.d.querySelector('#monthAwardConfetti i'));
      t.d.getElementById('monthAwardContinue').click();
      t.run();assert.equal(t.dialog.open,false);
    }
    assert.equal(t.w.localStorage.getItem(KEY),saved);
    t.api.update({...award(),provisional:true});assert.equal(replay.hidden,true);
  }finally{t.close();}
});
test('the direct replay link waits for published data and an open welcome before playing once',()=>{
  const saved=JSON.stringify(['participant:1|2026/27|2026-11']);
  const t=setup({saved,query:'?celebracion=mes'});try{
    t.run();assert.equal(t.dialog.open,false);
    const welcome=t.d.getElementById('installWelcome');welcome.open=true;
    t.api.update(award());t.run();assert.equal(t.dialog.open,false);
    welcome.open=false;t.run();assert.equal(t.dialog.open,true);
    t.d.getElementById('monthAwardClose').click();t.run();assert.equal(t.dialog.open,false);
    assert.equal(t.w.localStorage.getItem(KEY),saved);
  }finally{t.close();}
});
test('each selected participant has an independent receipt on a shared browser',()=>{
  const t=setup();try{
    t.api.update(award());t.run();t.d.getElementById('monthAwardClose').click();
    t.profile(2);t.run();assert.equal(t.dialog.open,true);
    t.d.getElementById('monthAwardClose').click();t.profile(1);t.run();assert.equal(t.dialog.open,false);
    assert.equal(JSON.parse(t.w.localStorage.getItem(KEY)).length,2);
  }finally{t.close();}
});
test('installation, profile picker and legacy modals finish before acknowledgment',()=>{
  const t=setup();try{
    for(const id of ['installWelcome','viewerDialog','installModal']){
      const blocker=t.d.getElementById(id);
      if(blocker.tagName==='DIALOG')blocker.open=true;else blocker.hidden=false;
      t.api.update(award());t.run();assert.equal(t.dialog.open,false);
      assert.equal(t.w.localStorage.getItem(KEY),null);
      if(blocker.tagName==='DIALOG')blocker.open=false;else blocker.hidden=true;
    }
    t.run();assert.equal(t.dialog.open,true);
  }finally{t.close();}
});
test('background tab never consumes receipt; returning shows pending award',()=>{
  const t=setup();try{
    Object.defineProperty(t.d,'visibilityState',{value:'hidden',configurable:true});
    t.api.update(award());t.run();assert.equal(t.dialog.open,false);assert.equal(t.w.localStorage.getItem(KEY),null);
    Object.defineProperty(t.d,'visibilityState',{value:'visible',configurable:true});
    t.d.dispatchEvent(new t.w.Event('visibilitychange'));t.run();assert.equal(t.dialog.open,true);
  }finally{t.close();}
});
test('provisional, missing and malformed awards do not celebrate, pending removal cancels opening',()=>{
  const t=setup();try{
    for(const value of [null,{...award(),provisional:true},{...award(),winners:[]},{...award(),winners:[{name:'A',points:NaN}]}]){
      t.api.update(value);t.run();assert.equal(t.dialog.open,false);
    }
    t.api.update(award());t.api.update(null);t.run();assert.equal(t.dialog.open,false);
    t.api.update(award());t.run();assert.equal(t.dialog.open,true);
  }finally{t.close();}
});
test('tied winners all appear safely; reduced motion suppresses confetti; Escape dismisses',()=>{
  const t=setup({reduced:true});try{
    const a=award();a.winners.push({name:'<img src=x onerror=alert(1)>',points:321,shield:'team-02.png'});
    t.api.update(a);t.run();
    assert.equal(t.d.getElementById('monthAwardTitle').textContent,'Jugadores del mes');
    assert.equal(t.d.querySelectorAll('.month-award-winner').length,2);
    assert.equal(t.d.querySelectorAll('#monthAwardWinners img').length,2);
    assert.equal(t.d.querySelectorAll('#monthAwardWinners img')[1].getAttribute('src'),'team-02.png');
    assert.equal(t.d.querySelector('#monthAwardWinners [onerror]'),null);
    assert.equal(t.d.querySelectorAll('#monthAwardConfetti i').length,0);
    t.dialog.dispatchEvent(new t.w.Event('cancel',{cancelable:true}));assert.equal(t.dialog.open,false);
  }finally{t.close();}
});
test('blocked storage and corrupt receipts never break navigation or repeat within a visit',()=>{
  for(const options of [{blocked:true},{saved:'{bad json'},{saved:'{}'}]){
    const t=setup(options);try{
      t.api.update(award());t.run();assert.equal(t.dialog.open,true);
      t.d.getElementById('monthAwardClose').click();t.api.update(award());t.run();assert.equal(t.dialog.open,false);
    }finally{t.close();}
  }
});
test('confetti is removed after its brief animation; unsupported dialogs do not consume receipt',()=>{
  const t=setup({mobile:true});try{
    t.dialog.showModal=undefined;t.api.update(award());t.run();assert.equal(t.w.localStorage.getItem(KEY),null);
    t.dialog.showModal=t.w.HTMLDialogElement.prototype.showModal;
    t.api.update(award());t.run();
    assert.equal(t.d.querySelectorAll('#monthAwardConfetti i').length,56);
    const next=[...t.timers].find(([,value])=>value.delay===6200);next[1].fn();
    assert.equal(t.d.querySelectorAll('#monthAwardConfetti i').length,0);
  }finally{t.close();}
});
test('real viewer API returns a copy and emits changes for profile switching',()=>{
  const t=setup();try{
    t.w.requestAnimationFrame=()=>{};
    t.w.eval(read('viewer-profile.js'));
    let changes=0;t.w.addEventListener('cuban-viewer-change',()=>changes++);
    t.w.CubanLeagueViewer.init(data.participants);assert.equal(t.w.CubanLeagueViewer.getChoice(),null);
    t.d.getElementById('viewerGuest').click();assert.equal(t.w.CubanLeagueViewer.getChoice().kind,'guest');
    const choice=t.w.CubanLeagueViewer.getChoice();choice.kind='participant';assert.equal(t.w.CubanLeagueViewer.getChoice().kind,'guest');
    assert.ok(changes>=2);
  }finally{t.close();}
});
test('integration uses latest official group, preserves input and waits for public sync',()=>{
  const t=setup();try{
    t.w.eval(read('app.js').replace(/init\(\);\s*$/,`window.monthTest={set(){DATA=${JSON.stringify(data)};},updatePlayerMonthCelebration,latestOfficialPlayerMonthGroup};`));
    t.w.monthTest.set();
    const groups=t.w.JSON.parse(JSON.stringify([{...award('2026-12'),provisional:true},award()]));
    assert.equal(t.w.monthTest.latestOfficialPlayerMonthGroup(groups).month,'2026-11');
    let payload='not called';t.w.CubanMonthAward={update:value=>payload=value};
    t.w.monthTest.updatePlayerMonthCelebration();assert.equal(payload,null);
    const source=read('app.js'),sync=source.slice(source.indexOf('function syncPublishedData()'),source.indexOf('async function init()'));
    assert.ok(sync.indexOf('if(!liveStatsResult.synced)return;')<sync.indexOf('updatePlayerMonthCelebration();'));
    assert.ok(sync.indexOf('await syncAchievementMilestones')<sync.indexOf('updatePlayerMonthCelebration();'));
  }finally{t.close();}
});
test('scoped responsive CSS parses and public script/style versions match offline shell',()=>{
  const css=read('month-award.css'),rules=CSSOM.parse(css).cssRules;
  const layer=rules.find(rule=>rule.selectorText==='.month-award-confetti').style;
  assert.equal(layer.position,'fixed');
  assert.equal(layer.inset,'0');
  assert.equal(layer['pointer-events'],'none');
  assert.match(css,/prefers-reduced-motion: reduce/);assert.match(css,/100dvh/);
  for(const file of ['month-award.js','month-award.css','viewer-profile.js','app.js']){
    const version=file==='app.js'?'325-20261217-consejos-clausulas':file.startsWith('month-award.')?'262-20261202-award-floating':'259-20261202-month-award';
    const ref=`${file}?v=${version}`;assert.ok(read('index.html').includes(ref));assert.ok(read('sw.js').includes(ref));
  }
});
