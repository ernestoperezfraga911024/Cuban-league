'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {runSeason}=require('../scripts/forecast/season-workflow.cjs');
function scenario(){
  const at=new Date().toISOString(),calls=[],expected=['closed-home','closed-away','open-home','open-away'];
  const run={key:'season-test',slot_at:at,started_at:at,expected};
  const attempts=[{team:'closed-home',outcome:'saved'},{team:'closed-away',outcome:'published'}];
  const gateway={runKey:run.key,recoveryRequest:null,
    state:async team=>{calls.push(['state',team]);return {run,observed_at:at,attempts:structuredClone(attempts)};},
    plan:async team=>{calls.push(['plan',team]);return {run_key:run.key,teams:expected.map(team=>({team,fixture:{key:'fixture-'+team}}))};},
    roster:async team=>{calls.push(['roster',team]);return [];},
    finish:()=>assert.fail('A scoped pass must not close or rewrite the full run'),
    save:()=>assert.fail('Deferred review must not save'),deliver:()=>assert.fail('Excluded saved draft must not deliver'),
    block:()=>assert.fail('An exclusion must not become a terminal block')};
  return {at,calls,expected,run,attempts,gateway};
}
test('mixed run reads only selected clubs, preserves frozen saved/terminal clubs and keeps full denominator',async()=>{
  const s=scenario(),before=structuredClone({run:s.run,attempts:s.attempts}),read=[],events=[];
  const result=await runSeason({gateway:s.gateway,teams:['open-away','open-home'],
    makeCollector:async()=>({reader:{close(){},stats(){return{downloads:read.length};}},collector:{collect:async item=>{read.push(item.team);return {team:item.team};}}}),
    reviewTeam:async()=>({deferred:true,reason:'Synthetic review pending'}),onEvent:async e=>events.push(e)});
  assert.deepEqual(read,['open-home','open-away']);
  assert.deepEqual(s.calls.filter(c=>c[1]!==undefined).map(c=>c[1]).filter(t=>t.startsWith('closed')),[]);
  assert.deepEqual(result.excluded_teams,['closed-home','closed-away']);assert.equal(result.expected,4);
  assert.equal(result.counts.saved,1);assert.equal(result.counts.published,1);assert.equal(result.counts.missing,2);
  assert.equal(result.verified_publications,0);assert.equal(result.publication_complete,false);assert.equal(result.finish,null);
  assert.deepEqual(s.run.expected,before.run.expected);assert.deepEqual(s.attempts,before.attempts);
  assert.deepEqual(events.map(e=>e.team),read);
});
test('invalid selected set stops before club plans, source reads or mutations',async()=>{
  for(const teams of [[],['foreign'],['open-home','open-home']]){
    const s=scenario();
    await assert.rejects(runSeason({gateway:s.gateway,teams,makeCollector:()=>assert.fail('No reading')}),/subset/);
    assert.deepEqual(s.calls,[['state',undefined]]);
  }
});
