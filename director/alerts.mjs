// The private pilot defaults to the original owner. Other sides use the verified market mapping.
export const options={
  xi:'Cambios en el once recomendado',captain:'Cambio de capitán',
  injury:'Lesión de un titular',ban:'Sanción de un titular',
  drop:'Bajada de titularidad de 20 puntos o más',clause:'Clausulazos recibidos',
  signing:'Un jugador libre mejora mi once',
  protect:'Mi cláusula es baja frente al coste del relevo',
  windfall:'Un rival cobra 20 M o más en un día por cláusulas'
};
export const marketKinds=['signing','protect','windfall'];
export const kinds=Object.keys(options);
export const owner='4776132';
export function snapshot(result,previous,participantId=1){
  const xi=result.xi;
  if(result.participantId!==participantId||!result.scoredAt||!result.own.length)throw Error('projection');
  const day=result.round.day;
  const same=previous?.day===day;
  const squad=result.own.map(p=>({
    id:p.id,name:p.name,status:p.status||null,
    // An unpublished percentage or a model fallback is never a drop to zero.
    probability:p.probability??(same?previous.squad.find(x=>x.id===p.id)?.probability:null)??null
  }));
  const line=xi?.lineup.map(p=>p.id)??[];
  if(new Set(line).size!==line.length||line.some(id=>!squad.some(p=>p.id===id)))throw Error('line');
  return {day,squad,line,captain:xi?.captain?.id??null};
}

// References can change after a rebuild. Count identical confirmed transactions,
// with the original seller, buyer, date and amount, across the whole season.
export function clauses(events,prior={},since,seller=owner){
  const counts={},added=[];
  for(const e of events){
    if(e.from!==seller||!e.date)continue;
    const id=JSON.stringify([e.playerId,e.to,e.amount,e.date]);
    counts[id]=(counts[id]||0)+1;
    if(counts[id]>(prior[id]||0)&&e.date>=since)added.push(e.name);
  }
  const seen={...prior};
  for(const [key,n] of Object.entries(counts))seen[key]=Math.max(n,seen[key]||0);
  return {seen,added};
}

export function compare(before,after){
  const alerts=[];
  if(!before||!after||before.day!==after.day)return alerts;
  const old=new Map(before.squad.map(p=>[p.id,p])),now=new Map(after.squad.map(p=>[p.id,p]));
  const name=id=>now.get(id)?.name||old.get(id)?.name||'Jugador';
  for(const id of before.line){
    const a=old.get(id),b=now.get(id);
    if(!a||!b)continue;
    if(b.status!==a.status){
      if(b.status==='injured')alerts.push(['injury',b.name+' se ha lesionado.']);
      if(b.status==='suspended')alerts.push(['ban',b.name+' está sancionado.']);
    }
    if(Number.isFinite(a.probability)&&Number.isFinite(b.probability)&&a.probability-b.probability>=20)
      alerts.push(['drop',b.name+' baja del '+a.probability+' % al '+b.probability+' % de titularidad.']);
  }
  if(before.line.length===11&&after.line.length===11){
    const out=before.line.filter(id=>!after.line.includes(id)).map(name);
    const incoming=after.line.filter(id=>!before.line.includes(id)).map(name);
    if(out.length)alerts.push(['xi',(out.length===1?'Sale ':'Salen ')+out.join(', ')+
      (out.length===1?'. Entra ':'. Entran ')+incoming.join(', ')+'.']);
    if(before.captain!==after.captain)
      alerts.push(['captain',after.captain?'Nuevo capitán · '+name(after.captain)+'.':'Sin capitán recomendado.']);
  }else if(before.line.length===11)alerts.push(['xi','Ya no hay once completo. Revisa tu plantilla.']);
  else if(after.line.length===11)alerts.push(['xi','Tu once recomendado vuelve a estar completo.']);
  return alerts;
}
export function evaluate(previous,packet,team,enabled,side){
  const since=previous?.since||packet.date;
  const {seen,added}=clauses(packet.events,previous?.seen,since,side?.managerId);
  const current=team?snapshot(team,previous?.team,side?.id):null;
  const state={seen,since,team:current||previous?.team||null};
  const notices=added.map(name=>['clause','Te han fichado a '+name+' por su cláusula.']);
  notices.push(...compare(previous?.team,current));
  const lines=previous?notices.filter(([type])=>enabled.includes(type)).map(([,line])=>line):[];
  return {state,lines};
}
