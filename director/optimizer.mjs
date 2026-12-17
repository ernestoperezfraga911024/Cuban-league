import {bestXI,reprice} from './core.mjs?v=288';
import {roles} from './continuity.mjs?v=286';
import {strategy,ready} from './strategy.mjs?v=319';

import {scout} from './market-scout.mjs?v=320';
import {guideFor} from './market-plan.mjs?v=320';
import {sensitivity} from './sensitivity.mjs?v=319';

const HOUR=3600000, EPS=1e-8;
const positive=n=>Number.isSafeInteger(n)&&n>0;
const safety=['Bajo','Medio','Alto','Sin datos'];
const risk=(a,b)=>a.level-b.level||a.critical-b.critical||a.fragile-b.fragile||a.rotation-b.rotation;
// Do not prefer liquidating the most valuable substitute just to report a
// smaller net spend. When funding is required, minimize the sale first.
const cost=(a,b)=>Number(!!a.sold)-Number(!!b.sold)||a.income-b.income||a.net-b.net||a.adds.length-b.adds.length;
const points=(a,b)=>Math.abs(b.sum-a.sum)>EPS?b.sum-a.sum:0;
const strongest=(a,b)=>points(a,b)||risk(a,b)||cost(a,b);
const safest=(a,b)=>risk(a,b)||points(a,b)||cost(a,b);
const balanced=(a,b)=>risk(a,b)||cost(a,b)||points(a,b);
const first=(items,compare)=>items.reduce((a,b)=>!a||compare(b,a)<0?b:a,null);
const has=(players,id)=>players.some(p=>p.id===id);
const sorted=players=>players.slice().sort((a,b)=>a.cost-b.cost||String(a.id).localeCompare(String(b.id)));

// For large markets keep several price levels in *each* position. Simulating
// a sale / changes of shape can make a cheap third player decisive. Always
// score a retained combination with the full model and the same priors.
function shortlist(players,limit,estimates,horizon){
  if(players.length<=limit)return players;
  const chosen=new Set(),ranked=players.map(p=>{
    const weeks=[p,...(estimates.get(p.id)?.games||[]).map(g=>g.normal)].filter(Boolean);
    const potential=weeks.reduce((s,q)=>s+q.base+(q.eligible?q.extra:0),0)/horizon;
    const mean=weeks.reduce((s,q)=>s+q.base,0)/horizon;
    return {p,mean,potential,efficiency:mean/Math.max(p.cost,1e6)};
  });
  for(const pos of ['PT','DF','MC','DL']){
    const group=ranked.filter(x=>x.p.position===pos);
    for(const key of ['mean','potential','efficiency']){
      group.sort((a,b)=>b[key]-a[key]||a.p.cost-b.p.cost);
      for(const {p} of group.slice(0,Math.floor(limit/16)))chosen.add(p);
    }
    for(const p of players.filter(p=>p.position===pos).slice(0,3))chosen.add(p);
  }
  for(const {p} of ranked.sort((a,b)=>b.mean-a.mean)){
    if(chosen.size>=limit)break;
    chosen.add(p);
  }
  return sorted([...chosen]);
}

