'use strict';
// Run outside the website. Provide a private snapshot {scoring,market,rows,past,calendar}.
// Reconstruct a T-1h prediction. Never substitute a later forecast or a current
// injury/price. Historical ownership, archived edits and team changes are unknown.
const {gameModel}=require('./director-report.cjs');
const {prepare,reprice}=require('../director/core.mjs');
const {decode}=require('../director/projection.mjs');
const {timeline}=require('../director/fixtures.mjs');
const raw=require('../catalog/players.json');
const catalog={players:raw.players.map(p=>({id:p.id,clubId:p.club_id,misterId:p.mister_id})),
  clubsById:new Map(raw.clubs.map(c=>[c.id,c]))};
function errors(group){
  const measures={n:group.length};
  if(!group.length)return measures;
  const mean=xs=>+(xs.reduce((sum,v)=>sum+v,0)/xs.length).toFixed(3);
  for(const key of ['old','average','next']){
    if(group.some(x=>x[key]==null))continue;
    const diff=group.map(x=>x[key]-x.actual);
    measures[key]={mae:mean(diff.map(Math.abs)),bias:mean(diff),rmse:+Math.sqrt(mean(diff.map(x=>x*x))).toFixed(3)};
  }
  return measures;
}
function historical({scoring,market,rows,past,calendar=[]},days){
  const games=timeline(past,calendar);
  const all=[];
  for(const day of days){
    const fixtures=[...games].filter(([,g])=>g.day===day);
    if(fixtures.length!==20)throw Error('incomplete_calendar');
    const start=Math.min(...fixtures.map(([,g])=>g.at)),lock=start-3600000;
    const clubs=new Map();
    for(const [key,g] of fixtures){
      const team=key.split('/')[0],odds=new Map();
      const r=past.find(r=>r.matchday===day&&r.team===team&&Date.parse(r.prediction_published_at)<=lock);
      if(r?.players?.length===11)for(const p of [...r.players,...(r.candidates||[])]){
        if(p.id&&Number.isFinite(p.probability)&&p.probability>=0&&p.probability<=100)odds.set(p.id,p.probability);
      }
      clubs.set(team,{...g,odds});
    }
    const previous=rows.filter(r=>r.matchday<day&&Date.parse(r.updated_at)<=lock);
    const input={market,catalog,model:gameModel(previous),round:{day,start:lock,clubs},rows:previous,
      past:past.filter(r=>Date.parse(r.kickoff_at)+7200000<lock),now:lock,calendar};
    const old=prepare(input).players;
    const next=prepare({...input,scoring:{...scoring,at:new Date(lock).toISOString()}});
    if(!next.scoredAt)throw Error('no_scorecards');
    next.players.forEach((p,i)=>{
      const observed=decode(scoring.cards[p.id],p.team,games,Date.parse(scoring.at),0).find(g=>g.day===day);
      if(!observed||observed.role==='u'||!p.parts)return;
      const older=old[i];
      if(older.id!==p.id||p.history.some(h=>h.at>=lock||h.day===day))throw Error('bad_cut');
      all.push({day,old:older.supported?older.base:null,next:p.base,average:p.average,
        eligible:reprice(p,1).eligible,hasOdds:p.probability!==null,actual:observed.base??0,missed:observed.base===null});
    });
  }
  return all;
}
function evaluate(data,days){
  const all=historical(data,days);
  const played=all.filter(p=>!p.missed),paired=played.filter(p=>p.old!==null);
  return {days,all:errors(all),includingMissed:errors(all.filter(p=>p.old!==null&&p.eligible)),played:errors(played),paired:errors(paired),candidates:errors(played.filter(p=>p.eligible)),
    pairedCandidates:errors(paired.filter(p=>p.eligible)),withForecast:errors(played.filter(p=>p.hasOdds)),
    byDay:days.map(day=>[day,errors(played.filter(p=>p.day===day))])};
}
if(require.main===module){
  const [file,...days]=process.argv.slice(2);
  console.log(JSON.stringify(evaluate(JSON.parse(require('fs').readFileSync(file)),days.map(Number)),null,2));
}
module.exports={evaluate,historical,errors};
