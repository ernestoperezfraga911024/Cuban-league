'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {plan,runMatchday}=require('../scripts/mister-market/matchday-worker.cjs');
const at='2026-12-21T23:30:00Z';
const day=17, dispatchId='matchday-00000000-0000-0000-0000-000000000001';
const fixtures=(n=10)=>Array.from({length:10},(_,i)=>({home:'home'+i,away:'away'+i,kickoff:i<n?'2026-12-21T20:00:00Z':null,status:i<n?'finished':'scheduled'}));
test('Miami evening is provisional even across UTC midnight, no same-day award or reusing an earlier reading',()=>{
 const target={day,played:9,phase:'playing',confirmedOn:null};
 assert.deepEqual([plan(target,fixtures(),at).read,plan(target,fixtures(),at).final],[true,false]);
 const pending={day,played:10,phase:'verifying',confirmedOn:'2026-12-21'};
 assert.equal(plan(pending,fixtures(),'2026-12-22T01:20:00Z').final,false);
 assert.equal(plan(pending,fixtures(),'2026-12-22T11:30:00Z').final,true);
 assert.equal(plan(pending,fixtures(9),at).phase,'retry');
 assert.equal(plan(target,fixtures(9),at).read,false);
});
test('a partial advance, a postponed match, unknown status and a live game are distinct',()=>{
 assert.equal(plan({day:23,played:0},fixtures(2),at).phase,'advanced');
 let games=fixtures(9);
 games[9].status='postponed';
 assert.equal(plan({day,played:8},games,at).phase,'postponed');
 for(const status of ['live','unknown']){
  games[9].status=status; assert.equal(plan({day,played:8},games,at).phase,'retry');
 }
 games[9]={...games[9],status:'scheduled',kickoff:'2026-12-21T23:50:00Z'};
 assert.equal(plan({day,played:8},games,at).phase,'retry');
 assert.throws(()=>plan({day},games.slice(1),at));
});
test('skip the private browser for a calendar-only day, discard moving evidence and keep tests private',async()=>{
 let calls=[],start=0,changed=false,pass=0;
 const state={at,targets:[{day,played:0}],test:false};
 const request=async(action,data)=>{calls.push([action,data]);return action==='begin'?state:{ok:true};};
 const options={mode:'sync',dispatchId,request,fixtures:async()=>fixtures(0),launch:async()=>{
  start++;return{newContext:async()=>({newPage:async()=>({})}),close:async()=>{}};
 },read:async()=>({officialXi:{}}),normalize:async()=>({playerGoals:{players:{one:0}}})};
 await runMatchday(options);
 assert.equal(start,0);
 assert.equal(calls.at(-1)[1].capture,null);
 options.fixtures=async()=>fixtures(changed&&pass++?9:10);
 changed=true;
 await assert.rejects(runMatchday(options),/fixtures_changed/);
 assert.equal(calls.at(-1)[0],'fail');
 changed=false;state.test=true;
 await assert.rejects(runMatchday(options),/plan_rejected/);
 await runMatchday({...options,mode:'test'});
 assert.equal(calls.at(-1)[0],'finish');
 assert.equal(calls.at(-1)[1].day,17);
 assert.equal(calls.at(-1)[1].matchJob,dispatchId.slice(9));
});