// Euros are integers. The option price never affects the market value used
// to choose the captain. The caller already settled the selected transactions.
export function optimize(r,{
  original=r.own,weakened=r.own,current=r.own,pool=r.own,budget,keep=[],offers=new Map(),
  excluded=[],pinned=[],bids=new Map(),source='mixed',sell=false,horizon=5,now=Date.now(),maxBuys=3
}={}){
  const {day,start,cutoff}=r.round;
  if(![1,3,5,10].includes(horizon)||!Number.isInteger(day)||day<1||day>38)
    return {error:'Revisa las jornadas de la comparación.'};
  if(![0,1,2,3].includes(maxBuys)||pinned.length>maxBuys||new Set(pinned).size!==pinned.length)
    return {error:'Elige hasta tres fichajes diferentes dentro del límite de compras.'};
  if(!Number.isSafeInteger(budget)||!['clause','mixed','free'].includes(source))
    return {error:'Revisa el presupuesto y el origen de los fichajes.'};
  if(!(now<start))return {error:'Jornada cerrada. Actualiza el Director.'};
  if(!(r.capturedAt>now-24*HOUR&&r.capturedAt<=now+300000))
    return {error:'Actualiza los precios antes de simular.'};
  if(!(r.scoredAt>now-7*24*HOUR&&r.scoredAt<=now+300000))
    return {error:'Faltan fichas recientes para medir la continuidad.'};
  if([original,weakened,current,pool].some(list=>new Set(list.map(p=>p.id)).size!==list.length))
    return {error:'Hay jugadores duplicados en una de las plantillas.'};
  const incomeOf=p=>offers.has(p.id)?offers.get(p.id):p.value;
  const sellers=sell?pool.filter(p=>!keep.includes(p.id)):[];
  if(sellers.some(p=>offers.has(p.id)&&!positive(incomeOf(p))))
    return {error:'Revisa las ofertas de venta.'};
  const sales=sellers.filter(p=>positive(incomeOf(p))).sort((a,b)=>incomeOf(a)-incomeOf(b));
  const limit=budget+Math.max(0,...sales.map(incomeOf));
  if(!Number.isSafeInteger(limit))return {error:'Revisa los importes del presupuesto.'};
  horizon=Math.min(horizon,39-day);
  const locked=!(now<cutoff);
  const byId=roles(r.players);
  // A previous owner may have lost a player who no longer has a buyable
  // clause. Keep that player's forecast in the common reference universe.
  const priced=new Map([...r.own,...r.deals].map(p=>[p.id,p]));
  for(const p of r.players)if(!priced.has(p.id)&&p.premiums)priced.set(p.id,reprice(p,p.price??p.value));
  const engine=strategy({players:[...priced.values()],shapes:r.shapes,byId,
    horizon,day,cut:now,method:'schedule'});
  const market=new Map();
  for(const q of r.deals){
    if(q.own||has(pool,q.id)||excluded.includes(q.id)||!positive(q.cost)||!ready(q))continue;
    if(q.free?source==='clause':source==='free'||locked)continue;
    if(horizon>1&&!engine.estimates.has(q.id))continue;
    const price=q.free&&bids.has(q.id)?bids.get(q.id):q.cost;
    if(!positive(price))return {error:'Revisa los precios de las pujas.'};
    market.set(q.id,price===q.cost?q:{...q,cost:price});
  }
  if(pinned.some(id=>!market.has(id)))return {error:'Un fichaje fijo no cumple los filtros, el plazo o los requisitos de titularidad y datos. Revisa la selección.'};
  const fixed=pinned.map(id=>market.get(id));
  const sumCost=adds=>adds.reduce((n,p)=>n+p.cost,0);
  const fixedCost=sumCost(fixed);
  if(!Number.isSafeInteger(fixedCost))return {error:'Revisa el coste de los fichajes.'};
  const choices=sorted([...market.values()].filter(p=>!pinned.includes(p.id)&&p.cost<=limit-fixedCost));
  const squad=(adds,sold)=>[...pool.filter(p=>p.id!==sold?.id),...adds];
  function evaluate(team,adds=[],sold=null){
    const xi=bestXI(team,r.shapes);
    if(!xi)return null;
    const forecast=engine.evaluate(team,xi,adds);
    if(horizon===1)forecast.sum=xi.total;
    if(adds.length>2){
      if(forecast.riskReason==='Los dos fichajes pueden rotar.')forecast.riskReason='Varios fichajes pueden rotar.';
      if(forecast.riskReason==='Ninguno de los dos fichajes tiene recambio.')forecast.riskReason='Varios fichajes no tienen recambio.';
    }
    const cost=sumCost(adds),income=sold?incomeOf(sold):0,net=cost-income;
    return {xi,total:xi.total,adds,sold,cost,income,net,remaining:budget-net,...forecast};
  }
  const initial=evaluate(original),after=evaluate(weakened),actual=evaluate(current),stay=evaluate(pool);
  const result={day,horizon,budget,initial,after,actual,stay,locked,eligible:market.size,
    plans:[],count:0,approximate:false};
  const candidates=[...market.values()];
  result.scout=scout({pool,market:maxBuys?candidates:[],budget,stay,evaluate,byId,day,horizon});
  if(fixedCost>limit){
    result.message=fixed.length?'Los fichajes fijos superan el presupuesto disponible.':'Falta saldo para respetar la reserva.';
    return result;
  }
  // Hold only the ranking data, then reconstruct the shortlisted XIs and
  // stress tests. Even a full market should not retain thousands of lineups.
  const scores=[],financed=[];
  function save(p){
    if(!Number.isFinite(p?.sum)||p.remaining<0)return;
    result.count++;
    if(!fixed.length&&budget>=0&&stay?.sum!=null&&p.sum<stay.sum-EPS)return;
    const used=q=>p.xi.lineup.some(x=>x.id===q.id)||p.weeks.some(w=>has(w.lineup,q.id));
    if(p.adds.some(q=>!pinned.includes(q.id)&&!used(q))){
      if(p.adds.length!==1||!stay||p.fragile.length>=stay.fragile.length)return;
    }
    scores.push({adds:p.adds,sold:p.sold,net:p.net,income:p.income,sum:p.sum,level:safety.indexOf(p.risk),
      critical:p.critical.length,fragile:p.fragile.length,rotation:p.rotation.length});
  }
  function check(adds){
    const p=evaluate(squad(adds),adds);
    if(!Number.isFinite(p?.sum))return;
    if(p.remaining>=0)save(p);
    else if(fixed.length||budget<0||stay?.sum==null||p.sum>=stay.sum-EPS)
      financed.push({adds,sum:p.sum,need:-p.remaining});
  }
  const slots=maxBuys-fixed.length;
  check(fixed);
  if(slots>=1)for(const p of choices)check([...fixed,p]);
  const available=limit-fixedCost;
  // Only shorten a list when it could actually produce a valid combination.
  for(const n of [2,3]){
    if(slots<n||choices.length<n)continue;
    const low=sumCost(choices.slice(0,n-1));
    const feasible=choices.filter(p=>p.cost+low<=available);
    if(feasible.length<n)continue;
    const list=shortlist(feasible,n===2?180:40,engine.estimates,horizon);
    if(list.length<feasible.length)result.approximate=true;
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const a=list[i],b=list[j],pair=a.cost+b.cost;
      if(pair>available)break;
      if(n===2)check([...fixed,a,b]);
      else for(let k=j+1;k<list.length&&pair+list[k].cost<=available;k++)
        check([a,b,list[k]]);
    }
  }
  // Removing a player cannot increase the best XI. Use this upper bound
  // to order financed combinations, never the value of the player sold.
  let saleTests=0;
  finance:for(const {adds,need} of financed.sort((a,b)=>b.sum-a.sum||a.need-b.need)){
    for(const sold of sales){
      if(incomeOf(sold)<need)continue;
      if(++saleTests>6000){result.approximate=true;break finance;}
      save(evaluate(squad(adds,sold),adds,sold));
    }
  }
  if(!scores.length){
    result.message=horizon>1?'No se encontró un once completo para todo el periodo. Prueba una jornada o revisa el presupuesto.':
      'No se encontró un once completo. Revisa el presupuesto o las posiciones disponibles.';
    return result;
  }
  scores.sort(strongest);
  const top=scores[0];
  const preferred=first(scores.filter(p=>p.sum>=top.sum-1-EPS),balanced);
  const direct=scores.filter(p=>!p.sold);
  const cheapest=first(direct,(a,b)=>a.net-b.net||strongest(a,b));
  const rate=p=>p.net>cheapest.net?(p.sum-cheapest.sum)/(p.net-cheapest.net):0;
  const value=first(direct.filter(p=>rate(p)>0),(a,b)=>rate(b)-rate(a)||strongest(a,b));
  function materialize(s){
    const team=squad(s.adds,s.sold);
    const p=evaluate(team,s.adds,s.sold);
    return {...p,...engine.stress(team,p)};
  }
  let upside=null,high=-Infinity;
  if(horizon>1){
    const rotating=scores.filter(s=>s.rotation);
    if(rotating.length>100)result.approximate=true;
    for(const s of rotating.slice(0,100)){
      const p=materialize(s);
      if(Number.isFinite(p.high)&&p.high>p.sum+EPS&&p.high>high){upside=s;high=p.high;}
    }
  }
  // A spending ceiling, not a prediction of the winning auction price.
  // Compare equal sale obligations. Other purchases stay at their bid prices.
  function bidLimits(s){
    return s.adds.filter(p=>p.free).map(p=>{
      const rest=s.net-p.cost,others=s.adds.filter(q=>q.id!==p.id);
      // Compare like for like. Keep the other purchases, replace one free
      // agent and apply the same global one-point tolerance as the ranking.
      // For a secondary plan demand its own score (it may already trail).
      const target=s===preferred?top.sum-1:s.sum;
      let other=first(scores.filter(q=>q.adds.length===s.adds.length&&q.sold?.id===s.sold?.id&&
        q.sum>=target-EPS&&risk(q,s)<=0&&!has(q.adds,p.id)&&others.every(a=>has(q.adds,a.id))),
        (a,b)=>a.net-b.net||strongest(a,b));
      // Every plan contains a pinned player. Price that bid against an
      // independent one-for-one change, keeping all other decisions fixed.
      if(!other&&pinned.includes(p.id)){
        for(const x of sorted([...market.values()])){
          if(x.id===p.id||has(others,x.id)||x.cost+rest>budget)continue;
          const adds=[...others,x],q=evaluate(squad(adds,s.sold),adds,s.sold);
          if(!Number.isFinite(q?.sum)||q.sum<target-EPS)continue;
          const option={adds,net:q.net,level:safety.indexOf(q.risk),critical:q.critical.length,
            fragile:q.fragile.length,rotation:q.rotation.length};
          if(risk(option,s)<=0){other=option;break;}
        }
      }
      const alternative=other?.adds.find(q=>!has(others,q.id));
      const warning=other&&other.net<s.net;
      const limit=other&&!warning?other.net-rest:budget-rest;
      const reason=warning?'Solo indica el saldo. '+alternative.name+' ya cuesta menos con riesgo y rendimiento comparables.':
        other?'Para no pagar más que por '+alternative.name+', con las demás compras iguales, sin subir el riesgo y como máximo un punto menos.':
        'Solo indica el saldo disponible. No hay otro fichaje comparable con estos filtros.';
      return {id:p.id,limit,reason,cashOnly:!other||warning};
    });
  }
  const test=sensitivity({priced,original,base:engine,shapes:r.shapes,byId,horizon,day,cut:now});
  const chosen=new Set();
  function add(title,s){
    if(!s||chosen.has(s)||chosen.size>=5)return;
    chosen.add(s);
    const plan=materialize(s);
    const outlook=test(squad(s.adds,s.sold),plan,initial);
    const guide=guideFor({plan,market:candidates,pinned,day,evaluate,squad,byId,estimates:engine.estimates});
    result.plans.push({title,...plan,outlook,guide,bidLimits:bidLimits(s)});
  }
  add('Recomendado',preferred);
  add('Máximo rendimiento',top);
  add('Máxima seguridad',first(scores,safest));
  add('Mayor rentabilidad',value);
  add('Alto potencial',upside);
  const different=scores.find(s=>!chosen.has(s)&&s.adds.length&&
    s.adds.every(q=>pinned.includes(q.id)||!has(preferred.adds,q.id)));
  if(different)add('Alternativa',different);
  return result;
}
