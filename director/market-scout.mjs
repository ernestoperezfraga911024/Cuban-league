const known=Number.isFinite;
const mult=n=>'×'+String(n).replace('.',',');
const euro=n=>n.toLocaleString('es-ES',{useGrouping:'always'})+' €';
const tie=(a,b)=>a.cost-b.cost||String(a.id).localeCompare(String(b.id));
const strongest=(a,b)=>b.gain-a.gain||tie(a,b);
const weeks=plan=>[plan.xi,...plan.weeks];

function band(p,day,horizon){
  const {price,watch}=p.future||{};
  if(price&&price.day<day+horizon&&price.to!==price.from){
    const before=price.day>day?mult(price.from)+' hasta J'+(price.day-1)+' · ':'';
    return before+mult(price.to)+' desde J'+price.day+(price.manual?' (manual)':' (estimado)');
  }
  if(watch)return 'A '+euro(watch.gap)+' de pasar a '+mult(watch.to);
  const period='J'+day+(horizon>1?'–J'+(day+horizon-1):'');
  return mult(p.mult)+' en '+period+(price?.manual&&price.day<=day?' (manual)':' como referencia');
}

function continuity(role){
  if(role?.alert)return 'Puede perder el puesto ante '+role.alert.name+'.';
  if(!role?.n)return 'Sin historial de titularidad.';
  const record='Titular en '+role.starts+' de '+role.n;
  if(!role.stable)return record+' · Continuidad incierta.';
  // Report observed variability without subtracting a second risk penalty.
  const notes=(role.events||[]).filter(g=>g.role==='s'&&known(g.base)).map(g=>g.base);
  if(notes.length<5)return record+'.';
  const mean=notes.reduce((s,x)=>s+x,0)/notes.length;
  const deviation=notes.reduce((s,x)=>s+Math.abs(x-mean),0)/notes.length;
  return record+' · Desvío medio de '+deviation.toFixed(1).replace('.',',')+' pts al salir de inicio.';
}

// Independent single purchases against the same post-departure squad. The
// shortlist is informational: neither a second sale nor a pinned package is
// assumed here. Never add gains from separate positions to value a bundle.
export function scout({pool,market,budget,stay,evaluate,byId,day,horizon}){
  const best=new Map(),missing=new Set(),captains=[];
  const have=new Set(pool.map(p=>p.id));
  const reference=known(stay?.sum)?weeks(stay):null;
  for(const p of market){
    if(have.has(p.id)||!Number.isSafeInteger(p.cost)||p.cost<=0||p.cost>budget)continue;
    const plan=evaluate([...pool,p],[p]);
    if(!known(plan?.sum))continue;
    if(!reference){
      missing.add(p.position);
      continue;
    }
    const gain=plan.sum-stay.sum;
    if(gain<.005)continue;
    const {id,name,cost,position}=p,option={id,name,cost,position,gain};
    if(!best.has(position)||strongest(option,best.get(position))<0)best.set(position,option);

    // The common evaluator has already applied the opponent, venue, availability
    // and rounded premium for each fixture. Isolate just the armband on days
    // the recruit wears it, compared with that same day's incumbent.
    let bonusGain=0,count=0,first;
    for(const [i,xi] of weeks(plan).entries()){
      const c=xi.captain;
      if(c?.id!==id)continue;
      first??=c;
      count++;
      const current=reference[i].captain;
      bonusGain+=c.extra-(current?current.extra:0);
    }
    if(!count||!known(bonusGain)||bonusGain<.005)continue;
    captains.push({...option,bonusGain,weeks:count,mult:first.mult,trend:band(p,day,horizon),
      reason:continuity(byId.get(id))});
  }
  captains.sort((a,b)=>b.bonusGain-a.bonusGain||b.weeks-a.weeks||strongest(a,b));
  return {positions:[...best.values()].sort(strongest),captains:captains.slice(0,3),missing:[...missing].sort()};
}
