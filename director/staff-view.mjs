import {sharedFeed} from './evidence.mjs?v=303';
import {context,analyzeTeam} from './staff.mjs?v=344';
const pct=x=>Math.round(100*x)+ '\u00a0%';
const number=n=>n.toLocaleString('es-ES',{maximumFractionDigits:1});
const names=ps=>ps.map(p=>p.name).join(', ');
const roles={PT:'portería',DF:'defensa',MC:'medio',MP:'mediapunta',DL:'ataque',B:'suplente'};

function card(row,main,escape){
  const {plan,mean,low,high,missing,incoming,outgoing}=row;
  const changes=incoming.length?(incoming.length===1?'Entra ':'Entran ')+names(incoming)+(outgoing.length===1?' · Sale ':' · Salen ')+names(outgoing):'Mismos jugadores';
  return '<section class="dd-staff-row"><b>'+escape(plan.formation+' · '+plan.captain.name)+'</b>'+
    '<span>'+number(mean)+' pts</span><small>'+(main?'Once actual':escape(changes))+'</small>'+
    '<div><span>Menos de 50<b>'+pct(low)+'</b></span><span>Más de 75<b>'+pct(high)+'</b></span>'+
    '<span>Alguno sin jugar<b>'+pct(missing)+'</b></span></div></section>';
}
function player(info,escape){
  const {p,time,accuracy,matchup,relation,flags,pieces,limit,inXI}=info;
  const notes=[];
  if(p.status==='suspended')notes.push('Sancionado para esta jornada.');
  if(p.status==='injured')notes.push('Baja por lesión.');
  if(flags.length)notes.push(flags.join(' · ')+'.');
  if(time.last)notes.push('Última aparición verificada · J'+time.last[0]+' · '+time.last[1]+' min · '+roles[time.last[2]]+'.');
  if(time.starting!==null)notes.push('Si es titular, '+time.starting+' min de media en '+time.starts+' partidos.');
  if(time.later!==null)notes.push('Si entra de cambio, '+time.later+' min de media en '+time.subs+' partidos.');
  if(time.estimate!==null&&p.chance>0)notes.push('Estimación incluyendo las veces que no juega · '+time.estimate+' min.');
  if(!time.last)notes.push('Sin minutos recientes verificables.');
  if(pieces.length)notes.push('Balón parado · '+pieces.join(', ')+'.');
  if(time.pen)notes.push('Lanzó al menos un penalti en las actas recientes.');
  if(relation)notes.push('Fue titular '+relation.withStarts+' de '+relation.withN+' veces con '+relation.name+
    ' de inicio y '+relation.withoutStarts+' de '+relation.withoutN+' sin él. Es una coincidencia histórica, pendiente de confirmar.');
  const ref=matchup?.points,trend=matchup?.trend;
  if(ref)notes.push('Ante '+p.rival+', los titulares de su posición '+(p.fixture.home?'en casa':'fuera')+
    ' promedian '+number(ref.value)+' frente a '+number(ref.league)+' pts en Liga ('+ref.n+' notas).');
  if(trend)notes.push(p.rival+' · '+number(trend.value)+' '+trend.label+' por partido frente a '+number(trend.league)+
    ' en Liga en la misma condición ('+trend.n+' partidos).');
  if(accuracy)notes.push('En el rango '+accuracy.range+' % '+(accuracy.local?'de su club':'de la Liga')+
    ' acertaron '+accuracy.hits+' de '+accuracy.n+' titularidades. Promedio previsto del '+accuracy.expected+' %.');
  if(limit){
    const {alternative:a,threshold:t}=limit;
    notes.push((a.incoming.length===1?'Sin él entraría ':'Sin él entrarían ')+names(a.incoming)+' · '+a.plan.formation+' · Capitán '+a.plan.captain.name+
      ' · '+number(a.mean)+' pts simulados.');
    if(t)notes.push('El once actual gana con una titularidad '+(t.above?'superior':'inferior')+' al '+pct(t.at)+'.');
  }
  return '<details class="dd-staff-person"><summary><b>'+escape(p.name)+'</b><small>'+(inXI?'Once':'Banco')+
    (Number.isFinite(p.probability)?' · '+p.probability+' %':' · Sin %')+'</small></summary>'+
    notes.map(s=>'<p>'+escape(s)+'</p>').join('')+'</details>';
}
export function view(a,escape){
  const [current,...others]=a.plans;
  const list=others.sort((x,y)=>y.mean-x.mean);
  const alt=a.safer||list[0];
  const rest=list.filter(x=>x!==alt);
  return (current?'<small>10.000 escenarios por opción · '+a.plans.length+' variantes</small>'+card(current,true,escape)+
    (alt?'<h4>'+(a.safer?'Menos riesgo y concentración':'Otra opción')+'</h4>'+card(alt,false,escape):'')+
    (rest.length?'<details><summary>Ver otras '+rest.length+' variantes</summary>'+rest.map(x=>card(x,false,escape)).join('')+'</details>':''):
    '<p>Sin simulación conjunta hasta contar con once plazas, capitán y puntuaciones suficientes.</p>')+
    a.exposure.map(t=>'<p>Comparten club · '+escape(t.players.join(', '))+
      (t.defense>=2?'. Hay '+t.defense+' jugadores entre portería y defensa.':'.')+'</p>').join('')+
    '<h4>Jugador por jugador</h4>'+a.details.map(x=>player(x,escape)).join('')+
    '<details><summary>Cómo interpretar estas cifras</summary><p>La simulación combina titularidades, suplencias y ausencias. Usa notas reales, modera los resultados extraordinarios y comparte partidos entre compañeros. Incluye el bono del capitán. La media puede diferir de la fórmula del 70 %.</p>'+
    '<p>El umbral compara los dos onces manteniendo las demás estimaciones. Se muestra solo si hay suficientes registros de ambos roles y un cruce posible. Las actas de LaLiga aportan minutos reglamentarios aproximados de las últimas seis fechas. Las salidas por lesión o expulsión no fijan la duración habitual.</p>'+
    '<p>Los rangos comparan pronósticos guardados antes del inicio con titulares oficiales. Se usan al menos 30 observaciones de Liga y 10 del club para mostrar el dato local.</p></details>';
}
export async function renderStaff(box,result,forecasts,excluded,escape){
  const feed=await sharedFeed();
  if(!box.isConnected)return;
  const c=context(result,forecasts,feed,Date.now());
  const audit=analyzeTeam(result,c,[],excluded);
  box.innerHTML=(feed?'':'<p>Actas y calibración no disponibles. Solo se muestran datos verificados.</p>')+view(audit,escape);
}
