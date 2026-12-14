'use strict';
// Only the offline builder loads this module. Never ship a simulation to the browser.
const {createHash}=require('node:crypto');
const roster=require('../../league-roster.js').project(require('../../data.json'));
const people=roster.participants.filter(p=>p.active!==false);
const N=people.length,season=roster.currentSeason,days=38;
const groupDays=roster.champions.format.leagueMatchdays;
const groups=roster.champions.groups.map(g=>g.teams.map(name=>people.findIndex(p=>p.name===name)));
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const sd=a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)));};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const round=x=>Math.round(x*100)/100;
function random(seed){
 let s=seed>>>0;
 return ()=>{
  s=(s+0x6D2B79F5)>>>0;
  let t=Math.imul(s^s>>>15,1|s);
  t^=t+Math.imul(t^t>>>7,61|t);
  return ((t^t>>>14)>>>0)/4294967296;
 };
}
function check(condition,message){if(!condition)throw Error(message);}
function prepare(rows){
 check(season==='2026/27'&&N===19&&groups.length===4&&groups.flat().length===N&&
  new Set(groups.flat()).size===N&&!groups.flat().includes(-1),'Revisar formato de Primera');
 const byDay=new Map();
 for(const r of rows){
  if(r.published===false||r.participant_name===roster.withdrawal.name)continue;
  const i=people.findIndex(p=>p.name===r.participant_name),d=r.matchday;
  check(i>=0&&(!r.season||r.season===season)&&Number.isInteger(d)&&d>=1&&d<=days,'Participante o fecha desconocidos');
  check(Number.isSafeInteger(r.points)&&[r.goals,r.clean_sheets].every(x=>Number.isSafeInteger(x)&&x>=0)&&
   typeof r.negative_balance_no_score==='boolean'&&typeof r.has_postponed_matches==='boolean'&&
   (!r.negative_balance_no_score||r.points===0),'Datos de jornada inválidos');
  if(!byDay.has(d))byDay.set(d,Array(N).fill(null));
  check(!byDay.get(d)[i],'Fila duplicada');
  byDay.get(d)[i]=r;
 }
 const closed=[],partial=[];
 for(const d of [...byDay.keys()].sort((a,b)=>a-b)){
  const batch=byDay.get(d);
  check(batch.every(Boolean),'Jornada incompleta: J'+d);
  if(batch.some(r=>r.has_postponed_matches))partial.push(d);else closed.push(d);
 }
 check(closed.length>=4,'Faltan jornadas cerradas');
 return {byDay,closed,partial};
}
// An advanced fixture can already have a full published XI. Count each earned point
// once, and scale only the unplayed share, including the captain's exposure.
function shares(batch){
 const played=new Set();
 for(const r of batch)for(const p of r.lineup||[]){
  if(p.club_id&&Number.isFinite(p.displayed_points)&&p.displayed_points!==0)played.add(p.club_id);
 }
 check(played.size>0&&played.size<20,'Revisar avance de partidos aplazados');
 return batch.map(r=>{
  if(r.negative_balance_no_score)return 0;
  const xi=r.lineup;
  check(xi?.length===11&&xi.every(p=>p.club_id&&[1,1.5,2,3].includes(p.captain_multiplier)),'XI parcial sin verificar');
  const total=xi.reduce((a,p)=>a+p.captain_multiplier,0);
  return xi.reduce((a,p)=>a+(played.has(p.club_id)?0:p.captain_multiplier),0)/total;
 });
}
function historyPrior(){
 const archive=roster.historicalTables.seasonArchive.filter(x=>x.season<season).slice(-3);
 return people.map(p=>mean(archive.flatMap(y=>{
  const list=y.results.filter(r=>r.division===1&&Number.isFinite(r.points)&&r.points>0);
  const row=list.find(r=>r.name===p.name);
  return row?[(row.points-mean(list.map(r=>r.points)))/days]:[];
 })));
}
function bonus(r){
 const p=r.lineup?.find(x=>x.is_captain);
 if(!p||![1.5,2,3].includes(p.captain_multiplier)||!Number.isFinite(p.displayed_points))return 0;
 return p.displayed_points-Math.round(p.displayed_points/p.captain_multiplier);
}
// Estimate quality relative to the league, using stable IDs, not fuzzy names or
// € values. Unseen players regress to the positional prior. Keep the observed
// contribution of a transfer separate from the team's already earned results.
function squadSignal(batches,market,forecasts=[],health=[],now=Date.now()){
 if(!market)return null;
 require('../../market-core.js').validate(market);
 const age=now-Date.parse(market.capturedAt);
 if(age>72*3600000||age< -300000)return null;
 const catalog=new Map(require('../../catalog/players.json').players.map(p=>[String(p.mister_id),p.id]));
 const stats=new Map(),position=new Map(),prob=new Map(),status=new Map();
 const add=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v);};
 for(const rows of batches)for(const r of rows)for(const p of r.lineup||[]){
  if(!p.player_id||!Number.isFinite(p.displayed_points)||![1,1.5,2,3].includes(p.captain_multiplier))continue;
  const base=Math.round(p.displayed_points/p.captain_multiplier);
  add(stats,p.player_id,base); add(position,p.position,base);
 }
 if(stats.size<100)return null;
 for(const f of forecasts){
  const p=f.payload;
  if(f.status!=='published'||p?.season!=='2026-27'||p.team!==f.team||!(Date.parse(p.kickoff_at)>now)||
     Date.parse(p.kickoff_at)-now>10*86400000)continue;
  for(const x of [...p.players,...(p.candidates||[])])if(Number.isFinite(x.probability)&&!prob.has(x.id))prob.set(x.id,clamp(x.probability,0,100)/100);
 }
 for(const h of health){
  const p=h.payload,age=now-Date.parse(p?.source?.fetched_at);
  if(p?.season==='2026-27'&&h.player_id===p.id&&p.team===h.team&&age>=0&&age<=72*3600000)status.set(p.id,p.status);
 }
 const raw=people.map(person=>{
  const owner=market.managers.find(m=>m.participantId===person.id&&m.name===person.name);
  if(!owner)return null;
  const squad=market.players.filter(p=>p.ownerId===owner.id);
  if(!squad.length)return null;
  const options={PT:[],DF:[],MC:[],DL:[]};
  for(const p of squad){
   const id=catalog.get(p.id),values=stats.get(id)||[],prior=mean(position.get(p.position)||[4]);
   const form=values.length?0.65*mean(values)+0.35*mean(values.slice(-5)):prior;
   const base=prior+(form-prior)*values.length/(values.length+5);
   const availability=status.get(id)==='injured'?0.25:status.get(id)==='doubt'?0.78:1;
   const start=prob.has(id)?0.35+0.65*prob.get(id):0.85;
   options[p.position].push([base,base*Math.min(availability,start)]);
  }
  // Optimal feasible XI among shapes actually used in this competition.
  return [0,1].map(k=>{
   const scores=Object.fromEntries(Object.entries(options).map(([pos,a])=>[pos,a.map(x=>x[k]).sort((a,b)=>b-a)]));
   let best=-Infinity;
   for(let df=3;df<=5;df++)for(let mc=2;mc<=6;mc++){
    const dl=10-df-mc;
    if(dl<0||dl>4)continue;
    const xi=[...scores.PT.slice(0,1),...scores.DF.slice(0,df),...scores.MC.slice(0,mc),...scores.DL.slice(0,dl)];
    // An uncovered slot gets no points, never a second goalkeeper.
    best=Math.max(best,xi.reduce((x,y)=>x+y,0)+Math.max(0,...xi));
   }
   return best;
  });
 });
 if(raw.some(x=>!x||!x.every(Number.isFinite)))return null;
 const centers=[0,1].map(k=>mean(raw.map(a=>a[k])));
 return {values:raw.map(a=>a.map((x,k)=>round(clamp(x-centers[k],-12,12)))),predicted:prob.size,health:status.size};
}
function fit(input,squad=null){
 const batches=input.closed.map(d=>input.byDay.get(d)),t=batches.length;
 const valid=batches.map(batch=>batch.filter(r=>!r.negative_balance_no_score));
 check(valid.every(batch=>batch.length>=N/2),'Muestra insuficiente');
 const common=valid.map(batch=>mean(batch.map(r=>r.points)));
 const level=0.5*mean(common)+0.5*mean(common.slice(-5)),prior=historyPrior();
 const captain=batches.map(batch=>mean(batch.map(bonus)));
 const deviations=people.map((_,i)=>batches.flatMap((b,d)=>b[i].negative_balance_no_score?[]:[b[i].points-common[d]]));
 const pooled=Math.max(1,Math.sqrt(mean(deviations.map(a=>sd(a)**2))));
 const teams=people.map((p,i)=>{
  const a=deviations[i],n=a.length;
  const cap=mean(batches.map((b,d)=>bonus(b[i])-captain[d]));
  // Nested samples are a weighted average, not extra games. Captain points
  // already count in totals, so only a small residual enters the profile.
  const recent=0.5*mean(a)+0.3*mean(a.slice(-5))+0.2*mean(a.slice(-10));
  const strength=(n*recent+2*prior[i]+0.04*n*(cap-mean(a)*0.15))/(n+10);
  const spread=Math.sqrt((n*sd(a)**2+12*pooled**2)/(n+12));
  const chance=(t-n+0.1)/(t+20);
  const expected=h=>{
   const weight=squad?0.25*Math.exp(-h/5):0;
   const signal=squad?.values[i][h===0?1:0]||0;
   return level+strength*(1-weight)+weight*signal;
  };
  return {id:p.id,mean:mean(batches.map(b=>b[i].points)),expected,spread,chance,uncertainty:pooled/Math.sqrt(n+10)};
 });
 // Draw all 19 observations from the same historical round. Reassign the
 // centered residual triples to preserve matchday shocks and goal/CS dependence.
 const pool=valid.map((batch,d)=>batch.map(r=>[(r.points-common[d])/pooled,r.goals,r.clean_sheets]));
 const poolScale=sd(pool.flat().map(x=>x[0]))||1;
 for(const batch of pool)for(const x of batch)x[0]/=poolScale;
 return {teams,level,common,pool,pooled};
}
module.exports={people,N,season,days,groupDays,groups,mean,sd,hash,round,random,check,prepare,shares,squadSignal,fit};
