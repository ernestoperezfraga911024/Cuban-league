// Reproducible, independent draws from historical starter, substitute and
// unused outcomes. This risk comparison never changes the points or XI. Reuse a player's draws on repricing. Ties share the win.
export const trials=10000;
const cache=new WeakMap();
function sample(p,day){
  const outcomes=p.scenarios?.outcomes||p.outcomes;
  const memo=cache.get(outcomes);
  if(memo?.day===day&&p.id===memo.id)return memo.draws;
  let seed=2166136261;
  for(const c of day+'/'+p.id)seed=Math.imul(seed^c.charCodeAt(0),16777619);
  const draws=new Int16Array(trials);
  for(let i=0;i<trials;i++){
    let t=seed=seed+0x6D2B79F5|0;
    t=Math.imul(t^(t>>>15),t|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    let r=((t^(t>>>14))>>>0)/4294967296;
    for(const [points,weight] of outcomes){
      draws[i]=points;
      r-=weight;
      if(r<=0)break;
    }
  }
  cache.set(outcomes,{day,id:p.id,draws});
  return draws;
}
const results=new WeakMap();
export function simulate({captains,round}){
  if(!captains.length||captains.length>11||captains.some(p=>!p.eligible||!p.outcomes?.length))return [];
  const previous=results.get(captains);
  if(previous?.day===round.day)return previous.stats;
  const stats=captains.map(p=>({p,win:0,high:0,low:0}));
  const draws=captains.map(p=>sample(p,round.day));
  const winners=[];
  for(let i=0;i<trials;i++){
    winners.length=0;
    let best=-Infinity;
    for(let j=0;j<stats.length;j++){
      const row=stats[j],base=draws[j][i],total=Math.round(base*row.p.mult),extra=total-base;
      if(total>15)row.high++;
      if(total<=0)row.low++;
      if(extra>best){best=extra;winners.length=0;}
      if(extra===best)winners.push(row);
    }
    for(const row of winners)row.win+=1/winners.length;
  }
  for(const row of stats)for(const k of ['win','low','high'])row[k]/=trials;
  results.set(captains,{day:round.day,stats});
  return stats;
}
