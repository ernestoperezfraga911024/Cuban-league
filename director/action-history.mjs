import {clubByCode} from './fixtures.mjs?v=276';

// Read once per projection. Only closed, already available batches can be
// joined to a scored appearance. The training cutoff is a separate clock.
export function closedActions(scoring,round,now){
  const packet=scoring?.actionHistory;
  if(scoring?.season!=='2026-27'||packet?.version!==1||!Array.isArray(packet.rounds)||
     packet.rounds.length>8||!Number.isFinite(now)||now>=round.start)return [];
  const seen=new Set(),rows=[];
  for(const item of packet.rounds){
    const day=item?.day,at=Date.parse(item?.at);
    if(!Number.isInteger(day)||day<16||day>38||day===round.day||
       !Number.isFinite(at)||at>now||at>=round.start||!item.players||
       typeof item.players!=='object'||Array.isArray(item.players))continue;
    if(seen.has(day))return [];
    seen.add(day);
    rows.push({day,at,players:item.players});
  }
  return rows;
}

const limits={minutes:130,sofa:10,xg:10,keypasses:50,tackles:50,clr:50,saves:50,dribbles:50,
  target:50,offtarget:50,accurate:50,fouls:50,suffered:50,intercepted:50,rec:50,lost:90,
  bc:50,miss:50,longballs:50};
function measures(raw){
  const result={};
  for(const [key,max] of Object.entries(limits)){
    const n=raw?.[key];
    if(!Number.isFinite(n)||n<0||n>max||(['minutes','sofa'].includes(key)&&n<1))continue;
    const scale=key==='sofa'?10:key==='xg'?100:1;
    if(Math.abs(n*scale-Math.round(n*scale))<1e-7)result[key]=n;
  }
  return result;
}

export function playerActions(batches,p,played){
  const rows=[];
  for(const batch of batches){
    const v=batch.players[p.id];
    if(!Array.isArray(v)||v.length<5||v.length>6)continue;
    const [team,opp,points,role,flags,raw]=v;
    const g=played.find(x=>x.day===batch.day);
    if(!g||g.at>=batch.at||!Number.isInteger(team)||!Number.isInteger(opp)||
       !p.team||clubByCode(team)!==p.team||clubByCode(opp)!==g.opponent||
       points!==g.base||!Number.isInteger(points)||!['s','b'].includes(role)||role!==g.role||
       typeof flags!=='string'||!/^[gpaomsrdyiu]{0,11}$/.test(flags))continue;
    rows.push({day:g.day,at:g.at,points,role,flags,metrics:measures(raw)});
  }
  if(!rows.length)return null;
  rows.sort((a,b)=>b.at-a.at);
  const count=key=>rows.reduce((n,r)=>n+r.flags.split(key).length-1,0);
  // A separate observed split, never substituted for the model's 60-minute sample.
  const quiet=rows.filter(r=>r.role==='s'&&!/[gpaord]/.test(r.flags)&&r.metrics.minutes>=60);
  return {rows,goals:count('g')+count('p'),assists:count('a'),quietN:quiet.length,
    quietMean:quiet.length>=3?quiet.reduce((n,r)=>n+r.points,0)/quiet.length:null};
}
