import {bestXI,shortlist} from './core.mjs?v=293';
import {roles} from './continuity.mjs?v=286';
import {ready,strategy} from './strategy.mjs?v=319';

const cache=new WeakMap();
export function purchaseWindow(day){return Math.min(5,39-day);}

// Keep the weekly model intact. Only the market views use these comparisons.
// No budget or manual input is kept in the cache.
export function rankedMarket(r,now){
  const horizon=purchaseWindow(r.round.day);
  const fresh=r.scoredAt>now-7*86400000&&r.scoredAt<=now+300000;
  if(fresh&&cache.has(r))return cache.get(r);
  const engine=fresh&&horizon>1?strategy({players:[...r.own,...r.deals],
    byId:roles(r.players),shapes:r.shapes,horizon,day:r.round.day,cut:now,method:'schedule'}):null;
  const hold=r.xi?engine?.evaluate(r.own,r.xi,[]):null;
  const comparable=horizon===1||hold?.sum!=null;
  const deals=r.deals.map(p=>{
    let planGain=null,weekly=null,teamTotal=null,playerTotal=null;
    const projection=engine?.estimates.get(p.id);
    if(ready(p)){
      if(horizon===1)planGain=p.gain;
      else if(projection){
        playerTotal=projection.games.reduce((sum,g)=>sum+(g.normal?.base??0),p.base);
        const pool=[...r.own,p],xi=bestXI(pool,r.shapes);
        const next=xi?engine.evaluate(pool,xi,[p]):null;
        if(next?.sum!=null){
          teamTotal=next.sum;
          if(comparable){
            planGain=Math.max(0,next.sum-hold.sum);
            weekly=[p.gain,...next.weeks.map((w,i)=>Math.max(0,w.total-hold.weeks[i].total))];
          }
        }
      }
    }
    return {...p,horizon,planGain,weekly,projection,teamTotal,playerTotal};
  });
  // A missing XI is not a zero-point XI. Compare complete solutions first,
  // then show individual projections as information, without claiming a gain.
  const rank=p=>p.planGain??p.teamTotal??p.playerTotal??-Infinity;
  deals.sort((a,b)=>Number(b.completes)-Number(a.completes)||
    Number(b.teamTotal!=null)-Number(a.teamTotal!=null)||rank(b)-rank(a)||
    (Number.isFinite(rank(a))?a.cost-b.cost:0));
  const view={...r,deals,horizon,comparable};
  if(fresh)cache.set(r,view);
  return view;
}

export function purchases(r,funds,free,now,position=''){
  const view=rankedMarket(r,now);
  const {list,stale:expired,locked}=shortlist(view,funds,free,now,position);
  const stale=expired||!(now-r.capturedAt<86400000);
  const pick=stale||locked||now>=r.round.start?null:
    list.find(p=>p.planGain>=1||!view.comparable&&p.teamTotal!=null)??null;
  return {list,stale,locked,pick,view};
}
