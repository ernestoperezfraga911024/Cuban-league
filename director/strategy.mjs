import {bestXI} from './core.mjs?v=288';

const positions=['PT','DF','MC','DL'];
export const ready=p=>p.supported&&p.chance>=.7&&Number.isFinite(p.probability)&&
  p.probability>=70&&p.probability<=100&&!p.unlistedBy&&p.scores?.length>=2&&
  !['injured','suspended','doubt'].includes(p.status);
const average=list=>list.reduce((sum,x)=>sum+x,0)/list.length;
const smooth=(values,prior)=>(values.reduce((sum,x)=>sum+x,0)+3*prior)/(values.length+3);

// One typical later match, independent of this week's venue and opponent.
// Reuse the exact market multiplier, including rounding on each individual score.
export function projections(players,byId){
  const priors=new Map(),samples=new Map(),estimates=new Map();
  for(const p of players){
    const played=[],bench=[];
    for(const g of byId.get(p.id)?.events||[]){
      if(g.role==='x')bench.push(0);
      else if(Number.isFinite(g.base)){
        played.push(g.base);
        if(g.role==='b')bench.push(g.base);
      }
    }
    samples.set(p.id,{played,bench});
    if(!priors.has(p.position))priors.set(p.position,{played:[],bench:[]});
    const group=priors.get(p.position);
    group.played.push(...played);
    group.bench.push(...bench);
  }
  // Compute the priors once per role and multiplier.
  const means=new Map();
  for(const p of players){
    const r=byId.get(p.id),prior=priors.get(p.position),s=samples.get(p.id);
    if(!p.supported||r?.estimate==null||s.played.length<2||!prior.bench.length)continue;
    const key=p.position+'/'+p.mult;
    const bonus=x=>Math.round(p.mult*x)-x;
    if(!means.has(key))means.set(key,['played','bench'].map(k=>({
      base:average(prior[k]),extra:average(prior[k].map(bonus))
    })));
    const [played,bench]=['played','bench'].map((k,i)=>{
      const m=means.get(key)[i];
      return {base:smooth(s[k],m.base),extra:smooth(s[k].map(bonus),m.extra)};
    });
    function price(chance){
      const base=played.base*chance+bench.base*(1-chance);
      const extra=played.extra*chance+bench.extra*(1-chance);
      return {...p,base,chance,extra,eligible:chance>=.6&&extra>0};
    }
    const a=r.alert;
    const returning=a?price(Math.min(r.estimate,(a.withStarts+3*r.estimate)/(a.withN+3))):null;
    estimates.set(p.id,{normal:price(r.estimate),starting:price(1),returning});
  }
  return estimates;
}

// Test the loss of every starter against *all* the available formations.
// Counting slots gives the same feasibility decision as eleven optimizations.
export function strategy({players,shapes,byId,horizon}){
  const estimates=projections(players,byId);
  const future=pool=>pool.map(p=>estimates.get(p.id)?.normal).filter(Boolean);
  const exposureCache=new Map();
  function uncovered(pool,xi){
    const have=positions.map(pos=>pool.filter(p=>p.position===pos&&p.supported&&p.chance>0).length);
    const key=have.join(',');
    if(!exposureCache.has(key)){
      const deficits=new Set();
      for(const [i,pos] of positions.entries()){
        have[i]--;
        if(![...shapes.values()].some(counts=>counts.every((n,j)=>n<=have[j])))deficits.add(pos);
        have[i]++;
      }
      exposureCache.set(key,deficits);
    }
    return xi.lineup.filter(p=>exposureCache.get(key).has(p.position));
  }
  function assess(pool,xi,adds){
    const critical=uncovered(pool,xi);
    const fragile=uncovered(pool.filter(q=>xi.lineup.includes(q)||ready(q)),xi);
    const missing=adds.filter(p=>critical.includes(p));
    const rotation=adds.filter(p=>{
      const r=byId.get(p.id);
      return r.alert||r.estimate!=null&&(r.estimate<.7||r.rate<.6||r.recent<2);
    });
    const limited=adds.some(p=>!estimates.has(p.id));
    const high=rotation.some(p=>byId.get(p.id).alert||byId.get(p.id).estimate<.7)||
      rotation.length>1||missing.length>1||rotation.length&&missing.length||fragile.length===11;
    const risk=high?'Alto':limited?'Sin datos':
      rotation.length||fragile.length||adds.some(p=>!byId.get(p.id).stable)?'Medio':'Bajo';
    return {critical,fragile,missing,rotation,limited,risk};
  }
  function evaluate(pool,xi,adds){
    const security=assess(pool,xi,adds);
    const later=horizon>1&&!security.limited?bestXI(future(pool),shapes):null;
    const sum=later?xi.total+(horizon-1)*later.total:null;
    return {...security,later,sum};
  }
  function scenario(pool,p,kind,targets){
    if(!p.later||!targets.length)return null;
    const lineup=future(pool).map(q=>{
      if(!targets.some(t=>q.id===t.id))return q;
      return kind==='absent'?null:estimates.get(q.id)[kind];
    }).filter(Boolean);
    const xi=bestXI(lineup,shapes);
    return xi?p.total+(horizon-1)*xi.total:null;
  }
  function absences(pool,p){
    return p.adds.filter(player=>p.xi.lineup.includes(player)).map(player=>{
      const available=pool.filter(q=>q.id!==player.id);
      const xi=bestXI(available.filter(q=>p.xi.lineup.includes(q)||ready(q)),shapes)||bestXI(available,shapes);
      return {player,xi,weak:p.fragile.includes(player),subs:xi?.lineup.filter(q=>!p.xi.lineup.includes(q))};
    });
  }
  function stress(pool,p){
    const returns=[];
    for(const player of p.adds){
      const alert=byId.get(player.id).alert;
      if(alert&&p.later){
        const replacement=estimates.get(player.id).returning;
        returns.push({player,alert,replacement,sum:scenario(pool,p,'returning',[player])});
      }
    }
    const high=scenario(pool,p,'starting',p.rotation);
    const low=scenario(pool,p,'absent',p.rotation);
    return {returns,high,low};
  }
  return {evaluate,stress,estimates,absences};
}
