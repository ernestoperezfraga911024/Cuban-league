import {forecastValue} from './peaks.mjs?v=344';
// Sporting projections only. A price must never become a fantasy point.
import {pairings} from './pairings.mjs?v=300';
import {fixtures} from './fixtures.mjs?v=276';

const rounds=new Map();
function index(day,home,away,at){
  if(!rounds.has(day))rounds.set(day,new Map());
  const games=rounds.get(day);
  games.set(home,{day,opponent:away,home:true,at});
  games.set(away,{day,opponent:home,home:false,at});
}
for(const [d,games] of Object.entries(pairings))for(const [h,a] of games)index(+d,h,a);
for(const [d,h,a,t] of fixtures)index(d,h,a,t*1000);

// The two early J23 matches were settled in December. Never sell a second
// contribution from an already played fixture. No unconfirmed kickoff is inferred.
export function opponent(team,day,cut){
  const game=rounds.get(day)?.get(team);
  if(!game)return null;
  return {...game,played:game.at!=null&&game.at<=cut};
}

const mean=list=>list.reduce((n,x)=>n+x,0)/list.length;
function add(map,key,x){
  const s=map.get(key)||{n:0,sum:0};
  s.n++;s.sum+=x;map.set(key,s);
}
const smooth=(s,prior,n=3)=>s?(s.sum+n*prior)/(s.n+n):prior;

// Aggregate from the histories already cut at decision time. No current
// standings, final results, future odds or price information enter this step.
export function context(players){
  const groups=new Map();
  for(const p of players)for(const g of p.history||[]){
    if(!Number.isFinite(g.base))continue;
    add(groups,p.position,g.base);
    add(groups,p.position+'/'+g.opponent,g.base);
    add(groups,p.position+'/'+g.home,g.base);
  }
  return (p,game)=>{
    const role=groups.get(p.position);
    if(!role||!game||game.played)return null;
    const norm=role.sum/role.n;
    const vs=groups.get(p.position+'/'+game.opponent);
    const venue=groups.get(p.position+'/'+game.home);
    const same=(p.history||[]).filter(g=>g.home===game.home&&Number.isFinite(g.base)).map(g=>g.base);
    const personal=values=>p.peak?.keep?mean(values.map(x=>forecastValue(p.peak,x))):mean(values);
    const location=same.length?(personal(same)-personal(p.scores))*same.length/(same.length+6):smooth(venue,norm,30)-norm;
    const rival=smooth(vs,norm,24)-norm;
    return {rival,adjust:Math.max(-2,Math.min(2,rival+location)),n:vs?.n||0};
  };
}
export function calendarForecast({players,estimates,day,horizon,cut,method}){
  const info=context(players);
  for(const p of players){
    const entry=estimates.get(p.id);
    if(!entry)continue;
    const scores=p.scores;
    const avg=mean(scores);
    const dev=mean(scores.map(v=>Math.abs(v-avg)));
    const metrics={average:avg,deviation:dev};
    const games=[];
    for(let i=1;i<horizon;i++){
      const game=opponent(p.team,day+i,cut);
      const factor=info(p,game);
      const repriced=q=>{
        if(!q||game?.played)return null;
        if(!factor)return q;
        // The callback is only used by the offline comparison script.
        const base=typeof method==='function'?method({q,p,entry,factor,dev}):
          q.base+q.chance*factor.adjust*.2;
        const extra=q.extra+(base-q.base)*(q.mult-1);
        return {...q,base,extra,eligible:q.chance>=.6&&extra>0};
      };
      const sample=entry.path?.[i-1]??entry;
      games.push({game,factor,normal:repriced(sample.normal),starting:repriced(sample.starting),returning:repriced(sample.returning)});
    }
    Object.assign(entry,{games,metrics,day,currentFactor:info(p,p.fixture)});
  }
  return estimates;
}
