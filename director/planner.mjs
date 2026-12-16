import {bestXI} from './core.mjs?v=288';
import {roles} from './continuity.mjs?v=286';
import {strategy,ready} from './strategy.mjs?v=300';

const hour=3600000;
const positive=x=>Number.isSafeInteger(x)&&x>0;
const safer=(a,b)=>!b||a.total>b.total||a.total===b.total&&a.cost<b.cost;
const eligible=p=>!p.own&&positive(p.cost)&&ready(p);
export function plan(result,{cash,loss,credit=0,reserve=0,keep=[],offers=new Map(),source='clause',sell=true,horizon=5,method='schedule',now=Date.now()}){
  if(![3,5].includes(horizon))return {error:'Revisa el número de jornadas.'};
  horizon=Math.min(horizon,39-result.round.day);
  if(![cash,credit,reserve].every(Number.isSafeInteger)||credit<0||reserve<0||
     !['clause','mixed','free'].includes(source))return {error:'Revisa los importes.'};
  if(!(now<result.round.start))return {error:'Jornada cerrada. Actualiza el Director.'};
  if(!(now-result.capturedAt<24*hour&&result.capturedAt<=now+300000))
    return {error:'Actualiza los precios antes de simular.'};
  if(!(result.scoredAt>now-7*24*hour&&result.scoredAt<=now+300000))
    return {error:'Faltan fichas recientes para medir la continuidad.'};
  const lost=result.own.find(p=>p.id===loss);
  if(!lost&&(loss||credit))return {error:'Revisa el jugador y el ingreso de la salida.'};
  const locked=now>=result.round.cutoff;
  const budget=cash+credit-reserve;
  const squad=result.own.filter(p=>p!==lost);
  const current=bestXI(result.own,result.shapes);
  const hold=bestXI(squad,result.shapes);
  const candidates=result.deals.filter(p=>eligible(p)&&
    (p.free?source!=='clause':source!=='free'&&!locked));
  const income=p=>offers.has(p.id)?offers.get(p.id):p.value;
  const sellers=sell?squad.filter(p=>!keep.includes(p.id)&&positive(income(p))).sort((a,b)=>income(a)-income(b)):[];
  if(sell&&squad.some(p=>!keep.includes(p.id)&&offers.has(p.id)&&!positive(income(p))))
    return {error:'Revisa el importe de venta o marca al jugador como intocable.'};
  const limit=budget+(sellers.length?income(sellers.at(-1)):0);
  const byId=roles(result.players);
  const engine=strategy({players:[...result.own,...result.deals],shapes:result.shapes,byId,horizon,day:result.round.day,cut:now,method:method==='typical'?null:'schedule'});
  const base=(pool,xi)=>xi?{xi,total:xi.total,cost:0,net:0,adds:[],...engine.evaluate(pool,xi,[])}:null;
  const initial=base(result.own,current),stay=base(squad,hold);
  const poolFor=p=>[...squad.filter(s=>s!==p.sold),...p.adds];
  const beats=(a,b)=>a.sum!=null&&(!b||b.sum==null||a.sum>b.sum||a.sum===b.sum&&a.net<b.net);
  const competitive=(p,other)=>!other||p.total>other.total||beats(p,other);
  const frontier=[],financed=[],inspections=new Map();
  let best=null,single=null,stable=null,pair=null,sale=null,strategicSale=null;
  const solitary=new Map();
  function score(adds,cost,sold=null){
    const pool=poolFor({adds,sold});
    const xi=bestXI(pool,result.shapes);
    if(!xi)return null;
    const forecast=engine.evaluate(pool,xi,adds);
    const net=cost-(sold?income(sold):0);
    const used=adds.every(p=>xi.lineup.includes(p)||forecast.later&&forecast.weeks.some(week=>week.lineup.some(q=>p.id===q.id)));
    return {adds,xi,cost,total:xi.total,sold,net,income:cost-net,remaining:budget-net,used,...forecast};
  }
  for(let i=0;i<candidates.length;i++){
    const first=candidates[i];
    if(first.cost>limit)continue;
    for(let j=i;j<candidates.length;j++){
      const second=candidates[j];
      const cost=first.cost+(i===j?0:second.cost);
      if(cost>limit)continue;
      const adds=i===j?[first]:[first,second];
      const offer=score(adds,cost);
      if(!offer)continue;
      if(i===j&&cost<=budget)solitary.set(first.id,offer);
      if(!offer.used)continue;
      if(cost>budget){financed.push(offer);continue;}
      if(!competitive(offer,stay))continue;
      for(const q of adds){
        const seen=inspections.get(q.id);
        if(!seen||beats(offer,seen)||seen.sum==null&&safer(offer,seen))inspections.set(q.id,offer);
      }
      frontier.push(offer);
      if(hold&&offer.total<=hold.total||!adds.every(p=>offer.xi.lineup.includes(p)))continue;
      if(safer(offer,best))best=offer;
      if(adds.length===1&&safer(offer,single))single=offer;
      if(adds.length===2&&safer(offer,pair))pair=offer;
      if(adds.every(p=>byId.get(p.id)?.stable)&&safer(offer,stable))stable=offer;
    }
  }
  const compared=frontier.filter(p=>p.sum!=null);
  if(stay?.sum!=null&&budget>=0)compared.push(stay);
  const leader=compared.reduce((a,p)=>beats(p,a)?p:a,null);
  const safety=(a,b)=>a.critical.length-b.critical.length||a.fragile.length-b.fragile.length||
    a.rotation.length-b.rotation.length;
  const compareSales=(a,b)=>b.sum-a.sum||safety(a,b)||a.income-b.income||a.cost-b.cost;
  const floor=best?.total??hold?.total??-Infinity;
  // Selling never raises the upper bound for either XI. A sale is of interest
  // if it beats the best plan without a sale on either time scale.
  const canBeat=p=>p.total>(sale?.total??floor)||p.sum!=null&&p.sum>(leader?.sum??-Infinity)&&
    (!strategicSale||p.sum>=strategicSale.sum);
  for(const opt of financed.sort((a,b)=>(b.sum??-Infinity)-(a.sum??-Infinity)||b.total-a.total)){
    if(!canBeat(opt))continue;
    const variants=[];
    for(const player of sellers){
      if(budget+income(player)<opt.cost)continue;
      const next=score(opt.adds,opt.cost,player);
      if(!next?.used)continue;
      if(next.total>floor&&next.adds.every(q=>next.xi.lineup.includes(q))&&safer(next,sale))sale=next;
      if(next.sum!=null&&next.sum>(leader?.sum??-Infinity)){
        variants.push(next);
        if(!strategicSale||compareSales(next,strategicSale)<0)strategicSale=next;
      }
      if(!canBeat(opt))break;
    }
    if(strategicSale?.adds===opt.adds){
      const worse=variants.find(p=>p.sum===strategicSale.sum&&p.fragile.length>strategicSale.fragile.length);
      if(worse)strategicSale.avoided={name:worse.sold.name,covered:11-worse.fragile.length};
      if(sale?.adds===opt.adds&&sale.total===strategicSale.total)sale=strategicSale;
    }
  }
  const threshold=best?Math.min(best.total,lost&&current?current.total:best.total)-1:null;
  const saving=best&&frontier.filter(p=>p.total>=threshold).sort((a,b)=>a.cost-b.cost||b.total-a.total)[0];
  const cover=!hold?frontier.filter(p=>p.adds.length===2&&!p.missing.length)
    .sort((a,b)=>a.fragile.length-b.fragile.length||b.total-a.total||a.cost-b.cost)[0]:null;
  // Keep the possible loss relative to the maximum explicit, in points.
  // Prefer an intact squad, cover and regular starters within a single point.
  const top=strategicSale??leader;
  const choices=strategicSale?[...compared,strategicSale]:compared;
  const prudent=choices.filter(p=>p.sum>=top.sum-1).sort((a,b)=>
    Number(!!a.sold)-Number(!!b.sold)||safety(a,b)||a.net-b.net||b.sum-a.sum)[0];
  const cheapest=compared.slice().sort((a,b)=>a.net-b.net||b.sum-a.sum)[0];
  function returns(p){
    if(p.sum==null||!cheapest||p===cheapest)return null;
    const extra=p.net-cheapest.net,gain=p.sum-cheapest.sum;
    return {extra,gain,rate:extra>0?gain*1e7/extra:null};
  }
  let value=null;
  for(const p of compared){
    if(returns(p)?.rate>(value?returns(value).rate:0))value=p;
  }
  function alternative(p){
    if(p.sum==null)return null;
    // A sale and a purchase with the same net spend have different obligations.
    // A counteroffer never requires a new sale.
    return compared.filter(q=>q.net<=p.net&&q.sum>=p.sum&&q.critical.length<=p.critical.length&&
      q.fragile.length<=p.fragile.length&&q.rotation.length<=p.rotation.length&&(q.net<p.net||q.sum>p.sum+.005))
      .reduce((a,q)=>beats(q,a)?q:a,null);
  }
  let wager=null;
  for(const p of choices){
    if(!p.rotation.length||p.risk!=='Alto')continue;
    const stress=engine.stress(poolFor(p),p);
    if(stress.high>p.sum&&(!wager||stress.high>wager.high)){
      wager=p;
      wager.high=stress.high;
    }
  }
  function detail(p){
    const pool=poolFor(p);
    return {...engine.stress(pool,p),absences:engine.absences(pool,p),roi:returns(p),alternative:alternative(p)};
  }
  function inspect(id){
    const p=solitary.get(id)??inspections.get(id);
    if(!p)return {eligible:candidates.some(q=>q.id===id)};
    return {p,...detail(p)};
  }
  const plans=[];
  for(const [title,p] of [['Recomendado',prudent],['Máximo acumulado',top],['Mejor sin venta adicional',leader],['Máximo ahora sin vender',best],
      ['Apuesta de riesgo',wager],['Con recambio',cover],['Mayor rendimiento por euro',value],
      ['Titulares habituales',stable],['Un fichaje',single],['Dos fichajes',pair],['Ahorro',saving],
      ['Con una venta',strategicSale],['Con una venta ahora',sale]]){
    if(!p||p===stay||plans.includes(p))continue;
    Object.assign(p,{title},detail(p));
    plans.push(p);
  }
  return {current,hold,initial,stay,prudent,top,leader,wager,cheapest,horizon,day:result.round.day,inspect,
    locked,budget,lost,byId,estimates:engine.estimates,plans,stable,best,sale,threshold,eligible:candidates.length,count:frontier.length};
}
