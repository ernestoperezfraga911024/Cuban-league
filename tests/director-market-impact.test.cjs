'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {impact}=require('../director/market-impact.mjs');
const {bestXI}=require('../director/core.mjs');
const shapes=new Map([['4-4-2',[1,4,4,2]]]);
const make=(id,position,base=3)=>({id,name:id,position,base,supported:true,chance:.9,
  probability:90,mult:2,eligible:false,extra:0,value:6e6,cost:12e6,scores:[base,base,base],
  history:Array.from({length:10},(_,i)=>({day:i+1,role:i?'s':'b',base:i?base:0})),
  outcomes:[[base-2,.5],[base+2,.5]]});
const squad=prefix=>'PT DF DF DF DF MC MC MC MC DL DL'.split(' ').map((pos,i)=>make(prefix+i,pos));
const own=squad('p');
const r={own,round:{day:17},deals:[],players:own,shapes};
function measure(lineup,adds=[]){
  const xi=bestXI(lineup,shapes);
  return {xi,sum:xi.total,weeks:[],adds};
}

test('equal shared slots cancel, including their historical gaps and captain',()=>{
  const team=own.map(p=>({...p,history:[]}));
  const baseline=measure(team);
  assert.equal(impact(r,baseline,baseline).win,null);
  const a=measure([...team.slice(0,10),make('a','DL',3)]);
  const b=measure([...team.slice(0,10),make('b','DL',3)]);
  const x=impact(r,a,b);
  assert.deepEqual(x,impact(r,structuredClone(a),b));
  // Four equally likely combinations, two ties, one strict win.
  assert.ok(Math.abs(x.win-.25)<.035);
  assert.equal(impact(r,a,null).trials,0);
  assert.equal(impact(r,{...a,weeks:[null]},b).win,null);
  assert.equal(impact(r,{...a,sum:null},b).win,null);
  assert.equal(impact(r,a,baseline).win,null);
});

test('a shared player receives one draw when captaincy moves, with rounded bonuses and negative scores',()=>{
  const first=own.map(p=>({...p}));
  first[1]={...first[1],base:1,mult:1.5,extra:1,eligible:true,outcomes:[[-1,.5],[3,.5]]};
  const base=measure(first.map(p=>({...p,eligible:false})));
  const leader=measure(first);
  // -1 becomes -1 (tie), 3 becomes 5 (win). Independent samples would
  // incorrectly give a 25% chance of losing this comparison.
  assert.ok(Math.abs(impact(r,leader,base).win-.5)<.035);
  assert.equal(impact(r,base,leader).win,0);
  assert.equal(impact(r,{...leader,xi:{...leader.xi,lineup:first.slice(1)}},base).win,null);
});

test('two clauses on one opponent are evaluated jointly, ignoring free signings and not spending the proceeds',()=>{
  const a=squad('a').map(p=>({...p,ownerId:'A',owner:'Alfa'}));
  const v=[...a,make('a11','DL',1),make('a12','DL',2)].map(p=>({...p,ownerId:'A',owner:'Alfa'}));
  const free={...make('free','DL'),free:true,ownerId:null};
  const all={...r,deals:[...v,free],players:[...own,...v,free]};
  const before=measure(own);
  const plan=measure(own,[v[9],v[10],free]);
  const copy=structuredClone(all);
  const x=impact(all,plan,before);
  assert.deepEqual(x.rivals,[{name:'Alfa',loss:3,income:24e6,players:['a9','a10']}]);
  assert.deepEqual(impact(all,{...plan,adds:plan.adds.map(q=>({...q,replay:true}))},before).rivals,[]);
  assert.equal(impact({...all,deals:a,players:[...own,...a]},plan,before).rivals[0].loss,null);
  const later=impact(all,{...plan,weeks:[plan.xi],sum:plan.sum*2},null,{now:Date.parse('2026-12-17')});
  assert.ok(later.rivals[0].loss>3);
  assert.deepEqual(all,copy);
});
