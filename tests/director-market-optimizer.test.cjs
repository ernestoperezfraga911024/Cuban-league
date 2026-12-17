'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {bestXI}=require('../director/core.mjs');
const {optimize}=require('../director/optimizer.mjs');
const now=Date.parse('2026-12-16T12:00:00Z'),hour=3600000;
function player(id,position,base,cost=1e6){
  const history=Array.from({length:12},(_,i)=>({role:i?'s':'b',at:now-(15-i)*24*hour,
    day:i+1,home:!!(i%2),base:i?base:1}));
  return {id,name:id,position,team:'team-'+id,base,cost,history,scores:[base,base],
    value:1e6,chance:.95,probability:95,free:false,supported:true,mult:2,eligible:true,extra:base};
}
function example(){
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'].map((pos,i)=>
    ({...player('p'+i,pos,3),own:true}));
  const deals=[player('forward','DL',10,4e6),{...player('back','DF',7,2e6),free:true},
    player('mid','MC',6,1e6),player('cheap','MC',5,5e5)];
  return {participantId:1,own,deals,players:[...own,...deals],capturedAt:now,scoredAt:now,
    round:{day:17,start:now+36*hour,cutoff:now+12*hour},
    shapes:new Map([['4-4-2',[1,4,4,2]],['4-5-1',[1,4,5,1]]])};
}
const ids=p=>p.adds.map(q=>q.id).sort();
test('two losses and a third acquisition share the same XI, one captain and a single budget',()=>{
  const r=example(),old=structuredClone(r),pool=r.own.filter(p=>!['p1','p10'].includes(p.id));
  const out=structuredClone(optimize(r,{now,weakened:pool,pool,budget:7e6,horizon:5}));
  assert.equal(out.initial.sum,out.actual.sum);
  assert.equal(out.after,null);
  assert.equal(out.stay,null);
  assert.equal(out.approximate,false);
  assert.ok(out.plans.length>0&&out.plans.length<=5);
  const best=out.plans.reduce((a,b)=>a.sum>b.sum?a:b);
  assert.deepEqual(ids(best),['back','forward','mid']);
  assert.equal(best.remaining,0);
  assert.equal(best.xi.captain.id,'forward');
  assert.equal(best.total,bestXI([...pool,...best.adds],r.shapes).total);
  assert.ok(out.plans[0].sum>=best.sum-1);
  assert.equal(new Set(out.plans.map(p=>ids(p).join())).size,out.plans.length);
  for(const p of out.plans){
    assert.ok(p.remaining>=0);
    assert.equal(p.weeks.length,4);
    assert.equal(p.sum,p.weeks.reduce((n,w)=>n+w.total,p.total));
    for(const xi of [p.xi,...p.weeks]){
      assert.equal(new Set(xi.lineup.map(q=>q.id)).size,11);
      assert.ok(xi.lineup.includes(xi.captain));
      assert.ok(Math.abs(xi.total-xi.lineup.reduce((n,q)=>n+q.base,xi.captain.extra))<1e-8);
    }
  }
  assert.deepEqual(r,old);
});
test('past departures can be compared without counting the real replacement twice',()=>{
  const r=example(),original=[...r.own.slice(0,-1),r.deals[0]],weakened=r.own.slice(0,-1);
  const o=optimize(r,{now,original,weakened,excluded:['forward'],budget:9e6,horizon:1});
  assert.ok(o.initial.sum>o.actual.sum);
  assert.equal(o.initial.sum,o.initial.total);
  assert.equal(o.initial.weeks.length,0);
  assert.equal(o.initial.xi.captain.id,'forward');
  assert.equal(o.initial.xi.lineup.some(p=>p.id==='p10'),false);
  assert.ok(o.plans.every(p=>!ids(p).includes('forward')));
  assert.equal(o.actual.sum,o.stay.sum);
  assert.equal(optimize(r,{budget:0,now,horizon:10}).initial.weeks.length,9);
  r.round.day=38;
  assert.equal(optimize(r,{budget:0,now,horizon:10}).horizon,1);
});
test('mandatory purchases, auction price, freshness, cutoffs and source filters',()=>{
  const r=example(),opts={now,budget:7e6,bids:new Map([['back',2500000]]),pinned:['back'],maxBuys:1};
  const o=optimize(r,opts),p=o.plans[0];
  assert.equal(p.cost,2500000);
  assert.equal(p.adds[0].mult,2);
  assert.equal(p.remaining,4500000);
  assert.equal(p.bidLimits[0].limit,7000000);
  assert.equal(optimize(r,{...opts,budget:2e6}).plans.length,0);
  for(const bad of [{source:'clause'},{excluded:['back']},{pinned:['back','back']},
    {bids:new Map([['back',-1]])},{now:r.round.start},{budget:1.9},{horizon:4}])
    assert.ok(optimize(r,{...opts,...bad}).error);
  assert.ok(optimize({...r,capturedAt:now-24*hour},opts).error);
  assert.ok(optimize({...r,scoredAt:now-168*hour},opts).error);
  const locked=optimize(r,{budget:10e6,now:r.round.cutoff});
  assert.ok(locked.locked&&locked.plans.every(p=>p.adds.every(q=>q.free)));
  assert.ok(optimize(r,{...opts,source:'free',pinned:['mid']}).error);
  assert.ok(optimize(r,{...opts,now:r.round.cutoff,pinned:['forward']}).error);
  for(const patch of [{status:'injured'},{status:'doubt'},{status:'suspended'},{probability:69},{scores:[1]}]){
    const q=example();Object.assign(q.deals[1],patch);
    assert.ok(optimize(q,opts).error);
  }
});
test('optional sales respect keep, edited offer and negative balance, and a zero spend is possible',()=>{
  const r=example(),opts={now,budget:-1e6,sell:true,pinned:['back'],maxBuys:1,
    keep:r.own.slice(1).map(q=>q.id),offers:new Map([['p0',3e6]])};
  assert.equal(optimize(r,opts).plans.length,0); // cannot sell only keeper
  opts.keep=r.own.filter(q=>q.id!=='p1').map(q=>q.id);
  opts.offers=new Map([['p1',3e6]]);
  const p=optimize(r,opts).plans[0];
  assert.equal(p.sold.id,'p1');
  assert.equal(p.remaining,0);
  assert.equal(p.net,-1e6);
  assert.equal(p.income,3e6);
  assert.equal(optimize(r,{...opts,offers:new Map([['p1',2999999]])}).plans.length,0);
  assert.equal(optimize(r,{...opts,sell:false}).plans.length,0);
  assert.equal(optimize(r,{now,budget:0}).plans[0].adds.length,0);
  assert.equal(optimize(r,{now,budget:10e6,maxBuys:0}).plans[0].adds.length,0);
});
test('different purchase combinations are repriced against comparable alternatives',()=>{
  const r=example();
  const twin={...r.deals[1],id:'twin',name:'Twin',cost:2800000,free:false};
  r.deals.push(twin);r.players.push(twin);
  const opts={now,horizon:1,budget:3e6,maxBuys:1};
  const p=optimize(r,opts).plans.find(p=>ids(p).includes('back'));
  assert.equal(p.bidLimits[0].limit,twin.cost);
  const manual=optimize(r,{...opts,pinned:['back']}).plans[0];
  assert.equal(manual.bidLimits[0].limit,twin.cost);
  assert.equal(manual.bidLimits[0].cashOnly,false);
  const o=optimize(r,{...opts,bids:new Map([['back',2900000]])});
  assert.equal(o.plans[0].adds[0].id,twin.id);
});
test('a bid ceiling cannot drop to zero by comparing a bundle to staying put',()=>{
  const r=example();
  r.deals=[{...player('first','DF',3.45,270000),free:true},player('second','DF',3.6,2e6)];
  r.players=[...r.own,...r.deals];
  const o=optimize(r,{now,horizon:1,budget:3e6,maxBuys:1});
  const p=o.plans[0];
  assert.deepEqual(ids(p),['first']);
  assert.ok(p.sum-o.stay.sum<1);
  assert.equal(p.bidLimits[0].limit,2e6);
  for(const plan of o.plans)for(const b of plan.bidLimits){
    assert.ok(b.limit>=plan.adds.find(q=>q.id===b.id).cost);
    assert.ok(b.limit<=plan.remaining+plan.adds.find(q=>q.id===b.id).cost);
  }
});
test('a no-longer-tradable original player retains a projection, but cannot be bought',()=>{
  const r=example(),previous=r.deals.shift();
  previous.premiums={3:11,2:8,1.5:4};
  const original=[...r.own.slice(0,-1),previous];
  const out=optimize(r,{now,original,budget:7e6,horizon:5});
  assert.ok(out.initial.sum>out.actual.sum);
  assert.ok(out.plans.every(p=>!ids(p).includes('forward')));
  assert.ok(out.initial.weeks.every(w=>w.lineup.some(p=>p.id===previous.id)));
});
