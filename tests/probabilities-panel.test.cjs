'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {native}=require('../scripts/panel-native.cjs');
const {panelSlot}=require('../scripts/probabilities/publish.cjs');
test('owned schedules skip the native worker, fail closed on errors',async()=>{
 for(const job of ['acts','ban','ball','crypt','prob'])for(const result of [true,false]){
  const run=await native(job,async (url,opt)=>{
   assert.match(url,/\/rpc\/cuban_native_schedule$/);
   assert.deepEqual(JSON.parse(opt.body),{kind:job});
   return Response.json(result);
  });
  assert.equal(run,result);
 }
 await assert.rejects(native('any'));
 await assert.rejects(native('acts',async()=>Response.json(1)));
 await assert.rejects(native('ban',async()=>new Response('',{status:400})));
});
test('extra probability slot is bounded and minute aligned',()=>{
 const now=Date.parse('2026-12-17T21:38:00Z'),due=String(now/1000);
 assert.equal(panelSlot(due,now+40000),'panel-'+due);
 for(const t of [now-60000,now+3600000])assert.equal(panelSlot(due,t),null);
 for(const bad of ['','abc',String(now/1000+1)])assert.equal(panelSlot(bad,now+10000),null);
});
