'use strict';
// Player-level walk-forward diagnostic. No manager lineups or prices.
// Consolidated scorecards may contain later corrections. Club and position
// mapping use the current public catalog. No hindsight action adjustments.
const {read}=require('./feed.cjs');
const {check,mean}=require('./model.cjs');
const {catalog}=require('../director-report.cjs');
const {timeline}=require('../../director/fixtures.mjs');
const {project,decode,unlistedStartCap}=require('../../director/projection.mjs');
const {forecastSignals}=require('../../director/round.mjs');
const {calibrator,threshold}=require('./player-tail.cjs');

async function snapshot(){
 const [forecasts,[m],[s]]=await Promise.all([
  read('forecast_history_public',{season:'eq.2026-27',matchday:'in.(13,14,15,16)',status:'eq.evaluated',
   select:'team,matchday,home,away,kickoff_at,prediction_published_at,players:prediction->players,candidates:prediction->candidates'}),
  read('mister_market_public',{league_id:'eq.649733',season:'eq.2026-27',select:'players:payload->players',limit:1}),
  read('director_league_sports',{season:'eq.2026-27',select:'scoring',limit:1})
 ]);
 return {forecasts,players:m.players.map(({id,position,club})=>({id,position,club})),scoring:s.scoring};
}

function evaluate({forecasts,players,scoring},days,strengths=[0,12,24,48,96]){
 const games=timeline(),lookup=new Map(catalog.players.map(p=>[p.misterId,p])),sample=[];
 for(const day of days){
  const fixtures=forecasts.filter(f=>f.matchday===day);
  const start=Math.min(...fixtures.map(f=>Date.parse(f.kickoff_at))),now=start-1;
  check(fixtures.length===20&&new Set(fixtures.map(f=>f.team)).size===20&&
    fixtures.every(f=>Date.parse(f.prediction_published_at)<Date.parse(f.kickoff_at)&&
     games.get(f.team+'/'+day)?.at===Date.parse(f.kickoff_at)),'Partidos sin validar');
  // Forecast for each club as archived before its own game. Cut all score
  // histories strictly before the first game of the round for both models.
  const signals=new Map(fixtures.map(f=>[f.team,forecastSignals(f)]));
  const raw=players.flatMap(p=>{
   const person=lookup.get(p.id),team=person?.clubId,signal=signals.get(team);
   if(!signal)return [];
   const probability=signal.odds.get(person.id)??signal.odds.get('mister-'+p.id)??null;
   const unlistedBy=probability===null?signal.sourceCount:0;
   const chance=unlistedBy?unlistedStartCap:probability===null ? .5 : probability/100;
   return [{...p,person,team,probability,unlistedBy,chance,fixture:games.get(team+'/'+day)}];
  });
  const out=project(raw,{scoring:{...scoring,at:new Date(now).toISOString()},round:{day,start},
   now,market:{season:'2026-27'},skipActions:true});
  const variants=strengths.map(k=>k?calibrator(out.players,k):p=>p.outcomes);
  for(const p of out.players){
   if(!p.supported||!p.outcomes||!(p.probability>=70))continue;
   check(p.history.every(g=>g.at<now&&g.day!==day),'Partido posterior al corte');
   const observed=decode(scoring.cards[p.id],p.team,games,Date.parse(scoring.at),0).find(g=>g.day===day);
   if(!observed||observed.role==='u')continue;
   sample.push({day,actual:observed.base??0,previous:p.scores.filter(v=>v>=threshold).length,
    values:variants.map(fn=>fn(p))});
  }
 }
 return sample;
}
function metrics(sample,cut=threshold){
 if(!sample.length)return null;
 const fixed=x=>+x.toFixed(6);
 return {n:sample.length,actual:sample.filter(s=>s.actual>=cut).length,
  models:sample[0].values.map((_,i)=>{
   const pred=sample.map(s=>s.values[i].reduce((a,[x,w])=>a+(x>=cut?w:0),0));
   const diff=sample.map((s,j)=>pred[j]-Number(s.actual>=cut));
   const pts=sample.map(s=>s.values[i].reduce((a,[x,w])=>a+x*w,0)-s.actual);
   return {expected:fixed(mean(pred)*sample.length),brier:fixed(mean(diff.map(v=>v*v))),
    mae:fixed(mean(pts.map(Math.abs))),bias:fixed(mean(pts))};
  })};
}
if(require.main===module)snapshot().then(data=>{
 for(const days of [[13,14],[15,16]]){
  const strengths=days[0]===13?[0,12,24,48,96]:[0,12];
  const sample=evaluate(data,days,strengths);
  console.log(JSON.stringify({days,strengths,overall:metrics(sample),one:metrics(sample.filter(s=>s.previous===1)),high:metrics(sample,15)}));
 }
});
module.exports={snapshot,evaluate,metrics};
