const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const CSSOM=require('rrweb-cssom');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html=read('index.html');
const end=Date.parse('2027-01-01T05:00:00Z');
const start=Date.parse('2026-12-12T05:00:00Z');

function visit(t,now,query=''){
  const dom=new JSDOM(html,{url:'https://example.com/Cuban-league/'+query,runScripts:'outside-only'});
  const w=dom.window,d=w.document,timers=new Map();
  t.after(()=>w.close());
  const original=d.body.innerHTML;
  w.Date.now=()=>now;
  let next=0;
  w.setTimeout=(run,ms)=>{timers.set(++next,{run,ms});return next;};
  w.clearTimeout=key=>timers.delete(key);
  w.eval(d.getElementById('navidad-2026').textContent);
  const sheet=()=>d.querySelector('link[href*="navidad-2026"]');
  const unchanged=()=>assert.ok(d.body.innerHTML===original,'no nodes or attributes changed inside the page');
  unchanged();
  return {sheet,timers,unchanged,at(ms){now=ms;},resume(event){
    (event==='pageshow'?w:d).dispatchEvent(new w.Event(event));
  }};
}

test('the website and standalone PWA expire at the first instant of January in Miami',t=>{
  for(const [now,query] of [[start,''],[end-1,'?source=pwa']]){
    const page=visit(t,now,query);
    assert.equal(page.sheet().href,'https://example.com/Cuban-league/navidad-2026/fiestas.css');
    assert.equal(page.sheet().media,'screen');
    const alarm=[...page.timers.values()][0];
    assert.equal(alarm.ms,end-now);
    assert.ok(alarm.ms<=2147483647);
    page.at(end);
    alarm.run();
    assert.equal(page.sheet(),null);
    assert.equal(page.timers.size,0);
    page.unchanged();
  }
});
test('no theme or timers outside the single 2026 window, including next December',t=>{
  for(const now of [start-1,end,Date.parse('2027-12-25T17:00:00Z')]){
    const page=visit(t,now);
    assert.equal(page.sheet(),null);
    assert.equal(page.timers.size,0);
  }
  assert.doesNotMatch(read('admin.html'),/navidad-2026/);
});
test('restored pages and suspended apps recheck the deadline without duplicating timers',t=>{
  for(const event of ['visibilitychange','pageshow']){
    const page=visit(t,end-10000,'?source=pwa');
    page.at(end-50); page.resume(event);
    assert.equal(page.timers.size,1);
    assert.equal([...page.timers.values()][0].ms,50);
    page.at(end+1); page.resume(event);
    assert.equal(page.sheet(),null);
    assert.equal(page.timers.size,0);
    page.unchanged();
  }
});
test('decorations are paint-only, ignore taps and respect reduced motion',()=>{
  const css=read('navidad-2026/fiestas.css');
  const rules=Array.from(CSSOM.parse(css).cssRules);
  const decorations=rules.find(rule=>rule.style?.content==='""');
  assert.equal(decorations.style.getPropertyValue('pointer-events'),'none');
  assert.ok(decorations.selectorText.split(',').every(s=>/::(before|after)$/.test(s.trim())));
  assert.ok(rules.some(rule=>rule.media?.mediaText.includes('prefers-reduced-motion') &&
    rule.cssText.includes('animation: none') && rule.cssText.includes('display: none')));
  for(const rule of rules){
    if(rule.selectorText&&!rule.selectorText.includes('::'))assert.equal(rule.style.cssText,'position: relative;');
  }
  assert.doesNotMatch(css,/@import|https?:|#currentRows|\.current-row|\.num\b/);
});
test('offline decoration is optional, complete and skipped after expiry',async()=>{
  const assets=[...new Set([...read('navidad-2026/fiestas.css').matchAll(/url\("([^"]+)"\)/g)].map(m=>m[1]))];
  assets.push('fiestas.css');
  for(const name of assets)assert.ok(read('navidad-2026/'+name).length>0);
  for(const now of [start-1,end-1,end]){
    const events={},added=[];let waiting=false;
    const cache={async addAll(list){added.push([...list]);if(added.length>1)throw Error('optional asset unavailable');}};
    const self={addEventListener(key,fn){events[key]=fn;},skipWaiting(){waiting=true;}};
    vm.runInNewContext(read('sw.js'),{self,caches:{open:async()=>cache},Date:{parse:Date.parse,now:()=>now}});
    let installation;
    events.install({waitUntil(promise){installation=promise;}});
    await installation;
    assert.ok(waiting);
    assert.ok(added[0].includes('./index.html'));
    assert.equal(added.length,now===end-1?2:1);
    if(added.length===2)assert.deepEqual(added[1].sort(),assets.map(s=>'./navidad-2026/'+s).sort());
  }
});
