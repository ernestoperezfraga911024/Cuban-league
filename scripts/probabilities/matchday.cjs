'use strict';
// Public aggregates only. Never persist lineups, captain choices or balances.
const {people,random,round:rounded,check,season}=require('./model.cjs');
const {read}=require('./feed.cjs');
const {calibrator}=require('./player-tail.cjs');
const {upcoming}=require('../../director/round.mjs');
const {incompleteTeam}=require('../../director/core.mjs');
const HOUR=3600000,RUNS=100000;

// Verify the Director's original projection first. Apply the captain's
// multiplier to each possible score (including negatives), never to the mean.
function distributions(plan,seen,adjust=p=>p.outcomes){
 check(plan?.lineup?.length>0&&plan.lineup.length<=11&&
  (!plan.captain||plan.lineup.some(p=>p.id===plan.captain.id)),'Once inválido');
 let original=0,expected=0;
 const players=plan.lineup.map(p=>{
  check(p.id&&!seen.has(p.id)&&p.outcomes?.length,'Futbolista repetido o sin proyección');
  seen.add(p.id);
  const mult=p.id===plan.captain?.id?p.mult:1;
  check([1,1.5,2,3].includes(mult),'Multiplicador inválido');
  let total=0;
  for(const [points,weight] of p.outcomes){
   check(Number.isInteger(points)&&Number.isFinite(weight)&&weight>=0,'Distribución inválida');
   total+=weight;original+=Math.round(points*mult)*weight;
  }
  check(Math.abs(total-1)<1e-7,'Distribución incompleta');
  total=0;
  const scores=adjust(p).map(([points,weight])=>{
   check(Number.isInteger(points)&&Number.isFinite(weight)&&weight>=0,'Distribución inválida');
   const value=Math.round(points*mult);
   expected+=value*weight;
   total+=weight;
   return {value,until:total};
  });
  check(Math.abs(total-1)<1e-7,'Distribución incompleta');
  scores.at(-1).until=1;
  return scores;
 });
 check(Math.abs(plan.total-original)<1e-6,'El total no coincide con el Director');
 return {players,points:rounded(expected)};
}

function simulateXI(plans,day,adjust){
 const seen=new Set(),rng=random(167711+day);
 const teams=plans.map((plan,i)=>{
  const sums=new Int32Array(RUNS);
  const {players,points}=distributions(plan,seen,adjust);
  for(const scores of players){
   for(let k=0;k<RUNS;k++){
    const draw=rng();let j=0;
    while(scores[j].until<=draw)j++;
    sums[k]+=scores[j].value;
   }
  }
  return {id:people[i].id,points,slots:plan.lineup.length,sums,win:0,podium:0};
 });
 // Goals and clean sheets are unknown before kickoff. Break simulated ties
 // uniformly rather than rewarding a manager's ID or historical performance.
 const order=teams.slice();
 for(let k=0;k<RUNS;k++){
  for(const t of teams)t.tie=rng();
  order.sort((a,b)=>b.sums[k]-a.sums[k]||a.tie-b.tie);
  order[0].win++;
  for(let i=0;i<3;i++)order[i].podium++;
 }
 return teams.map(({id,points,slots,win,podium})=>({id,points,slots,win,podium}));
}

function projection(rows,round,now,group){
 const {day,start}=round;
 check(Number.isInteger(day)&&day>=17&&day<=38&&now<start&&start-now<=30*HOUR,'Fuera de la previa');
 check(!rows.some(r=>r.matchday===day),'Ya hay resultados de esta jornada');
 check(group?.day===day&&Date.parse(group.kickoff)===start&&group.teams.length===people.length,'Faltan los onces de la jornada');
 const plans=people.map(p=>{
  const result=group.teams.find(t=>t.participant.id===p.id)?.result;
  check(result,'Falta un participante');
  return result.xi||result.draft||incompleteTeam(result.own,result.shapes);
 });
 return {day,kickoff:new Date(start).toISOString(),saved:new Date(now).toISOString(),
  method:'xi-calibrated',teams:simulateXI(plans,day,calibrator(group.teams[0].result.players))};
}

function validate(archive){
 check(archive?.season===season&&archive.runs===RUNS&&Array.isArray(archive.rounds)&&
  archive.rounds.length>0&&archive.rounds.length<=22,'Archivo inválido');
 const days=new Set();
 for(const d of archive.rounds){
  check(Number.isInteger(d.day)&&d.day>=17&&d.day<=38&&!days.has(d.day)&&
   d.method==='xi-calibrated'&&
   Date.parse(d.saved)<Date.parse(d.kickoff)&&Date.parse(d.kickoff)-Date.parse(d.saved)<=30*HOUR,'Corte inválido');
  days.add(d.day);
  if(d.previous){
   const prior=require('../../data/matchdays-xi.json').rounds[0];
   check(d.day===17&&d.kickoff===prior.kickoff&&d.previous.saved===prior.saved&&
    Date.parse(d.previous.saved)<Date.parse(d.saved)&&JSON.stringify(d.previous.teams)===JSON.stringify(prior.teams),
    'Comparación anterior inválida');
  }
  if(d.control){
   const old=require('../../data/matchdays.json').rounds[0];
   check(d.day===17&&d.kickoff===old.kickoff&&d.control.saved===old.saved&&
    Date.parse(d.control.saved)<Date.parse(d.saved)&&JSON.stringify(d.control.teams)===JSON.stringify(old.teams),
    'Referencia de J17 inválida');
  }
  check(d.teams.length===people.length&&d.teams.every((t,i)=>t.id===people[i].id&&Number.isFinite(t.points)&&
   Number.isInteger(t.slots)&&t.slots>=1&&t.slots<=11&&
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
 // Do not fall back to manager averages when a feed is missing. The next
 // scheduled attempt can retry while kickoff is still in the future.
 const data=await require('../director-report.cjs').readSources();
 if(data.rows.some(r=>r.matchday===round.day))return null;
 const packet=await require('../../director/league.mjs').sports(window.CUBAN_LEAGUE_SUPABASE,AbortSignal.timeout(20000));
 const group=require('../director-daily.cjs').league({data,packet},Date.now());
 return projection(data.rows,round,Date.now(),group);
}

module.exports={projection,validate,nextRound,collect,distributions};
if(require.main===module)(async()=>{
 const round=await nextRound(Date.now());
 check(round,'Sin jornada en ventana');
 const item=await collect(round);
 check(item,'Jornada iniciada');
 const archive=validate({season,runs:RUNS,rounds:[item]});
 process.stdout.write(JSON.stringify(archive,null,2)+'\n');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
