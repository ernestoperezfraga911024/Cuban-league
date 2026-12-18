'use strict';
// Public aggregates only. Never persist lineups, captain choices or balances.
const {prepare,fit,people,mean,check,season}=require('./model.cjs');
const {simulate}=require('./simulate.cjs');
const {readStats,read}=require('./feed.cjs');
const {upcoming}=require('../../director/round.mjs');
const {incompleteTeam}=require('../../director/core.mjs');
const HOUR=3600000,RUNS=100000;

function projection(rows,round,now,group=null){
 const {day,start}=round;
 check(Number.isInteger(day)&&day>=17&&day<=38&&now<start&&start-now<=30*HOUR,'Fuera de la previa');
 check(!rows.some(r=>r.matchday===day),'Ya hay resultados de esta jornada');
 const input=prepare(rows.filter(r=>r.matchday<day)),model=fit(input);
 let expected=model.teams.map(t=>t.expected(0));
 if(group){
  check(group.day===day&&Date.parse(group.kickoff)===start&&group.teams.length===people.length,'Otra jornada');
  const scores=people.map(p=>{
   const result=group.teams.find(t=>t.participant.id===p.id)?.result;
   check(result,'Falta un participante');
   const plan=result.xi||result.draft||incompleteTeam(result.own,result.shapes);
   check(Number.isFinite(plan?.total)&&plan.lineup.length>=1,'Sin plantilla evaluable');
   return plan.total;
  });
  // Normalize optimized XIs to the observed league level: managers may field
  // different players. Blend the relative strength, never add two captains.
  const center=mean(scores);
  expected=expected.map((base,i)=>0.4*base+0.6*(model.level+scores[i]-center));
 }
 const values=simulate(input,{runs:RUNS,single:expected});
 return {day,kickoff:new Date(start).toISOString(),saved:new Date(now).toISOString(),
  method:group?'xi-form':'form',closed:input.closed.length,
  teams:values.map(({id,next,title,podium})=>({id,points:next,win:title,podium}))};
}

function validate(archive){
 check(archive?.season===season&&archive.runs===RUNS&&Array.isArray(archive.rounds)&&
  archive.rounds.length>0&&archive.rounds.length<=22,'Archivo inválido');
 const days=new Set();
 for(const d of archive.rounds){
  check(Number.isInteger(d.day)&&d.day>=17&&d.day<=38&&!days.has(d.day)&&
   ['xi-form','form'].includes(d.method)&&Number.isInteger(d.closed)&&d.closed>=4&&d.closed<d.day&&
   Date.parse(d.saved)<Date.parse(d.kickoff)&&Date.parse(d.kickoff)-Date.parse(d.saved)<=30*HOUR,'Corte inválido');
  days.add(d.day);
  check(d.teams.length===people.length&&d.teams.every((t,i)=>t.id===people[i].id&&Number.isFinite(t.points)&&
   Number.isInteger(t.win)&&Number.isInteger(t.podium)&&t.win>=0&&t.win<=t.podium&&t.podium<=RUNS)&&
   d.teams.reduce((s,t)=>s+t.win,0)===RUNS&&d.teams.reduce((s,t)=>s+t.podium,0)===3*RUNS,'Tabla inválida');
 }
 return archive;
}

async function nextRound(now){
 const [publicData,slates]=await Promise.all([
  read('director_league_sports',{select:'calendar',season:'eq.2026-27',limit:'1'}),
  read('forecast_season_public',{select:'team,status,matchday:payload->matchday,home:payload->>home,away:payload->>away,season:payload->>season,kickoff_at:payload->>kickoff_at',limit:'20'})
 ]);
 const calendar=publicData[0]?.calendar||[];
 // A full, paired slate of 20 published clubs can also confirm a new date.
 const round=upcoming(slates,now,calendar);
 if(!round||round.day<17||round.start-now>30*HOUR)return null;
 const slate=slates.filter(r=>r.matchday===round.day&&r.status==='published');
 if(slate.some(r=>Date.parse(r.kickoff_at)<=now))return null;
 check(calendar.some(c=>c.day===round.day&&Date.parse(c.kickoff)===round.start)||
    (slate.length===20&&round.clubs.size===20&&Math.min(...slate.map(r=>Date.parse(r.kickoff_at)))===round.start),
    'Fecha sin confirmar');
 return round;
}

async function collect(round){
 let data,group;
 try{
  data=await require('../director-report.cjs').readSources();
  const packet=await require('../../director/league.mjs').sports(window.CUBAN_LEAGUE_SUPABASE,AbortSignal.timeout(20000));
  group=require('../director-daily.cjs').league({data,packet},Date.now());
 }catch(error){
  // Retry the full model first. Near kickoff, use the same historical model
  // for all 19 when the current squads or official calendar are incomplete.
  if(round.start-Date.now()>18*HOUR)throw error;
  console.warn('Sin cobertura completa del Director. Se usará el historial de Primera.');
 }
 const rows=data?.rows||await readStats();
 if(rows.some(r=>r.matchday===round.day))return null;
 return projection(rows,round,Date.now(),group);
}

module.exports={projection,validate,nextRound,collect};
if(require.main===module)(async()=>{
 const round=await nextRound(Date.now());
 check(round,'Sin jornada en ventana');
 const item=await collect(round);
 check(item,'Jornada iniciada');
 const archive=validate({season,runs:RUNS,rounds:[item]});
 process.stdout.write(JSON.stringify(archive,null,2)+'\n');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
