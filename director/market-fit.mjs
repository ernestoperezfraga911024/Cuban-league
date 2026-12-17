// Explain the chosen XIs. Role and fixture effects already enter the model.
// These observations must never add or subtract points a second time.
const weeks=p=>p?[p.xi,...(p.weeks||[])]:[];
const full=xi=>xi?.lineup?.length===11&&new Set(xi.lineup.map(p=>p.id)).size===11;
const inXI=(xi,p)=>xi.lineup.some(q=>q.id===p.id);

export function fit({plan,team,baseline,day,byId,estimates}){
  const xis=weeks(plan),before=weeks(baseline),adds=plan?.adds||[];
  if(!adds.length||!xis.length||!xis.every(full)||!Number.isInteger(day))return [];
  const bought=new Set(adds.map(p=>p.id));
  const selected=team.filter(p=>xis.some(x=>inXI(x,p)));
  const arrivals=selected.filter(p=>bought.has(p.id));
  if(!arrivals.length)return [];
  const others=selected.filter(p=>!bought.has(p.id));
  const pool=[...arrivals,...others];
  function rival(p,i){
    const e=estimates?.get(p.id),match=e?.games?.[i-1];
    const f=i===0?e?.currentFactor:match?.normal&&match.factor;
    return f?.n>=5&&Number.isFinite(f.rival)?f.rival:null;
  }
  const favorable=(a,b)=>xis.findIndex((xi,i)=>inXI(xi,a)&&!inXI(xi,b)&&
    rival(a,i)>=.3&&rival(b,i)<=-.3);
  let shared,rotation,calendar,overlap,bench;
  for(const p of adds){
    const used=arrivals.find(q=>q.position&&q.position===p.position);
    if(used&&!arrivals.some(q=>p.id===q.id)){
      bench=`${p.name} y ${used.name} son ${used.position}. Solo ${used.name} entra en los onces previstos.`;
      break;
    }
  }
  for(const [i,a] of arrivals.entries())for(const b of pool.slice(i+1)){
    if(!a.position||a.position!==b.position)continue;
    const first=byId?.get(a.id)?.alert,second=byId?.get(b.id)?.alert;
    // Both signals must come from the club's matched historical lineups.
    if(!shared&&a.team&&a.team===b.team&&first?.name&&first.name===second?.name)
      shared=`${a.name} y ${b.name} fueron titulares con menos frecuencia cuando ${first.name} salió de inicio.`;
    if(xis.length<2)continue;
    const left=favorable(a,b),right=favorable(b,a);
    if(!calendar&&left>=0&&right>=0)
      calendar=`Rivales favorables en jornadas distintas. ${a.name} entra en J${day+left} y ${b.name} en J${day+right}.`;
    const both=xis.filter(x=>inXI(x,a)&&inXI(x,b)).length;
    if(!both&&!rotation)
      rotation=`${a.name} y ${b.name} se alternan. Nunca coinciden en el once previsto.`;
    if(!overlap&&bought.has(b.id)&&both>0&&both<xis.length)
      overlap=`${a.name} y ${b.name} coinciden en el once en ${both} de ${xis.length} jornadas.`;
  }
  let peak=2,club,shape;
  for(const [i,xi] of xis.entries()){
    const used=arrivals.filter(p=>inXI(xi,p));
    if(!used.length)continue;
    for(const p of used){
      if(!p.team||!p.club)continue;
      const count=xi.lineup.filter(q=>q.team===p.team).length;
      if(count>peak){
        peak=count;
        club=`En J${day+i} tendrías ${count} titulares del mismo club (${p.club}).`;
      }
    }
    const prior=before[i];
    if(!shape&&full(prior)&&prior.formation&&xi.formation&&prior.formation!==xi.formation)
      shape=`En J${day+i} el once pasa de ${prior.formation} a ${xi.formation} con ${used.map(p=>p.name).join(' + ')}.`;
  }
  return [shared,bench||calendar||rotation||overlap,club,shape].filter(Boolean).slice(0,3);
}
