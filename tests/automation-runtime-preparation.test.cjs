'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {ensureRuntime,runtimeReady}=require('../scripts/forecast/runtime-setup.cjs');
const {runnerOptions}=require('../scripts/forecast/runner-options.cjs');
test('working pinned runtime is reused without invoking npm',async()=>{
  assert.equal(await runtimeReady(path.resolve(__dirname,'..')),true);
  const result=await ensureRuntime(path.resolve(__dirname,'..'),{install:()=>assert.fail('Existing installation must not be replaced')});
  assert.deepEqual(result,{status:'reused',installed:false});
});
test('missing runtime is restored once and checked again; failure is never presented as ready',async()=>{
  let ready=false,installs=0,checks=0;
  const options={probe:async()=>{checks++;return ready;},install:async()=>{installs++;ready=true;}};
  assert.deepEqual(await ensureRuntime('/test',options),{status:'restored',installed:true});
  assert.equal(installs,1);assert.equal(checks,2);
  await ensureRuntime('/test',options);assert.equal(installs,1);
  await assert.rejects(ensureRuntime('/test',{probe:async()=>false,install:async()=>{throw Error('Registry unreachable');}}),/Registry unreachable/);
  await assert.rejects(ensureRuntime('/test',{probe:async()=>false,install:async()=>{}}),/incomplete/);
});
test('preparation cannot open a run and team scope rejects empty, duplicate, unknown arguments',()=>{
  assert.deepEqual(runnerOptions(['--prepare-only']),{prepareOnly:true});
  const options=runnerOptions(['--file-bridge','--existing-run','season-test','--teams','celta,real-madrid']);
  assert.deepEqual(options.teams,['celta','real-madrid']);assert.equal(options.fileMode,true);
  for(const args of [
    ['--prepare-only','--existing-run','season-test'],['--prepare-only','--teams','celta'],
    ['--existing-run','season-test','--teams',''],['--existing-run','season-test','--teams','celta,celta'],
    ['--existing-run','season-test','--teams','celta;rm'],['--existing-run','season-test','--teams'],
    ['--existing-run','season-test','--teams','celta','--teams','rayo-vallecano'],
    ['--existing-run','season-test','--ignore-closures']
  ])assert.throws(()=>runnerOptions(args));
});
