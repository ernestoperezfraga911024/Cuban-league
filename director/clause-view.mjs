import {clauseWatch,watchStatus} from './clause-watch.mjs?v=346';
import {num,euro} from './advice.mjs?v=300';
import {icon} from './views.mjs?v=293';

const labels={high:'Riesgo alto',medium:'Riesgo medio',low:'Riesgo bajo',uncovered:'Difícil de cubrir',unknown:'Sin referencia'};
const price=n=>n<10000?euro(n):num(n/1e6,2)+' M';
export const signed=n=>Math.abs(n)<.05?'0,0':(n>0?'+':'')+num(n);
export function formationText(change,escape){
  if(!change)return '';
  const {day,from,to,cover}=change;
  const scheme=escape(from)+(from===to?'':' → '+escape(to));
  return 'J'+day+' · '+scheme+(cover?' · Entra '+escape(cover.name)+' ('+escape(cover.position)+') del banquillo':'');
}
const alert=item=>item.risk==='high'||item.risk==='medium';
const closedNotice='Cláusulas cerradas. Usa estos riesgos y recomendaciones para planificar la próxima apertura.';

function recommendation(item,escape){
  const {risk,reference,gap,peers,captain}=item;
  if(alert(item)){
    const action=risk==='high'?'Prioriza subir la cláusula a ':'Valora subir la cláusula a ';
    return action+euro(reference.cost)+'. Así cubrirías el fichaje de '+escape(reference.player.name)+'.';
  }
  if(risk==='low'){
    return 'Mantén la cláusula. '+(gap>0?escape(reference.player.name)+' solo cuesta '+price(gap)+' más.':
      'Lo que cobrarías ya cubre el fichaje de '+escape(reference.player.name)+'.');
  }
  if(risk==='uncovered'){
    const peer=peers[0];
    const reason=peer?'Con '+escape(peer.player.name)+' perderías unos '+num(-peer.delta)+
      ' puntos al recalcular '+(captain?'el once y la capitanía.':'el once.'):
      'Ningún relevo por cláusula mantiene el nivel y la seguridad del once.';
    return 'Prioriza protegerlo. '+reason;
  }
  return 'Consérvalo y vigila el mercado. Faltan jugadores comparables para justificar una subida.';
}

function playerView(item,horizon,{escape,portrait},partial){
  const {player:p,reference,alternative,auction,points,peers,loss,captain,appearances,risk,gap}=item;
  const impact=loss===null?(partial?'Sin él quedaría otra plaza vacía en este esquema.':'Sin él no podrías completar el once en alguna jornada.'):
    'Sin fichar, perderías unos '+num(loss)+' puntos en '+horizon+' J.';
  const role=horizon===1?'Titular esta jornada'+(captain?' y capitán':''):
    'Titular en '+appearances+' de '+horizon+' jornadas'+(captain?' · Capitán en '+captain:'');
  const reason=reference&&gap>0?escape(reference.player.name)+' cuesta '+price(gap)+' más que tu cláusula.':'';
  const row=(q,score,cost,delta,change)=>`<tr><th scope="row">${escape(q.name)}<small>${q.position?escape(q.position)+' · ':''}${q===p?'Tu equipo':escape(q.owner)}</small>
    ${change?'<small>'+formationText(change,escape)+'</small>':''}</th>
    <td>${num(score)}</td><td title="${euro(cost)}">${price(cost)}</td><td>${delta===null?'—':signed(delta)}</td></tr>`;
  const table=!peers.length?'':`<table><caption>${reference?'Relevos por cláusula':'Puntos similares, menor aporte al once'}</caption>
    <thead><tr><th scope="col">Jugador</th><th scope="col">Pts</th><th scope="col">Cláusula</th><th scope="col">Cambio</th></tr></thead>
    <tbody>${row(p,points,p.clause,null)}${peers.map(q=>row(q.player,q.points,q.cost,q.delta,q.change)).join('')}</tbody></table>
    <small>Mostramos el esquema de la primera jornada en que entra cada relevo. Pts es su proyección individual en ${horizon} J. Cambio es la diferencia para el equipo con el capitán incluido.</small>`;
  const conflict=alternative?.alert;
  const why=conflict?'Solo fue titular en '+conflict.withStarts+' de '+conflict.withN+' partidos con '+escape(conflict.name)+' de inicio.':
    alternative?.rotation?'Tiene riesgo de rotación.':'No se puede mantener la misma cobertura del once.';
  const note=alternative?`<p>${escape(alternative.player.name)} (${escape(alternative.player.position)} · ${price(alternative.cost)}) también puntúa a ese nivel. ${why}</p>`:'';
  const free=auction&&(!reference||auction.cost<reference.cost)?
    `<p>Libre comparable · ${escape(auction.player.name)} (${escape(auction.player.position)}) desde ${price(auction.cost)}. ${formationText(auction.change,escape)}. Precio de salida sujeto a subasta.</p>`:'';
  return `<details class="cw-player" data-level="${risk}">
    <summary><span class="dd-face">${portrait(p)}</span>
      <span><b>${escape(p.name)}</b><small>${escape(p.position)} · ${price(p.clause)}</small></span>
      <span class="cw-badge">${labels[risk]}</span>${icon('next')}
      ${alert(item)?'<span class="cw-gap">'+reason+'</span>':''}</summary>
    <div class="cw-info">
      <b>Cláusula actual · ${euro(p.clause)}</b>
      <p>${role}. ${impact}</p>
      <p class="cw-target"><b>Recomendación</b><br>${recommendation(item,escape)}</p>
      ${table}${note}${free}
    </div></details>`;
}

