'use strict';
const {N,people,mean,prepare,fit,round}=require('./model.cjs');
const {simulate}=require('./simulate.cjs');
// Replay contiguous closed dates. Never use the latest squad, provisional scores
// or later captain choices to explain an earlier result.
function replay(rows,{runs=5000,steps=3}={}){
 const input=prepare(rows),perDay=[],scores=[];
 let last=0;
 while(input.closed.includes(last+1))last++;
 for(let cut=5;cut<last;cut++){
  const past=prepare(rows.filter(r=>r.matchday<=cut)),fitAtCut=fit(past);
  const actual=input.byDay.get(cut+1);
  const estimates=fitAtCut.teams.map(t=>t.expected(0)*(1-t.chance));
  const simple=fitAtCut.teams.map(t=>t.mean);
  const errors=values=>mean(values.map((x,i)=>Math.abs(x-actual[i].points)));
  perDay.push([cut+1,errors(estimates),errors(simple)]);
  const end=cut+steps;
  if(end>last||end>=38)continue;
  const totals=people.map((p,i)=>{
   const total=[0,0,0];
   for(let day=1;day<=end;day++){
    const r=input.byDay.get(day)[i];
    total[0]+=r.points;total[1]+=r.goals;total[2]+=r.clean_sheets;
   }
   return {i,total};
  }).sort((a,b)=>b.total[0]-a.total[0]||b.total[1]-a.total[1]||b.total[2]-a.total[2]||a.i-b.i);
  const rank=people.map((_,i)=>totals.findIndex(t=>t.i===i));
  const brier=baseline=>{
   const result=simulate(past,{runs,baseline,horizon:end});
   return ['title','podium','down'].map((key,k)=>mean(result.map((r,i)=>(r[key]/runs-Number([rank[i]===0,rank[i]<3,rank[i]>=15][k]))**2)));
  };
  scores.push([brier(false),brier(true)]);
 }
 return {from:6,to:last,observations:perDay.length*N,steps,cuts:scores.length,runs,
  mae:['model','mean'].map((_,j)=>round(mean(perDay.map(t=>t[j+1])))),
  brier:['model','mean'].map((_,j)=>[0,1,2].map(k=>Number(mean(scores.map(s=>s[j][k])).toFixed(5))))};
}
module.exports={replay};
if(require.main===module)require('./feed.cjs').readStats().then(rows=>console.log(replay(rows)));
