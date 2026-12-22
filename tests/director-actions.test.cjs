'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {actionData}=require('../director/action-data.mjs');
const {actionProfile,moved}=require('../director/actions.mjs');
const {predictActions}=require('../director/action-predict.mjs');
const {project}=require('../director/projection.mjs');
const {timeline,clubByCode}=require('../director/fixtures.mjs');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);
const avg=dist=>dist.reduce((s,[x,p])=>s+x*p,0);
const season=actionData.season, now=actionData.generatedAt, round={day:actionData.day,start:actionData.cut};
const all=Object.entries(actionData.players);
function player([id,a],chance=.8){
  return {id,team:a.club,position:a.pos,fixture:{home:a.home,opponent:a.opp},chance,probability:100*chance};
}
test('cada perfil es agregado, coincide con su predicción de referencia y no incluye propietario o precio',()=>{
  assert.ok(all.length>0&&actionData.training>=200&&now<round.start);
  for(const row of all){
    const [id,a]=row;
    assert.match(id,/^\d+$/);
    assert.ok(!('ownerId' in a||'owner' in a||'price' in a||'value' in a||'name' in a));
    const p=player(row);
    const v=actionProfile(p,round,now,season,5,a.base);
    close(v.delta,(a.actions-a.base)*p.chance);
    close(v.contextDelta+v.actionDelta,v.delta);
    if(a.cleanN<3)assert.equal(a.cleanAvg,null);
    if(a.pointsN<6)assert.equal(a.five,null);
  }
});
test('no usa datos futuros, caducados, sin pronóstico por omisión o con identidad incompatible',()=>{
  const p=player(all[0]),calc=(q={},when=now,fixture=round,s=season)=>actionProfile({...p,...q},fixture,when,s,5,5);
  for(const q of [{chance:0},{status:'suspended'},{status:'injured'},{unlistedBy:3},{team:'otro'},
     {fixture:{...p.fixture,home:!p.fixture.home}},{position:'otra'},{id:'no'}])assert.equal(calc(q),null);
  assert.equal(calc({},now-1),null);
  assert.equal(calc({},round.start),null);
  assert.equal(calc({},now,round,'otra'),null);
  assert.equal(calc({},now,{start:round.start+1,day:round.day+8}),null);
  const q=calc({},round.start+1,{start:round.start+604800000,day:round.day+1});
  close(q.delta,calc().delta*7/8);
  assert.equal(predictActions(actionData,all[0][1],3,'no',true),null);
});
test('el reparto en puntuaciones enteras conserva la media y el redondeo con negativos',()=>{
  const d=[[-2,.1],[0,.4],[5,.5]];
  for(const delta of [-2.3,-.11,0,1,1.234]){
    const updated=moved(d,delta);
    assert.ok(updated.every(([x,p])=>Number.isInteger(x)&&p>0));
    close(updated.reduce((s,[,p])=>s+p,0),1);close(avg(updated),avg(d)+delta);
  }
});
test('el ajuste va una vez al titular, conserva suplencia y ausencia, y el extra ×1,5 se redondea por resultado',()=>{
  const [id,a]=all.find(([,x])=>timeline().has(x.club+'/1'));
  const codes=new Map(Array.from({length:1500},(_,i)=>[clubByCode(i),i]));
  const card=['3s','-1s','2b','x'].map((x,i)=>[i+1,x,codes.get(timeline().get(a.club+'/'+(i+1)).opponent)].join(':')).join(',');
  for(const chance of [.61,.7,.9,1]){
    const p=player([id,a],chance);
    const options={round,now,scoring:{at:new Date(now).toISOString(),season,cards:{[id]:card}},market:{season},includeReference:true};
    const get=skipActions=>project([p],{...options,skipActions}).players[0];
    const old=get(true),fresh=get(false),delta=fresh.actionProfile.delta;
    close(fresh.base,old.base+delta);
    close(avg(fresh.outcomes),fresh.base);
    close(fresh.previousBase,old.previousBase+delta);
    close(fresh.premiums[3],2*fresh.base);
    close(fresh.premiums[1.5],fresh.outcomes.reduce((s,[x,m])=>s+m*(Math.round(1.5*x)-x),0));
    for(const k of ['start','sub','unused'])close(old.scenarios[k],fresh.scenarios[k]);
    close(avg(fresh.scenarios.outcomes),avg(old.scenarios.outcomes)+delta);
  }
});

test('el nuevo cierre usa su propio ajuste sin contaminar predicciones anteriores ni el entrenamiento',()=>{
  const [id,a]=all.find(([,x])=>timeline().has(x.club+'/1'));
  const p=player([id,a],1),codes=new Map(Array.from({length:1500},(_,i)=>[clubByCode(i),i]));
  const cards={[id]:'1:4s:'+codes.get(timeline().get(a.club+'/1').opponent)};
  const refresh={...actionData,generatedAt:now+1000,players:{[id]:{...a,actions:a.actions+1}}};
  const scoring={at:new Date(now).toISOString(),season,cards,actionHistory:{model:refresh}};
  const get=(time,skipActions=false)=>project([p],{scoring,market:{season},round,now:time,skipActions}).players[0];
  close(get(now+1000).base,get(now).base+1);
  assert.equal(get(now).actionProfile.generatedAt,now);
  assert.equal(get(now+1000).actionProfile.age,0);
  assert.equal(get(now+1000,true).actionProfile,undefined);
  close(get(now+1000,true).base,get(now,true).base);
});
test('el manifiesto exige cierre y excluye jornadas abiertas y datos de gestión',()=>{
  const {manifest}=require('../scripts/director-training.cjs');
  const at=Date.parse('2026-12-22T17:00Z'),iso=new Date(at).toISOString();
  const scoring={season,at:iso,cards:{20346:'1:4s:4,17:3s:8'},ownerId:123,actionHistory:{rounds:[]}};
  const calendar=[{day:18,kickoff:'2027-01-02T13:00Z',games:[['levante','valencia','2027-01-02T13:00Z']]}];
  assert.throws(()=>manifest({scoring,calendar},at),/closure/);
  scoring.actionHistory={rounds:[{day:16},{day:17,at:iso,players:{}}],
    closed:[{day:17,games:[['valencia','espanyol','2026-12-19T15:15Z']]}]};
  const a=manifest({scoring,calendar},at);
  assert.equal(a.day,17);assert.equal(a.candidates[0].day,18);
  assert.equal(a.fixtures.filter(g=>g[0]===23).length,2);
  assert.equal(a.fixtures.some(g=>g[0]===18),false);
  assert.equal(JSON.stringify(a).includes('ownerId'),false);
  assert.throws(()=>manifest({scoring,calendar},at-1),/closure/);
});
