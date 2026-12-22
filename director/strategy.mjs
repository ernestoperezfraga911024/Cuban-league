import {forecastValue} from './peaks.mjs?v=344';
import {calendarForecast} from './outlook.mjs?v=344';
import {bestXI,factor} from './core.mjs?v=318';

const positions=['PT','DF','MC','DL'];
export const ready=p=>p.supported&&p.chance>=.7&&Number.isFinite(p.probability)&&
  p.probability>=70&&p.probability<=100&&!p.unlistedBy&&p.scores?.length>=2&&
  !['injured','suspended','doubt'].includes(p.status);
const average=list=>list.reduce((sum,x)=>sum+x,0)/list.length;
const smooth=(values,prior)=>(values.reduce((sum,x)=>sum+x,0)+3*prior)/(values.length+3);

// One typical later match, independent of this week's venue and opponent.
// Reuse the exact market multiplier, including rounding on each individual score.
export function projections(players,byId,day,horizon){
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
    const {back,price:change}=p.future||{};
    if((!back&&(!p.supported||r?.estimate==null))||s.played.length<2||!prior.bench.length)continue;
    const profiles=new Map();
    function profile(mult){
      if(profiles.has(mult))return profiles.get(mult);
      const key=p.position+'/'+mult;
      const bonus=x=>Math.round(mult*x)-x;
      if(!means.has(key))means.set(key,['played','bench'].map(k=>({
        base:average(prior[k]),extra:average(prior[k].map(bonus))
      })));
      const [played,bench]=['played','bench'].map((k,i)=>{
        const m=means.get(key)[i];
        const notes=s[k];
        if(!p.peak?.keep||!notes.includes(p.peak.score))return {base:smooth(notes,m.base),extra:smooth(notes.map(bonus),m.extra)};
        return {base:smooth(notes.map(x=>forecastValue(p.peak,x)),m.base),
          extra:smooth(notes.map(x=>forecastValue(p.peak,x,bonus)),m.extra)};
      });
      function price(chance){
        const base=played.base*chance+bench.base*(1-chance);
        const extra=played.extra*chance+bench.extra*(1-chance);
        const revived=back?{supported:true,unlistedBy:0}:null;
        return {...p,...revived,price:mult===p.mult?p.price:change.value,mult,base,chance,extra,eligible:chance>=.6&&extra>0};
      }
      profiles.set(mult,price);
      return price;
    }
    function at(d){
      if(back&&d<back.day)return {normal:null,starting:null,returning:null};
      const chance=back?(d===back.day?back.opening:back.rate):r.estimate;
      const price=profile(change&&d>=change.day?factor(change.value):p.mult);
      const a=r.alert;
      const returning=a?price(Math.min(chance,(a.withStarts+3*chance)/(a.withN+3))):null;
      return {normal:price(chance),starting:price(1),returning};
    }
    const entry=at(day+1);
    if((back||change)&&day&&horizon>1)entry.path=Array.from({length:horizon-1},(_,i)=>at(day+i+1));
    estimates.set(p.id,entry);
  }
  return estimates;
}

// Test the loss of every starter against *all* the available formations.
// Counting slots gives the same feasibility decision as eleven optimizations.
export function strategy({players,shapes,byId,horizon,day,cut,method}){
  const estimates=projections(players,byId,day,horizon);
  if(method&&day)calendarForecast({players,estimates,day,horizon,cut,method});
  const laterDays=Array.from({length:horizon-1},(_,i)=>i);
  function laterXI(pool,i,kind,targets){
    const lineup=[];
    for(const p of pool){
      const entry=estimates.get(p.id);
      if(!entry)continue;
      const sample=entry.games?.[i]??entry.path?.[i]??entry;
      const q=targets?.some(t=>t.id===p.id)?sample[kind]:sample.normal;
      if(q)lineup.push(q);
    }
    return bestXI(lineup,shapes);
  }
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
  // Keep the short reason on the same branch that determines the level.
  function classify(adds,critical,fragile,missing,rotation,limited){
    const relief=rotation.find(p=>byId.get(p.id).alert);
    if(relief)return {risk:'Alto',riskReason:`${relief.name} podría ceder su puesto a ${byId.get(relief.id).alert.name}.`};
    const low=rotation.find(p=>byId.get(p.id).estimate<.7);
    if(low)return {risk:'Alto',riskReason:`${low.name} tiene menos del 70 % de continuidad estimada.`};
    if(rotation.length>1)return {risk:'Alto',riskReason:'Los dos fichajes pueden rotar.'};
    if(missing.length>1)return {risk:'Alto',riskReason:'Ninguno de los dos fichajes tiene recambio.'};
    if(rotation.length&&missing.length)return {risk:'Alto',riskReason:rotation[0]===missing[0]?
      `${rotation[0].name} puede rotar y no tiene recambio.`:
      `${rotation[0].name} puede rotar y ${missing[0].name} no tiene recambio.`};
    if(fragile.length===11)return {risk:'Alto',riskReason:'Ningún puesto tiene recambio fiable.'};
    if(limited)return {risk:'Sin datos',riskReason:'Faltan datos para estimar la continuidad.'};
    if(critical.length)return {risk:'Medio',riskReason:critical.length===1?
      `${critical[0].name} no tiene recambio.`:`${critical.length} puestos sin recambio.`};
    if(fragile.length)return {risk:'Medio',riskReason:fragile.length===1?
      `El recambio de ${fragile[0].name} es incierto.`:`${fragile.length} puestos con recambio incierto.`};
    if(rotation.length){
      const [player]=rotation,r=byId.get(player.id);
      const record=r.recent<2?`${r.recent} de los últimos ${r.last}`:`${r.starts} de ${r.n}`;
      return {risk:'Medio',riskReason:`${player.name} fue titular en ${record} partidos.`};
    }
    const unproven=adds.find(p=>!byId.get(p.id).stable);
    if(unproven)return {risk:'Medio',riskReason:`Poco historial de ${unproven.name} como titular.`};
    return {risk:'Bajo',riskReason:adds.length?'Titularidad estable y 11 puestos cubiertos.':'Los 11 puestos tienen recambio fiable.'};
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
    return {critical,fragile,missing,rotation,limited,
      ...classify(adds,critical,fragile,missing,rotation,limited)};
  }
  function evaluate(pool,xi,adds){
    const security=assess(pool,xi,adds);
    const weeks=security.limited?[]:laterDays.map(i=>laterXI(pool,i));
    const complete=weeks.length>0&&weeks.every(Boolean);
    const later=complete?weeks[0]:null;
    const sum=complete?weeks.reduce((total,q)=>total+q.total,xi.total):null;
    return {...security,later,weeks,sum};
  }
  function scenario(pool,p,kind,targets){
    if(!p.later||!targets.length)return null;
    let sum=p.total;
    for(const i of laterDays){
      const xi=laterXI(pool,i,kind,targets);
      if(!xi)return null;
      sum+=xi.total;
    }
    return sum;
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
