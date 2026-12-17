import {bestXI,reprice} from './core.mjs?v=288';
import {roles} from './continuity.mjs?v=286';
import {strategy} from './strategy.mjs?v=319';

// Descriptive sensitivity only. No price, opposing manager or Monte Carlo
// result is fed back into the ranking. Seeds are stable across all plans.
const trials=4096;
const unavailable=reason=>({win:null,trials:0,reason});
function randomFor(day,id){
  let seed=2166136261;
  for(const c of day+'/'+id)seed=Math.imul(seed^c.charCodeAt(0),16777619);
  return ()=>{
    let t=seed=seed+0x6D2B79F5|0;
    t=Math.imul(t^(t>>>15),t|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}

function outcomes(p,first){
  if(!Number.isFinite(p.chance)||p.chance<=0||p.chance>1||p.unlistedBy)return null;
  const games=(p.history||[]).filter(g=>g.role==='x'||Number.isFinite(g.base));
  const played=games.filter(g=>g.role!=='x').map(g=>g.base);
  if(games.length<8||played.length<5)return null;
  // The current fixture already has the model's weighted distribution.
  // Later projections carry the same object, but need their own role mix.
  if(first&&p.outcomes?.length)return p.outcomes;
  const starts=games.filter(g=>g.role==='s').map(g=>g.base);
  const bench=games.filter(g=>g.role==='b'||g.role==='x').map(g=>g.role==='x'?0:g.base);
  if(starts.length<3)return null;
  // If no bench history exists, assume zero when not starting instead of
  // manufacturing substitute appearances. Unknown outcomes never enter.
  if(!bench.length)bench.push(0);
  return [...starts.map(x=>[x,p.chance/starts.length]),...bench.map(x=>[x,(1-p.chance)/bench.length])];
}

function players(xi){
  if(xi?.lineup?.length!==11||!Number.isFinite(xi.total))return null;
  const slots=new Map();
  for(const p of xi.lineup){
    const mult=p.id===xi.captain?.id?p.mult:1;
    if(!p.id||slots.has(p.id)||![1,1.5,2,3].includes(mult))return null;
    slots.set(p.id,{p,mult});
  }
  return !xi.captain||slots.has(xi.captain.id)?slots:null;
}

function compare(day,plan,initial){
  const missing=()=>unavailable('Se necesitan dos onces completos en todas las jornadas.');
  if(!Number.isFinite(plan?.sum)||!Number.isFinite(initial?.sum))return missing();
  const left=[plan.xi,...(plan.weeks||[])],right=[initial.xi,...(initial.weeks||[])];
  if(left.length!==right.length)return missing();
  const gaps=new Int32Array(trials);
  let expected=0,changed=false;
  for(let week=0;week<left.length;week++){
    const a=players(left[week]),b=players(right[week]);
    if(!a||!b)return missing();
    for(const id of new Set([...a.keys(),...b.keys()])){
      const m=a.get(id)?.mult??0,n=b.get(id)?.mult??0;
      if(m===n)continue;
      changed=true;
      const p=(a.get(id)||b.get(id)).p;
      const draw=outcomes(p,week===0);
      if(!draw)return unavailable('Historial insuficiente para comparar los jugadores que cambian.');
      const cdf=[];
      let mass=0,mean=0;
      for(const [points,w] of draw){
        if(!(w>0)||!Number.isFinite(w)||!Number.isFinite(points))continue;
        // Same observation in both XIs, including negative scores and
        // captain rounding. A shared captain contributes exactly zero.
        const delta=Math.round(points*m)-Math.round(points*n);
        mean+=delta*w;
        mass+=w;
        cdf.push([mass,delta]);
      }
      if(!mass)return unavailable('Faltan resultados comparables.');
      expected+=mean/mass;
      const rand=randomFor(day+week,id);
      for(let i=0;i<trials;i++){
        const u=rand()*mass;
        for(const [limit,x] of cdf)if(u<limit){gaps[i]+=x;break;}
      }
    }
  }
  if(!changed)return unavailable('Los onces y sus capitanes son iguales.');
  // Center historical residuals at the schedule-adjusted projected margin.
  // A tie at whole-point resolution is never counted as a win.
  const shift=plan.sum-initial.sum-expected;
  let wins=0;
  for(const x of gaps)if(x+shift>=.5)wins++;
  return {win:wins/trials,trials,
    reason:'Simulación exploratoria frente al equipo original. Los empates no cuentan como victorias. Puede sobrestimar la ventaja y no prevé futuras lesiones.'};
}

function opponents(r,plan,now){
  const grouped=new Map();
  for(const q of plan?.adds||[]){
    if(q.free||q.ownerId==null||!q.owner||q.own||q.replay)continue;
    if(!grouped.has(q.ownerId))grouped.set(q.ownerId,[]);
    grouped.get(q.ownerId).push(q);
  }
  if(!grouped.size)return [];
  const horizon=1+(plan.weeks?.length||0);
  const all=[...r.own,...r.deals];
  // A non-tradable reserve may still enter the seller's XI.
  const priced=new Map(all.map(p=>[p.id,p]));
  for(const p of r.players)if(!priced.has(p.id)&&p.premiums)priced.set(p.id,reprice(p,p.price??p.value));
  const engine=horizon>1&&strategy({players:[...priced.values()],shapes:r.shapes,
    byId:roles(r.players),horizon,day:r.round.day,cut:now,method:'schedule'});
  function total(team){
    const xi=bestXI(team,r.shapes);
    if(!xi)return null;
    return engine?engine.evaluate(team,xi,[]).sum:xi.total;
  }
  return [...grouped].map(([owner,adds])=>{
    const team=[...priced.values()].filter(p=>p.ownerId===owner);
    const ids=new Set(adds.map(p=>p.id));
    const before=total(team),after=total(team.filter(p=>!ids.has(p.id)));
    const comparable=Number.isFinite(plan.sum)&&Number.isFinite(before)&&Number.isFinite(after);
    return {name:adds[0].owner,loss:comparable?Math.max(0,before-after):null,
      income:adds.reduce((sum,p)=>sum+p.cost,0),players:adds.map(p=>p.name)};
  });
}

export function impact(r,plan,initial,{now=Date.now()}={}){
  return {...compare(r.round.day,plan,initial),rivals:opponents(r,plan,now)};
}
