import {bestXI} from './core.mjs?v=288';
import {roles} from './continuity.mjs?v=286';

const hour=3600000;
const positive=x=>Number.isSafeInteger(x)&&x>0;
const safer=(a,b)=>!b||a.total>b.total||a.total===b.total&&a.cost<b.cost;
const eligible=p=>!p.own&&positive(p.cost)&&p.supported&&p.chance>=.7&&
  Number.isFinite(p.probability)&&p.probability>=70&&p.probability<=100&&
  !p.unlistedBy&&p.scores?.length>=2&&!['injured','suspended','doubt'].includes(p.status);
export function plan(result,{cash,loss,credit=0,reserve=0,keep=[],offers=new Map(),source='clause',sell=true,now=Date.now()}){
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
  let best=null,single=null,stable=null,pair=null,sale=null;
  const frontier=[];
  function score(adds,base,cost,sold=null){
    const xi=bestXI([...base,...adds],result.shapes);
    if(!xi||!adds.every(p=>xi.lineup.includes(p)))return null;
    return {adds,xi,cost,total:xi.total,sold,remaining:budget+(sold?income(sold):0)-cost};
  }
  const all=[];
  for(let i=0;i<candidates.length;i++){
    const first=candidates[i];
    if(first.cost>limit)continue;
    for(let j=i;j<candidates.length;j++){
      const second=candidates[j];
      const cost=first.cost+(i===j?0:second.cost);
      if(cost>limit)continue;
      const adds=i===j?[first]:[first,second];
      const offer=score(adds,squad,cost);
      // An unused purchase can always be dropped at a lower cost.
      if(!offer)continue;
      if(cost>budget){all.push(offer);continue;}
      if(hold&&offer.total<=hold.total)continue;
      if(safer(offer,best))best=offer;
      if(adds.length===1&&safer(offer,single))single=offer;
      if(adds.length===2&&safer(offer,pair))pair=offer;
      if(adds.every(p=>byId.get(p.id)?.stable)&&safer(offer,stable))stable=offer;
      frontier.push(offer);
    }
  }
  // A sale cannot improve the optimum reachable with the original squad plus
  // those same purchases. Only recalculate if a seller is actually in that XI.
  const floor=best?.total??hold?.total??-Infinity;
  for(const opt of all.sort((a,b)=>b.total-a.total||a.cost-b.cost)){
    if(opt.total<=(sale?.total??floor))break;
    for(const player of sellers){
      if(budget+income(player)<opt.cost)continue;
      const newPlan=opt.xi.lineup.includes(player)?
        score(opt.adds,squad.filter(p=>p!==player),opt.cost,player):
        {...opt,sold:player,remaining:budget+income(player)-opt.cost};
      if(newPlan&&newPlan.total>floor&&safer(newPlan,sale))sale=newPlan;
      if(sale?.total===opt.total)break;
    }
  }
  const threshold=best?Math.min(best.total,lost&&current?current.total:best.total)-1:null;
  const saving=frontier.filter(p=>p.total>=threshold).sort((a,b)=>a.cost-b.cost||b.total-a.total)[0];
  // Stress-test each arrival separately. It must be possible to field
  // a complete XI even after losing that signing.
  const missing=p=>p.adds.filter(q=>!bestXI([...squad.filter(s=>s!==p.sold),...p.adds.filter(a=>a!==q)],result.shapes));
  const cover=!hold?frontier.sort((a,b)=>b.total-a.total||a.cost-b.cost).find(p=>p.adds.length===2&&!missing(p).length):null;
  if(sale)sale.income=income(sale.sold);
  const plans=[];
  for(const [title,p] of [['Titulares habituales',stable],['Máxima puntuación',best],
      ['Con recambio',cover],['Un fichaje',single],['Dos fichajes',pair],['Ahorro',saving],['Con una venta',sale]]){
    if(!p||plans.some(q=>q===p))continue;
    p.title=title;
    p.missing=missing(p);
    plans.push(p);
  }
  return {current,hold,locked,budget,lost,byId,plans,stable,best,sale,threshold,eligible:candidates.length,count:frontier.length};
}
