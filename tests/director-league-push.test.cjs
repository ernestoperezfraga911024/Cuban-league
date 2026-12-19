'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {deviceRequest,sideFor,processBatch}=require('../director/league-notices.mjs');
const {deployment}=require('../scripts/director-last-package.cjs');
const {kinds}=require('../director/alerts.mjs');

const managers=Array.from({length:20},(_,i)=>({participantId:i+1,id:String(i+1),name:'M'+(i+1)}));
const board={managers,players:[{id:'p'}],events:[]};
const at='2026-12-19T13:00:00Z',date=at.slice(0,10);
const packet={at,date,marketAt:at,events:[],day:18,board};
test('public actions are allowlisted, require a valid device, and cannot control private or former teams',()=>{
  const body={id:2,action:'activate',enabled:kinds,limit:null,
    device:{endpoint:'https://web.push.apple.com/device',keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)}}};
  for(const patch of [{id:1},{id:20},{id:'2'},{action:'claim'},{action:'confirm'},{device:null},{enabled:[]},
    {limit:-1},{limit:0},{limit:1.2},{limit:'800'}])assert.equal(deviceRequest({...body,...patch}),null);
  assert.deepEqual(deviceRequest({action:'status',id:19}),{id:19,device:null});
  assert.deepEqual(Object.keys(deviceRequest({...body,rev:'other',keys:{},ticket:'fake'})).sort(),['device','enabled','id','limit']);
  for(const id of [1,20])assert.equal(sideFor(board,id),null);
  assert.equal(sideFor({managers:[...managers,managers[1]]},2),null);
  const files=deployment('director-league-push');
  assert.ok(files.some(f=>f.name==='director/league-notices.mjs'));
  assert.ok(files.every(f=>!f.content.includes('.mjs?v=')));
});
test('all 18 public profiles start silently, compare only their own team and isolate each phone',async()=>{
  let injured=false;
  const project=async(_,side)=>{
    const own=[{id:'p',name:side.name,ownerId:String(side.id),status:injured?'injured':null}];
    return {participantId:side.id,own,xi:{lineup:own,captain:own[0]},scoredAt:1,round:{day:18}};
  };
  for(let group=0;group<6;group++){
    const devices=[2,3,4].map(i=>({id:i+group*3,managerId:String(i+group*3),enabled:kinds}));
    devices.push({...devices[0],enabled:['captain']});
    let calls=0;
    const record=async(d,next)=>{calls++;d.baseline=next.state;d.lines=next.lines;return next.lines.length?'sent':'silent';};
    const batch={packet,devices,group,dry:false};
    injured=false;
    const dry=await processBatch({...batch,dry:true},record);
    assert.equal(dry.checked,3);assert.equal(dry.failed,0);assert.equal(calls,0);
    assert.equal((await processBatch(batch,record,project)).sent,0);assert.equal(calls,4);
    injured=true;
    batch.packet={...packet,events:managers.map(m=>({date,from:m.id,to:'1',amount:500,playerId:'p',name:m.name}))};
    const next=await processBatch(batch,record,project);
    assert.equal(next.projected,3);assert.equal(next.sent,3);
    for(const d of devices.slice(0,3))assert.deepEqual(d.lines,[
      'Te han fichado a M'+d.id+' por su cláusula.','M'+d.id+' se ha lesionado.']);
    assert.deepEqual(devices[3].lines,[]);
    assert.equal((await processBatch(batch,record,project)).sent,0);
  }
  await assert.rejects(processBatch({packet:{...packet,board:{...board,funds:{}}},devices:[],group:0}),/batch/);
});
