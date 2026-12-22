'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {classifyPeak,forecastValue,peakOutcomes}=require('../director/peaks.mjs');
const {project}=require('../director/projection.mjs');
const {breakdown}=require('../director/insights.mjs');
const {clubByCode,timeline}=require('../director/fixtures.mjs');
const {compare}=require('../director/lineups.mjs');
const {reprice}=require('../director/core.mjs');
const {quarter}=require('../director/coach.mjs');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b);
const games=values=>values.map((base,i)=>({base,day:i+1}));
const notes=games([2,3,3,4,4,4,5,10]);
test('8 notas, máximo 10, 6 sobre la mediana de las demás y 5 sobre la segunda, inclusive',()=>{
  const peak=classifyPeak(notes,{8:'g'},'MC');
  assert.deepEqual([peak.kind,peak.usual,peak.keep,peak.equivalent],['isolated',4,.25,5.5]);
  assert.equal(classifyPeak(notes.slice(1)).kind,'pending');
  assert.equal(classifyPeak(games([1,1,1,2,2,2,2,9])).kind,'normal');
  assert.equal(classifyPeak(games([5,5,5,5,5,5,5,10])).kind,'normal');
  assert.equal(classifyPeak([...notes,{day:9,base:6}]).kind,'repeat');
  assert.equal(classifyPeak(games([1,2,3,4,4,4,5,14,14]),{8:'g',9:'g'},'DF').keep,undefined);
  assert.equal(classifyPeak(notes,undefined,'MC').keep,.75);
  assert.equal(classifyPeak(notes,{8:'g',3:'unknown'},'MC').keep,.75);
  assert.equal(classifyPeak(notes,{8:'p',12:'g'},'MC').keep,.25);
  assert.equal(classifyPeak(notes,{8:'p',3:'g'},'MC').keep,.75);
});
test('evidencia ofensiva, penalti parado, paradas inusuales y muestra táctica suficiente',()=>{
  for(const pos of ['PT','DF','MC','DL']){
    assert.equal(classifyPeak(notes,{8:'ga'},pos).reason,'goal');
    assert.equal(classifyPeak(notes,{8:'gg',1:'p'},pos).reason,'goals');
    assert.equal(classifyPeak(notes,{8:'a'},pos).reason,'assist');
    assert.equal(classifyPeak(notes,{8:'a',1:'a'},pos).keep,.75);
  }
  const profile={role:'MP',n:6,stats:{target:1,keypasses:2}};
  assert.equal(classifyPeak(notes,{8:'g'},'MC',profile).reason,'shots');
  assert.equal(classifyPeak(notes,{8:'a'},'MC',profile).reason,'passes');
  assert.equal(classifyPeak(notes,{8:'a'},'MC',{...profile,n:5}).keep,.25);
  assert.equal(classifyPeak(notes,{8:'s'},'PT').reason,'penaltySave');
  const rows=[2,3,4,7].map((saves,i)=>({day:i+5,role:'s',metrics:{saves,minutes:90}}));
  assert.equal(classifyPeak(notes,{},'PT',null,{rows}).reason,'saves');
  assert.equal(classifyPeak(notes,{},'DF',null,{rows}).reason,'score');
  assert.equal(classifyPeak(notes,{},'PT',null,{rows:rows.slice(1)}).keep,.75);
});
const season='2026-27',now=Date.parse('2026-12-18T12:00Z'),team='valencia',calendar=timeline();
const codes=new Map(Array.from({length:1500},(_,i)=>[clubByCode(i),i]));
function run(chance,role,flags,other=[]){
  const values=['-1s','0s','3s','4s','5s','4s','5s','14'+role,'x',...other];
  const card=values.map((v,i)=>(i+1)+':'+v+':'+codes.get(calendar.get(team+'/'+(i+1)).opponent)).join(',');
  const scoring={season,at:new Date(now).toISOString(),cards:{42:card},highlights:{42:flags}};
  const p={id:'42',team,position:'MC',chance,probability:chance*100,fixture:{opponent:'sevilla',home:false}};
  return reprice(project([p],{scoring,market:{season},now,round:{day:17,start:now+1}}).players[0],12000000);
}
test('actúa una vez en las dos fórmulas y en los cuartiles, conserva notas, ceros, ausencias y capitanía',()=>{
  for(const chance of [.31,.7,.92])for(const role of ['s','b']){
    const p=run(chance,role,{8:'g'}),q=run(chance,role,{8:'g',1:'p'});
    assert.equal(p.peak.equivalent,6.5);
    assert.equal(p.chance,chance);
    assert.equal(p.byRole,chance<.7);
    assert.deepEqual(p.scores,[0,-1,3,4,5,4,5,14]);
    assert.equal(p.history[7].base,14);
    assert.equal(p.history[8].base,null);
    assert.equal(p.scenarios.unused,q.scenarios.unused);
    assert.ok(p.base<q.base);
    assert.ok(quarter(p,'bold').base<quarter(q,'bold').base);
    for(const dist of [p.outcomes,p.scenarios.outcomes]){
      near(dist.reduce((s,[x,w])=>s+w,0),1);
      assert.ok(dist.every(([x,w])=>Number.isInteger(x)&&w>0));
    }
    near(p.base,p.parts.reduce((s,x)=>s+x.value*x.weight/100,0));
    near(p.extra,p.outcomes.reduce((s,[x,w])=>s+w*(Math.round(x*1.5)-x),0));
    assert.match(breakdown(p),/Actuación aislada.*J8.*14 pts/);
    assert.match(breakdown(p),/6,50 pts/);
  }
  const repeat=run(.9,'s',{8:'g',10:'g'},['12s']);
  assert.equal(repeat.peak.kind,'repeat');
  assert.doesNotMatch(breakdown(repeat),/Actuación aislada/);
});
test('la mediana de medio punto se reparte antes del redondeo y se usa en simulaciones de IA',()=>{
  const peak=classifyPeak(games([1,1,1,3,4,4,4,5,15]),{9:'g'},'DL');
  assert.deepEqual(peakOutcomes(peak),[[15,.25],[3,.375],[4,.375]]);
  const cap=v=>Math.round(v*1.5);
  near(forecastValue(peak,15,cap),.25*23+.375*5+.375*6);
  const lineup=Array.from({length:11},(_,i)=>({id:String(i),team:'a',position:'DL',chance:1,supported:true,
    eligible:i===0,base:2,extra:1,mult:1.5,scenarios:{start:1,sub:0,unused:0},peak:i===0?peak:undefined,
    history:[{at:30,base:i?2:15,role:'s'}]}));
  const r={round:{day:18},scoredAt:1,shapes:[],own:lineup,xi:{lineup,captain:lineup[0],total:30}};
  const result=compare(r,new Map()).plans[0];
  near(result.mean,20+forecastValue(peak,15,cap));
  assert.equal(result.low,1);
});
