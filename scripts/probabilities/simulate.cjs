'use strict';
const {people,N,days,groupDays,groups,round,random,check,shares,fit}=require('./model.cjs');
const indices=Array.from({length:N},(_,i)=>i);
function shuffle(a,rng){
 for(let j=a.length-1;j>0;j--){const k=Math.floor(rng()*(j+1)),v=a[j];a[j]=a[k];a[k]=v;}
 return a;
}
// No official knockout draw is present in the group feed. Sample winners vs
// other groups' runners-up, and both halves of the bracket, without home bonus.
function champions(scores,rng,draw){
 const byGroup=(a,b)=>scores[0][b]-scores[0][a]||scores[1][b]-scores[1][a]||scores[2][b]-scores[2][a];
 const qualified=groups.map(g=>g.slice().sort(byGroup).slice(0,2));
 function winner(a,b,first,last){
  for(let j=0;j<3;j++){
   let diff=0;
   for(let d=first;d<=last;d++)diff+=scores[j][d*N+a]-scores[j][d*N+b];
   if(diff)return diff>0?a:b;
  }
  return rng()<0.5?a:b;
 }
 const pairings=draw?.quarters||[];
 if(!draw?.quarters){
  const second=[0,1,2,3];
  do{shuffle(second,rng);}while(second.some((k,i)=>i===k));
  const order=shuffle([0,1,2,3],rng);
  for(let i=0;i<4;i++){
   const g=order[i];pairings[2*i]=qualified[g][0];pairings[2*i+1]=qualified[second[g]][1];
  }
 }
 const semi=[];
 for(let i=0;i<8;i+=2)semi.push(winner(pairings[i],pairings[i+1],27,28));
 return winner(winner(semi[0],semi[1],32,33),winner(semi[2],semi[3],32,33),37,37);
}
function record(order,champion,results){
 const protectedTeam=order.indexOf(champion)>=15;
 for(let rank=0;rank<N;rank++){
  const i=order[rank],r=results[i];
  if(rank===0)r.title++;
  if(rank<3)r.podium++;
  if((rank>=15&&champion!==i)||(rank===14&&protectedTeam))r.down++;
  if(rank>=15&&champion===i)r.saved++;
  r.positions[rank]++;
 }
}
function simulate(input,{runs=100000,seed=167711,squad=null,draw=null,horizon=days,baseline=false,single=null}={}){
 check(Number.isSafeInteger(runs)&&runs>0&&runs<=1000000&&horizon>=Math.max(...input.byDay.keys())&&horizon<=days,'Configuración inválida');
 if(draw)check(input.closed.includes(24)&&Array.isArray(draw.quarters)&&draw.quarters.length===8&&new Set(draw.quarters).size===8&&draw.quarters.every(i=>indices.includes(i)),'Cuadro inválido');
 // Reuse the same joint draws for one fixture slate, with a clean scoreboard.
 if(single)check(!draw&&!baseline&&single.length===N&&single.every(Number.isFinite),'Previsión incompleta');
 const rng=random(seed),model=fit(input,squad),{teams,common,pool,level}=model;
 // Per-season strength uncertainty (one draw per team, not one per matchday).
 const normal=()=>Math.sqrt(-2*Math.log(1-rng()))*Math.cos(2*Math.PI*rng());
 const scores=Array.from({length:3},()=>new Float64Array((days+1)*N));
 const initial=Array.from({length:3},()=>new Float64Array(N));
 const table=initial.map(x=>x.slice());
 const pending=[];
 const completed=new Set(input.closed);
 for(let d=1;d<=(single?1:horizon);d++){
  const rows=single?null:input.byDay.get(d);
  if(rows)for(let i=0;i<N;i++){
   const values=[rows[i].points,rows[i].goals,rows[i].clean_sheets];
   for(let k=0;k<3;k++){scores[k][d*N+i]=values[k];initial[k][i]+=values[k];}
  }
  if(single||!completed.has(d)){
   const fractions=rows?shares(rows):Array(N).fill(1);
   pending.push({offset:d*N,observed:scores.map(a=>a.slice(d*N,(d+1)*N)),fractions,
    spreads:teams.map((t,i)=>Math.sqrt(fractions[i])*(baseline?model.pooled:t.spread)),
    expected:single||teams.map(t=>baseline?t.mean:t.expected(pending.length)),fixed:Boolean(rows)});
  }
 }
 if(draw){
  check(groupDays.every(d=>completed.has(d)),'Grupos incompletos');
  const totals=indices.map(i=>scores.map(a=>groupDays.reduce((s,d)=>s+a[d*N+i],0)));
  const compareGroup=(a,b)=>totals[b][0]-totals[a][0]||totals[b][1]-totals[a][1]||totals[b][2]-totals[a][2];
  const qualified=groups.flatMap(g=>g.slice().sort(compareGroup).slice(0,2));
  check(draw.quarters.every(i=>qualified.includes(i)),'Cuadro no coincide con los clasificados');
 }
 const results=people.map(p=>({id:p.id,title:0,podium:0,down:0,saved:0,positions:Array(N).fill(0)}));
 const totals=people.map(()=>new Float64Array(runs)),noise=new Float64Array(N),order=indices.slice();
 const compare=(a,b)=>table[0][b]-table[0][a]||table[1][b]-table[1][a]||table[2][b]-table[2][a]||people[a].id-people[b].id;
 const center=common.reduce((s,v)=>s+v,0)/common.length;
 const perm=pool.map(batch=>batch.map((_,i)=>i));
 for(let trial=0;trial<runs;trial++){
  for(let k=0;k<3;k++)table[k].set(initial[k]);
  for(let i=0;i<N;i++)noise[i]=baseline?0:normal()*teams[i].uncertainty;
  for(const day of pending){
   const index=Math.floor(rng()*pool.length),batch=pool[index],permutation=shuffle(perm[index],rng);
   const shock=common[index]-center;
   for(let i=0;i<N;i++){
    const f=day.fractions[i],t=teams[i],at=day.offset+i;
    const sample=batch[i<batch.length?permutation[i]:Math.floor(rng()*batch.length)];
    const zero=!day.fixed&&!baseline&&rng()<t.chance;
    const pts=zero?0:Math.round((day.expected[i]+shock+noise[i])*f+sample[0]*day.spreads[i]);
    const goals=zero?0:Math.floor(sample[1]*f+rng()),cs=zero?0:Math.floor(sample[2]*f+rng());
    table[0][i]+=pts;table[1][i]+=goals;table[2][i]+=cs;
    scores[0][at]=day.observed[0][i]+pts;scores[1][at]=day.observed[1][i]+goals;scores[2][at]=day.observed[2][i]+cs;
   }
  }
  for(let i=0;i<N;i++)totals[i][trial]=table[0][i];
  let champion=-1;
  if(!single&&horizon===days){
   for(const column of scores){
    column.fill(0,0,N);
    for(const d of groupDays)for(let i=0;i<N;i++)column[i]+=column[d*N+i];
   }
   champion=champions(scores,rng,draw);
  }
  record(order.sort(compare),champion,results);
 }
 for(let i=0;i<N;i++){
  const t=totals[i].sort(),r=results[i];
  r.range=[0.1,0.5,0.9].map(q=>t[Math.floor((runs-1)*q)]);
  r.mode=r.positions.indexOf(Math.max(...r.positions))+1;
  r.current=initial[0][i];r.next=round(single?single[i]*(1-teams[i].chance):teams[i].expected(0));r.avg=round(teams[i].mean);
  delete r.positions;
 }
 for(const [key,count] of [['title',1],['podium',3],['down',4]])check(results.reduce((a,x)=>a+x[key],0)===count*runs,'Inconsistencia '+key);
 return results;
}
module.exports={simulate,champions,record};
