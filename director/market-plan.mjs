import {fit} from './market-fit.mjs?v=320';

const valid=p=>Number.isFinite(p?.sum)&&Number.isSafeInteger(p.remaining)&&p.remaining>=0;
const levels=['Bajo','Medio','Alto'];
const EPS=1e-8;
const coverage=(a,b)=>a.critical.length<=b.critical.length&&a.fragile.length<=b.fragile.length;
function comparable(a,b){
  return levels.includes(a.risk)&&levels.includes(b.risk)&&levels.indexOf(a.risk)<=levels.indexOf(b.risk)
    &&coverage(a,b)&&a.rotation.length<=b.rotation.length;
}
const pack=(q,p)=>({id:q.id,name:q.name,cost:q.cost,position:q.position,free:q.free,
  sum:p.sum,risk:p.risk,remaining:p.remaining});
const byCost=(a,b)=>a.cost-b.cost||b.sum-a.sum||a.id.localeCompare(b.id);
const byScore=(a,b)=>Math.abs(b.sum-a.sum)>EPS?b.sum-a.sum:byCost(a,b);

// All counterfactuals share the same sale, prices, eligibility, starting
// squad and fixtures. Release precisely one pin, never all the other pins.
export function guideFor({plan,market,pinned,day,evaluate,squad,byId,estimates}){
  const {adds,sold}=plan;
  if(!adds.length)return null;
  const ids=new Set(adds.map(q=>q.id));
  const score=list=>evaluate(squad(list,sold),list,sold);
  const baseline=score([]);
  const notes=fit({plan,team:squad(adds,sold),baseline,day,byId,estimates});
  const steps=adds.map(q=>{
    const others=adds.filter(x=>x.id!==q.id);
    const without=others.length?score(others):baseline;
    const gain=valid(without)?plan.sum-without.sum:null;
    const omit=gain!==null&&gain<=1+EPS&&comparable(without,plan);
    const options=[],similar=[];
    const room=plan.remaining+q.cost;
    for(const x of market){
      if(ids.has(x.id)||x.cost>room||x.replay)continue;
      const p=score([...others,x]);
      if(!valid(p))continue;
      const safe=comparable(p,plan);
      const alternative={...pack(x,p),safe,warning:!coverage(p,plan)?'Menos cobertura':
        p.rotation.length>plan.rotation.length?'Más rotación':null};
      options.push(alternative);
      if(safe&&p.sum>=plan.sum-1-EPS)similar.push(alternative);
    }
    // Exchange ceiling: stop at the cheapest comparable single substitute.
    // An unopposed player has a cash limit, not a defensible valuation.
    const reference=similar.sort(byCost)[0]||null;
    const cap=q.free||q.replay?null:omit?0:reference?.cost??null;
    const safe=options.filter(o=>o.safe).sort(byScore);
    const winner=safe[0]||options.sort(byScore)[0]||null;
    const dominates=safe.filter(o=>o.sum>=plan.sum-EPS&&o.cost<=q.cost&&
      (o.cost<q.cost||o.sum>plan.sum+EPS)).sort(byScore)[0];
    const backup=dominates||winner;
    const upside=options.filter(o=>!o.safe&&o.risk===plan.risk&&o.warning&&o.cost<=q.cost&&
      o.sum>Math.max(plan.sum,backup?.sum??-Infinity)+1+EPS).sort(byScore)[0];
    const loss=backup?plan.sum-backup.sum:null;
    return {id:q.id,name:q.name,cost:q.cost,free:q.free,replay:!!q.replay,
      pinned:pinned.includes(q.id),gain,omit,without:valid(without)?without.sum:null,
      protects:valid(without)&&!coverage(without,plan),alternatives:similar.length,
      reference,cap,room,backup,upside,loss,better:!!dominates};
  });
  // Order by bottlenecks. Auction times and protections are unknown, so
  // there is no claim that a particular bid will be accepted or expire.
  steps.sort((a,b)=>Number(a.omit)-Number(b.omit)||a.alternatives-b.alternatives||
    Number(!!a.backup)-Number(!!b.backup)||(b.loss??0)-(a.loss??0)||
    Number(!!a.free)-Number(!!b.free)||a.id.localeCompare(b.id));
  let rest=plan.cost;
  for(const step of steps){
    rest-=step.cost;
    step.reserve=rest;
  }
  return {steps,notes};
}