export function renderWatch(result,round,ui){
  const {items=[],horizon,status,partial,provisional}=result;
  if(status==='hidden')return '';
  const alerts=items.filter(alert);
  const note=status==='stale'?'Datos pendientes de actualizar':status==='incomplete'?'Falta un once completo':
    !items.length&&provisional?'Riesgo pendiente de confirmar':
    !items.length?'Sin jugadores que cumplan el filtro':
    alerts.length?'Vigila a '+ui.escape(alerts[0].player.name)+(alerts.length>1?' y '+(alerts.length-1)+' más':''):
    items.every(i=>!i.reference)?'Sin referencias fiables':'Sin riesgo alto o medio por precio';
  const head=`<div class="cw-head">${icon('shield')}<div><h3>Mis cláusulas</h3><small>${note}</small></div></div>`;
  if(!horizon)return head+'<p>Pulsa Actualizar para volver a comprobar el mercado, los puntos de Mister y tu once.</p>';
  const intro=status==='closed'?closedNotice:
    'Cierre · '+ui.time(round.cutoff)+' Miami. Comprueba los blindajes en Mister.';
  const period=horizon>1?'J'+round.day+' a J'+(round.day+horizon-1):'Solo J'+round.day;
  const scope=partial?'Comparación parcial de '+partial.size+' puestos. En cada esquema mantenemos las mismas vacantes ('+partial.gaps.join(', ')+').':
    horizon===1&&round.day<38?'Faltan datos para proyectar un once completo en las jornadas siguientes.':'';
  const notice=provisional?'<small class="cw-provisional"><b>Riesgo provisional</b> · Para los clubes sin alineación probable de la J'+round.day+', usamos las titularidades recientes.</small>':'';
  const list=items.map(i=>playerView(i,horizon,ui,partial)).join('');
  return head+`<div class="cw-body"><small><b>${period}</b>${ui.capturedAt?' · Mercado del '+ui.time(ui.capturedAt)+' Miami':''}</small>
    ${notice}${scope?'<small>'+scope+'</small>':''}<small class="cw-window" role="status">${intro}</small>
    ${list||(provisional?'<p>Con los datos disponibles, ningún titular supera todos los filtros. Volveremos a calcular el riesgo con las alineaciones probables.</p>':'<p>Ningún titular cumple ahora los criterios de importancia y disponibilidad.</p>')}
    <details class="cw-method"><summary>${icon('info')}Cómo se calcula${icon('next')}</summary>
      <p>Tomamos hasta cinco titulares del once equilibrado con mayor impacto en ${horizon} J. Deben entrar en al menos el 60 % de los onces y, si salen, dejar un once incompleto o costarte al menos un punto por jornada de media.</p>
      <p>Si pierdes a un defensa, un medio o un delantero, probamos relevos de las tres posiciones. Recalculamos la formación y el capitán en cada jornada con tu plantilla y el fichaje. Los porteros solo se sustituyen por porteros.</p>
      <p>Exigimos al menos un 70 % de titularidad, dos notas o más y ninguna baja o duda. Si falta la alineación de un club, estimamos la titularidad con hasta cuatro partidos recientes, excluyendo bajas confirmadas. En cuanto haya un pronóstico del club, usamos sus porcentajes publicados. Admitimos hasta un punto menos en todo el periodo, tanto para el jugador como para el equipo.</p>
      <p>Usamos la cláusula más barata que conserve la cobertura sin riesgos de rotación detectados. Riesgo alto si cuesta al menos un 30 % y 2 M más. Medio desde un 10 % y 1 M más. Por debajo, bajo. Los libres van aparte.</p>
      <p>La referencia mide cuánto te costaría cubrir la baja. No predice las intenciones de los rivales ni cuánto cuesta subir la cláusula en Mister.</p>
    </details></div>`;
}

export function mountWatch(host,r,ui,read=now=>clauseWatch(r,ui,now)){
  const doc=host.ownerDocument;
  if(!doc.getElementById('clause-watch')){
    const link=doc.createElement('link');
    link.id='clause-watch';link.rel='stylesheet';
    link.href=new URL('./clause-watch.css?v=325',import.meta.url).href;
    doc.head.append(link);
  }
  let previous;
  return function refresh(now){
    const status=watchStatus(r,now);
    if(status===previous||ui.signal.aborted)return;
    const justClosed=previous==='open'&&status==='closed';
    previous=status;
    try{
      // At cutoff only the trading window changes. Keep open details and focus.
      const notice=justClosed&&host.querySelector('.cw-window');
      if(notice){notice.textContent=closedNotice;return;}
      host.innerHTML=renderWatch(read(now),r.round,{...ui,capturedAt:r.capturedAt});
    }catch{
      host.innerHTML='<p>No se pudo comparar. Pulsa Actualizar para reintentar.</p>';
    }
  };
}
