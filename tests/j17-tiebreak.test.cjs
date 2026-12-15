'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {applyJ17Tiebreak}=require('../scripts/forecast/j17-tiebreak.cjs');
const f={season:'2026-27',matchday:17};
function score(probability,count,vote=null){
 const sources=['futbolfantasy','jornadaperfecta','comuniate'].map((id,i)=>({id,prediction:i<count?'starter':'alternative'}));
 sources.push({id:'predicted11',prediction:vote===null?'not_available':'consensus',ballots:vote===null?0:1,votes:vote});
 return {probability,assessment:{sources}};
}
const base={players:[{id:'a',alternative_id:'b'}],promotions:[]};
test('Only the visible J17 reserve wins at 0–5 points with strictly greater starter support',()=>{
 for(const [a,b,expected] of [[60,60,'b'],[60,55,'b'],[60,54,'a'],[70,69,'a'],[69,64,'b']]){
  const ev=new Map([['a',score(a,1,1)],['b',score(b,3,0)]]);
  const copy=structuredClone(ev);
  const result=applyJ17Tiebreak(f,base,ev);
  assert.equal(result.players[0].id,expected);
  assert.equal(result.players[0].alternative_id,expected==='b'?'a':'b');
  assert.deepEqual(ev,copy);
  for(const fixture of [{...f,matchday:16},{...f,matchday:18},{...f,season:'2027-28'}])
   assert.equal(applyJ17Tiebreak(fixture,base,ev),base);
 }
 for(const [vote,winner] of [[1,'a'],[0,'b'],[null,'b']]){
  const ev=new Map([['a',score(52,1,vote)],['b',score(49,2,vote===null?null:0)]]);
  assert.equal(applyJ17Tiebreak(f,base,ev).players[0].id,winner);
 }
});
test('Shared reserve goes to the largest gain, then smallest gap, then first slot. No starter is duplicated or recycled',()=>{
 for(const [n,p,expected] of [[0,54,'c'],[1,51,'c'],[1,52,'a']]){
  const ev=new Map([['a',score(52,1)],['b',score(49,3)],['c',score(p,n)],['d',score(54,0)]]);
  const players=[...base.players,{id:'c',alternative_id:'b'},{id:'d',alternative_id:'a'}];
  const r=applyJ17Tiebreak(f,{players,promotions:[]},ev);
  assert.deepEqual(r.promotions.map(x=>x.from),[expected]);
  assert.equal(new Set(r.players.map(p=>p.id)).size,3);
  assert.equal(r.players[2].id,'d');
 }
});
