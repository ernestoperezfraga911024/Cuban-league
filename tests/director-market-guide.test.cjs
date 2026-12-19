'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {optimize}=require('../director/optimizer.mjs');
const {showResults}=require('../director/market-results.mjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const now=Date.parse('2026-12-17T18:00Z');
function player(id,position,base,cost){
  return {id,name:id,position,team:'team-'+id,club:'club',base,cost,own:!cost,
    value:7e6,chance:.95,probability:95,free:false,supported:true,mult:2,eligible:true,extra:base,
    scores:[base,base],history:Array.from({length:10},(_,i)=>({day:i+1,
      at:now-(15-i)*86400000,role:i?'s':'b',base:i?base:1}))};
}
function example(){
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'].map((pos,i)=>player('p'+i,pos,3));
  const deals=[player('a','DL',9,10e6),player('b','MC',8,2e6),player('c','DL',10,4e6),
    player('d','DL',9,3e6),player('reserve','DL',1,5e6),
    {...player('unfit','DL',17,1e6),status:'injured'},
    {...player('bid','DL',17,1e6),free:true},player('costly','DL',17,11e6)];
  return {participantId:12,own,deals,players:[...own,...deals],capturedAt:now,scoredAt:now,
    round:{day:17,start:now+36e5,cutoff:now+18e5},shapes:new Map([['4-4-2',[1,4,4,2]]])};
}
const opts={now,budget:12e6,horizon:5,source:'clause',maxBuys:2,pinned:['a','b']};
const step=(p,id)=>p.guide.steps.find(q=>q.id===id);
test('exact pins, one substitution at a time, comparable price and remaining cash',()=>{
  const r=example(),base=structuredClone(r);
  const p=optimize(r,opts).plans[0],a=step(p,'a'),b=step(p,'b');
  assert.deepEqual(r,base);
  assert.equal(a.reference.id,'d');assert.equal(a.cap,3e6);
  assert.equal(a.backup.id,'c');assert.equal(a.better,true);
  assert.equal(a.backup.remaining,6e6);
  assert.ok(b.alternatives<a.alternatives);
  assert.equal(p.guide.steps[0].id,'b');
  assert.equal(b.reserve,10e6);assert.equal(a.reserve,0);
  const solo=optimize(r,{...opts,pinned:['b'],maxBuys:1}).plans[0];
  assert.equal(a.gain,p.sum-solo.sum);
  const swap=optimize(r,{...opts,pinned:['c','b']}).plans[0];
  assert.equal(a.backup.sum,swap.sum);
  const excluded=optimize(r,{...opts,excluded:['c','d']}).plans[0];
  assert.equal(step(excluded,'a').cap,null);
  const mixed=optimize(r,{...opts,source:'mixed',bids:new Map([['bid',15e6]])}).plans[0];
  assert.equal(step(mixed,'a').backup.id,'c');
});
test('bench savings, incomplete reference, optional sale and a closed market',()=>{
  const r=example(),single={...opts,maxBuys:1,pinned:['reserve']};
  const guard=step(optimize(r,single).plans[0],'reserve');
  assert.equal(guard.omit,false);assert.equal(guard.protects,true);
  const reserve={...player('own backup','DL',2),own:true};
  const covered={...r,own:[...r.own,reserve],players:[...r.players,reserve]};
  const omit=step(optimize(covered,single).plans[0],'reserve');
  assert.ok(omit.omit);assert.equal(omit.gain,0);
  const partial=r.own.slice(0,-1);
  const fix=optimize(r,{...single,pool:partial}).plans[0];
  assert.equal(step(fix,'reserve').gain,null);
  assert.equal(step(fix,'reserve').omit,false);
  const p=optimize(r,{...opts,budget:8e6,sell:true,keep:r.own.slice(0,-1).map(x=>x.id),
    offers:new Map([['p10',4e6]])}).plans[0];
  assert.equal(p.sold.id,'p10');assert.equal(step(p,'a').gain,null);
  assert.equal(step(p,'a').room,10e6);assert.equal(step(p,'a').backup.remaining,6e6);
  const late=optimize(r,{budget:12e6,now:r.round.cutoff,maxBuys:1,pinned:['bid']});
  assert.equal(step(late.plans[0],'bid').backup,null);
  assert.ok(late.scout.positions.every(q=>q.id==='bid'));
});
function view(t){
  const r=example();r.deals[2].name='Alternativa de nombre largo <img src=x>';
  const data=optimize(r,opts),dom=new JSDOM('<div id="playerModal"><div class="director"><div class="mi"></div></div></div>');
  t.after(()=>dom.window.close());
  const host=dom.window.document.querySelector('.mi'),trials=[];
  const escape=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  showResults(host,data,{escape,portrait:()=>'',tryPlan:p=>trials.push(p)});
  return {host,trials,root:dom.window.document.body.innerHTML};
}
test('one compact disclosure, isolated proposals and safe player names',t=>{
  const {host,trials}=view(t);
  const get=s=>host.querySelector(s);
  assert.equal(get('.mi-guide').open,false);
  assert.equal(get('.mi-guide img'),null);
  assert.equal(get('[data-mg-page="1"]').hidden,false);
  const swap=[...host.querySelectorAll('[data-mg-page="1"] button')].find(b=>b.textContent.includes('nombre largo'));
  swap.click();assert.deepEqual(trials[0].adds.map(p=>p.id),['b','c']);
  get('[data-mg-tab="0"]').click();
  assert.equal(get('[data-mg-page="1"]').hidden,true);
  assert.match(get('[data-mg-page="0"]').textContent,/3\.000\.000 €/);
  get('[data-mg-tab="2"]').click();
  get('[data-mg-page="2"] button').click();
  assert.equal(trials[1].adds.length,1);
  assert.equal(trials[1].sold,null);
});
// Render the same disclosure with the shipped styles. Runs offline on the
// Linux CI image with Chrome, without installing a browser on contributors' PCs.
const chrome='/usr/bin/google-chrome';
test('Chrome layout of five tabs, guide sections and clause recommendations at phone and desktop widths',{skip:!fs.existsSync(chrome)},t=>{
  const {host}=view(t);
  const {renderWatch}=require('../director/clause-view.mjs');
  const player={name:'Titular con nombre largo',position:'DF',clause:87500000};
  const peer={player:{name:'Relevo de nombre largo',owner:'Otro participante'},points:52,cost:135000000,delta:-.7};
  const item={player,points:52.8,reference:peer,peers:[peer],gap:peer.cost-player.clause,
    risk:'high',appearances:5,captain:3,loss:24};
  const watch=host.ownerDocument.createElement('section');
  watch.className='cw-watch';
  const low={...item,risk:'low',player:{...player,name:'Otro titular',clause:peer.cost},gap:0};
  const render=status=>renderWatch({items:[item,low],horizon:5,status,provisional:true},{day:17,cutoff:now},
    {portrait:()=>'',time:()=>'18 dic',escape:String});
  watch.innerHTML=render('open');
  const closed=watch.cloneNode(false);
  closed.innerHTML=render('closed');
  const tabs=fs.readFileSync(path.join(__dirname,'../director/panel.mjs'),'utf8').match(/<div class="dd-tabs"[^>]*>[\s\S]*?<\/div>/)[0];
  const panel=host.ownerDocument.createElement('div');
  panel.id='dd-content';
  panel.innerHTML=tabs;
  host.before(panel);
  panel.append(watch,closed,host);
  const root=host.ownerDocument.body.innerHTML;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'director-layout-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const css=['director','market-intelligence','market-results','clause-watch'].map(f=>
    fs.readFileSync(path.join(__dirname,'../director',f+'.css'),'utf8')).join('\n');
  const file=path.join(dir,'layout.html');
  const verify=()=>{
    const frame=document.querySelector('.director'),guide=document.querySelector('.mi-guide');
    guide.open=true;
    const watches=document.querySelectorAll('.cw-watch');
    const tabs=[...document.querySelectorAll('.dd-tabs button')];
    if(tabs.length!==5)throw Error('missing tabs');
    for(const watch of watches)watch.querySelector('.cw-player').open=true;
    let checks=0;
    for(const width of [320,390,768,1440]){
      frame.style.width=Math.min(940,width-68)+'px';
      if(tabs.some(b=>b.offsetTop!==tabs[0].offsetTop||b.scrollWidth>b.clientWidth+1||b.offsetHeight<40))
        throw Error('director tabs '+width);
      for(const watch of watches){
        const notice=watch.querySelector('.cw-provisional');
        if(!notice?.offsetHeight||notice.scrollWidth>notice.clientWidth+1)throw Error('provisional notice '+width);
        const badges=[...watch.querySelectorAll('.cw-badge')];
        if(badges.map(b=>b.textContent).join()!=='Riesgo alto,Riesgo bajo'||
          badges.some(b=>!b.offsetHeight||b.scrollWidth>b.clientWidth+1))throw Error('clause badges '+width);
        const advice=watch.querySelector('.cw-target');
        if(!advice.offsetHeight||advice.scrollWidth>advice.clientWidth+1)throw Error('clause advice '+width);
        if(watch.querySelector('table').offsetWidth<120||watch.scrollWidth>watch.clientWidth+1)
          throw Error('clause layout '+width);
      }
      for(const page of guide.querySelectorAll('[data-mg-page]')){
        for(const n of guide.querySelectorAll('[data-mg-page]'))n.hidden=n!==page;
        if(page.offsetWidth<120||guide.scrollWidth>guide.clientWidth+1)throw Error('width '+width);
        for(const btn of guide.querySelectorAll('button')){
          if(!btn.offsetWidth)continue;
          if(btn.offsetHeight<40||btn.scrollWidth>btn.clientWidth+1)throw Error('button '+width);
        }
        checks++;
      }
    }
    document.body.textContent='verified-'+checks;
  };
  fs.writeFileSync(file,'<!doctype html><meta charset=utf-8><style>body{font:14px sans-serif}'+css+
    '</style><body>'+root+'<script>('+verify.toString()+')()</script>');
  const output=execFileSync(chrome,['--headless','--disable-background-networking','--disable-gpu',
    '--disable-dev-shm-usage','--user-data-dir='+path.join(dir,'profile'),'--dump-dom','file://'+file],
    {timeout:25000,encoding:'utf8',stdio:['ignore','pipe','pipe']});
  assert.match(output,/<body>verified-12<\/body>/);
});
