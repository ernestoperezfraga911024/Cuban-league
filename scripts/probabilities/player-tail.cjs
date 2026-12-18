'use strict';
const {check}=require('./model.cjs');
const threshold=12;
function histogram(scores){
 const counts=new Map();
 for(const score of scores)if(score>0){
  check(Number.isInteger(score),'Puntos sin verificar');
  counts.set(score,(counts.get(score)||0)+1);
 }
 return counts;
}

// Build one position reference from the league-wide player list, never from
// 19 copies of it. Each closed appearance has one vote, irrespective of form,
// venue, price, captain status or the number of overlapping model components.
function calibrator(players,strength=12){
 const severity=4;
 const groups=new Map(),seen=new Set();
 for(const p of players){
  if(!p.scores?.length)continue;
  check(p.id&&!seen.has(p.id)&&p.position,'Referencia duplicada o sin posición');
  seen.add(p.id);
  if(!groups.has(p.position))groups.set(p.position,[]);
  groups.get(p.position).push(...p.scores.filter(v=>v>0));
 }
 const pools=new Map([...groups].map(([pos,scores])=>[pos,{n:scores.length,counts:histogram(scores)}]));
 return p=>{
  const pool=pools.get(p.position);
  check(pool&&seen.has(p.id),'Jugador sin referencia');
  const positive=p.scores.filter(x=>x>0),own=histogram(positive),peers=pool.n-positive.length;
  check(peers>0&&strength>0,'Muestra de posición incompleta');
  const body=p.outcomes.filter(([x])=>x>0&&x<threshold);
  const mass=list=>list.reduce((s,[,w])=>s+w,0);
  const available=mass(p.outcomes.filter(([x])=>x>0));
  if(!available)return p.outcomes;
  // Estimate how often a strong match occurs separately from how big it is.
  // A single career best is weak evidence for repeating that exact score.
  const hits=positive.filter(v=>v>=threshold).length;
  const peerHits=[...pool.counts].reduce((n,[x,k])=>n+(x>=threshold?k:0),0)-hits;
  const weight=available*(hits+strength*peerHits/peers)/(positive.length+strength);
  const reference=[],tail=[];
  for(const [x,n] of pool.counts){
   const count=own.get(x)||0,other=(n-count)/peers;
   if(x<threshold)reference.push([x,other]);
   else if(peerHits){
    tail.push([x,weight*(count+severity*(n-count)/peerHits)/(hits+severity)]);
   }else if(hits)tail.push([x,weight*count/hits]);
  }
  // Condition on a positive score. Keep probability of zero, absences and
  // negative scores intact, and retain relative odds within the normal range.
  const ordinary=mass(body)>0?body:reference;
  const denominator=mass(ordinary);
  check(denominator>0,'Sin puntuaciones ordinarias');
  const factor=Math.max(0,available-mass(tail))/denominator;
  return [...p.outcomes.filter(([x])=>x<=0),...ordinary.map(([x,w])=>[x,w*factor]),...tail]
    .filter(([,w])=>w>0).sort((a,b)=>a[0]-b[0]);
 };
}
module.exports={calibrator,threshold};
