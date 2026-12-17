import {factor,reprice,bestXI} from './core.mjs?v=318';
import {returnsFor,dateOf} from './returns.mjs?v=319';

const dayMs=86400000;
const positive=n=>Number.isSafeInteger(n)&&n>0;
const ticks=ms=>Date.parse(dateOf(ms))/dayMs;
const formatHour=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',hourCycle:'h23'});
function boundary(value,sign){
  const levels=sign>0?[5000000,10000001]:[10000000,4999999];
  const target=levels.find(x=>sign*(x-value)>0);
  if(!target)return null;
  return {from:factor(value),to:factor(target),gap:Math.abs(target-value),target};
}
// Two completed daily moves, in the same direction. Extrapolate the smaller
// move at most twice. Beyond that retain the band, never compound a growth rate.
export function pricesFor(r,{priceDays=[],thresholds=new Map(),calendar=[],now=Date.now()}){
  const records=new Map(),paths=new Map();
  if(!Number.isFinite(r.capturedAt))return paths;
  const today=ticks(r.capturedAt),first=r.round.day;
  for(const row of priceDays){
    const t=Date.parse(row.captured_at);
    if(!(t<=r.capturedAt&&t<=now)||dateOf(t)!==row.day||!row.prices)continue;
    const d=ticks(t);
    if(!records.has(d)||t>records.get(d).t)records.set(d,{t,values:row.prices});
  }
  const deadlines=new Map([[first,r.round.start]]);
  for(const c of calendar||[]){
    if(c.day<=first||c.day>38)continue;
    const at=Math.min(...(c.games||[]).map(g=>Date.parse(g[2])).filter(t=>t>now));
    if(Number.isFinite(at))deadlines.set(c.day,at);
  }
  const fresh=r.capturedAt<=now&&now-r.capturedAt<dayMs;
  const early=+formatHour.format(r.capturedAt)<12;
  for(const p of r.players){
    if(!positive(p.value))continue;
    const manual=thresholds.get(p.id);
    if(manual&&positive(manual.value)&&Number.isInteger(manual.day)&&manual.day>=first&&manual.day<=38){
      paths.set(p.id,{price:{...manual,manual:true,from:factor(p.value),to:factor(manual.value)}});
      continue;
    }
    // A morning poll that still carries yesterday's quote is not a flat day.
    const last=early&&records.get(today-1)?.values[p.id]===p.value?today-1:today;
    const one=records.get(last-1)?.values[p.id],two=records.get(last-2)?.values[p.id];
    const a=p.value-one,b=one-two;
    if(fresh&&positive(one)&&positive(two)&&a*b>0){
      const delta=Math.sign(a)*Math.min(Math.abs(a),Math.abs(b));
      const change=boundary(p.value,Math.sign(delta));
      if(change&&change.gap<=2*Math.abs(delta)){
        const steps=Math.ceil(change.gap/Math.abs(delta));
        const day=[...deadlines].filter(([,at])=>at>now&&ticks(at)>=last+steps)
          .map(([n])=>n).sort((x,y)=>x-y)[0];
        const value=p.value+steps*delta;
        if(day&&positive(value)&&factor(value)===change.to){
          paths.set(p.id,{price:{...change,delta,steps,day,value,manual:false}});
          continue;
        }
      }
    }
    const near=[boundary(p.value,1),boundary(p.value,-1)].filter(Boolean).sort((a,b)=>a.gap-b.gap)[0];
    if(near?.gap<=100000)paths.set(p.id,{watch:near});
  }
  return paths;
}

// Clone only the market view. Real offers, ownership, published lineups and
// the actual value used to settle transactions are always left intact.
export function projectMarket(r,options={}){
  const returns=returnsFor(r,options),prices=pricesFor(r,options);
  const byId=new Map();
  for(const p of r.players){
    const back=returns.get(p.id),movement=prices.get(p.id);
    const pending=['injured','doubt'].includes(p.status)&&!back;
    if(!back&&!movement&&!pending)continue;
    const price=movement?.price;
    byId.set(p.id,{future:{...movement,back,pending},price:price?.day===r.round.day?price.value:p.value});
  }
  if(!byId.size)return r;
  function apply(p){
    const change=byId.get(p.id);
    if(!change)return p;
    const updated={...p,...change};
    return p.premiums?reprice(updated,change.price):updated;
  }
  const players=r.players.map(apply),own=r.own.map(apply),xi=bestXI(own,r.shapes);
  const deals=r.deals.map(p=>{
    const q=apply(p);
    if(!xi||!q.supported||!q.chance)return q;
    const after=bestXI([...own,q],r.shapes);
    const gain=after?Math.max(0,after.total-xi.total):null;
    const replaced=gain>0?xi.lineup.find(x=>!after.lineup.includes(x)):null;
    return {...q,gain,replaced,asCaptain:after?.captain?.id===q.id};
  });
  return {...r,players,own,deals,xi};
}
