'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {scenario,movements}=require('../director/market-scenario.mjs');
const m=1000000;
const capturedAt=Date.parse('2026-12-17T20:00Z');
const own=['new','mid','back'].map(id=>({id,name:id,own:true,ownerId:'user'}));
const deals=['star','def'].map(id=>({id,name:id,own:false,ownerId:'peer'}));
const r={participantId:9,capturedAt,own,deals,players:[...own,...deals]};
const market={managers:[{id:'user',participantId:9}],history:{events:[
  {date:'2026-12-17',from:'user',to:'peer',amount:151500000,playerId:'star'},
  {date:'2026-12-17',from:'peer',to:'user',amount:141594000,playerId:'new'},
  {date:'2026-12-14',from:'user',to:'peer',amount:100,playerId:'star'},
  {date:'2026-12-04',from:'else',to:'peer',amount:50,playerId:'def'},
  {date:'2026-10-12',from:'user',to:'peer',amount:75,playerId:'def'}
]}};
const ids=a=>a.map(p=>p.id);
test('selected events are directional, current, unique and limited to the profile',()=>{
  assert.deepEqual(ids(movements(r,market)),['star','new']);
  assert.deepEqual(movements({...r,participantId:10},market),[]);
  assert.deepEqual(movements(r,{...market,history:null}),[]);
});
test('a settled release and its replacement are reversed only in the reference XI',()=>{
  const moves=movements(r,market),saved=structuredClone(r);
  for(const args of [{cash:9906000},{cash:0,prior:true}]){
    const s=scenario(r,{moves,...args});
    assert.equal(s.budget,9906000);
    assert.deepEqual(ids(s.original),['mid','back','star']);
    assert.deepEqual(ids(s.weakened),['mid','back']);
    assert.deepEqual(ids(s.current),ids(own));
    assert.deepEqual(ids(s.pool),ids(own));
    const alt=scenario(r,{moves,...args,rewind:true});
    assert.equal(alt.budget,151500000);
    assert.deepEqual(ids(alt.pool),['mid','back']);
    assert.deepEqual(ids(alt.r.own),ids(alt.pool));
    assert.equal(alt.r.deals.at(-1).replay,true);
    assert.equal(alt.r.deals.at(-1).cost,141594000);
    assert.deepEqual(alt.excluded,['star']);
  }
  assert.deepEqual(r,saved);
});
test('multiple losses, planned sales, rounding, debt and reserve never count as two credits',()=>{
  const moves=[...movements(r,market),{id:'mid',amount:6*m,kind:'loss'},{id:'back',amount:m,kind:'sale'}];
  const draft={cash:-2*m,margin:10000,reserve:3*m,income:2*m,moves};
  const s=scenario(r,draft);
  assert.equal(s.budget,3990000);
  assert.deepEqual(ids(s.weakened),['back']);
  assert.deepEqual(ids(s.pool),['new']);
  assert.deepEqual(ids(s.original),['mid','back','star']);
  assert.ok(scenario(r,{...draft,keep:['mid']}).error);
  assert.ok(scenario(r,{...draft,moves:[...moves,moves[0]]}).error);
  assert.ok(scenario(r,{...draft,cash:null}).error);
  assert.ok(scenario(r,{...draft,income:-1}).error);
});
