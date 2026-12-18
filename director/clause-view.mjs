import {clauseWatch,watchStatus} from './clause-watch.mjs?v=324';
import {num,euro} from './advice.mjs?v=300';
import {icon} from './views.mjs?v=293';

const labels={high:'Riesgo alto',medium:'Riesgo medio',low:'Riesgo bajo',uncovered:'Difícil de cubrir',unknown:'Sin referencia'};
const price=n=>n<10000?euro(n):num(n/1e6,2)+' M';
const signed=n=>Math.abs(n)<.05?'0,0':(n>0?'+':'')+num(n);
const alert=item=>item.risk==='high'||item.risk==='medium';

function playerView(item,horizon,{escape,portrait},closed){
  const {player:p,reference,alternative,auction,points,peers,loss,captain,appearances,risk,gap}=item;
  const badge=closed?'Cerrado':labels[risk];
  const impact=loss===null?'Sin él no se completa el once en todas las jornadas.':
    'Sin fichar, perderías unos '+num(loss)+' puntos en '+horizon+' J.';
  const reason=reference?gap>0?escape(reference.player.name)+' cuesta '+price(gap)+' más que tu cláusula.':
    'Su cláusula cubre el fichaje de '+escape(reference.player.name)+'.':
    risk==='unknown'?'Ningún rival tiene un jugador comparable con suficiente respaldo.':
    'Ningún relevo por cláusula mantiene el nivel y la seguridad del once.';
  const row=(q,score,cost,delta)=>`<tr><th scope="row">${escape(q.name)}<small>${q===p?'Tu equipo':escape(q.owner)}</small></th>
    <td>${num(score)}</td><td title="${euro(cost)}">${price(cost)}</td><td>${delta===null?'—':signed(delta)}</td></tr>`;
  const table=!peers.length?'':`<table><caption>${reference?'Relevos por cláusula':'Puntos similares, menor aporte al once'}</caption>
    <thead><tr><th scope="col">Jugador</th><th scope="col">Pts</th><th scope="col">Cláusula</th><th scope="col">Cambio</th></tr></thead>
    <tbody>${row(p,points,p.clause,null)}${peers.map(q=>row(q.player,q.points,q.cost,q.delta)).join('')}</tbody></table>
    <small>Pts es la proyección individual en ${horizon} J. Cambio indica los puntos que ganaría o perdería tu equipo, incluido el capitán.</small>`;
  const conflict=alternative?.alert;
  const why=conflict?'Solo fue titular en '+conflict.withStarts+' de '+conflict.withN+' partidos con '+escape(conflict.name)+' de inicio.':
    alternative?.rotation?'Tiene riesgo de rotación.':'No se puede mantener la misma cobertura del once.';
  const note=alternative?`<p>${escape(alternative.player.name)} (${price(alternative.cost)}) también puntúa a ese nivel. ${why}</p>`:'';
  const free=auction&&(!reference||auction.cost<reference.cost)?
    `<p>Libre comparable · ${escape(auction.player.name)} desde ${price(auction.cost)}. Precio de salida sujeto a subasta.</p>`:'';
  return `<details class="cw-player" data-level="${closed?'closed':risk}">
    <summary><span class="dd-face">${portrait(p)}</span>
      <span><b>${escape(p.name)}</b><small>${escape(p.position)} · ${price(p.clause)}</small></span>
      <span class="cw-badge">${badge}</span>${icon('next')}
      ${!closed&&alert(item)?'<span class="cw-gap">'+reason+'</span>':''}</summary>
    <div class="cw-info">
      <b>Cláusula actual · ${euro(p.clause)}</b>
      <p>Titular en ${appearances} de ${horizon} jornadas${captain?' · Capitán en '+captain:''}. ${impact}</p>
      ${closed||!alert(item)?'<p>'+reason+'</p>':''}
      ${!closed&&alert(item)?'<p class="cw-target">Cláusula orientativa · <b>'+euro(reference.cost)+'</b></p>':''}
      ${table}${note}${free}
    </div></details>`;
}

export function renderWatch(result,round,ui){
  const {items=[],horizon,status}=result,closed=status==='closed';
  const alerts=items.filter(alert);
  const note=status==='stale'?'Datos pendientes de actualizar':status==='incomplete'?'Falta un once completo':
    closed?'Cláusulas cerradas':!items.length?'Sin jugadores que cumplan el filtro':
    alerts.length?'Vigila a '+ui.escape(alerts[0].player.name)+(alerts.length>1?' y '+(alerts.length-1)+' más':''):
    items.every(i=>!i.reference)?'Sin referencias fiables':'Sin riesgo alto o medio por precio';
  const head=`<summary>${icon('shield')}<span><b>Mis cláusulas</b><small>${note}</small></span>${icon('next')}</summary>`;
  if(!horizon)return head+'<p>Pulsa Actualizar para volver a comprobar el mercado, los puntos de Mister y tu once.</p>';
  const intro=closed?'El plazo terminó. Comparación orientativa para la próxima apertura.':
    'Cierre · '+ui.time(round.cutoff)+' Miami. Comprueba los blindajes en Mister.';
  const render=i=>playerView(i,horizon,ui,closed);
  const other=items.filter(i=>i.risk==='low');
  const rest=other.length&&other.length!==items.length?`<details class="cw-other"><summary>Riesgo bajo (${other.length})${icon('next')}</summary>${other.map(render).join('')}</details>`:'';
  const list=closed||!rest?items.map(render).join(''):items.filter(i=>i.risk!=='low').map(render).join('')+rest;
  return head+`<div class="cw-body"><small>${intro}</small>
    ${list||'<p>Ningún titular cumple ahora los criterios de importancia y disponibilidad.</p>'}
    <details class="cw-method"><summary>${icon('info')}Cómo se calcula${icon('next')}</summary>
      <p>Tomamos hasta cinco titulares del once equilibrado con mayor impacto en ${horizon} J. Deben entrar en al menos el 60 % de los onces y, si salen, dejar un once incompleto o costarte al menos un punto por jornada de media.</p>
      <p>Comparamos la misma posición, con un 70 % o más de titularidad publicada, al menos dos notas y sin bajas ni dudas. Admitimos hasta un punto menos en todo el periodo, tanto para el jugador como para el equipo. Recalculamos formación y capitán sin usar tus simulaciones.</p>
      <p>Usamos la cláusula más barata que conserve la cobertura sin riesgos de rotación detectados. Riesgo alto si cuesta al menos un 30 % y 2 M más. Medio desde un 10 % y 1 M más. Por debajo, bajo. Los libres van aparte.</p>
      <p>La referencia mide cuánto te costaría cubrir la baja. No predice las intenciones de los rivales ni cuánto cuesta subir la cláusula en Mister.</p>
    </details></div>`;
}

export function mountWatch(host,r,ui){
  let previous;
  return function refresh(now){
    const status=watchStatus(r,now);
    if(status===previous||ui.signal.aborted)return;
    previous=status;
    try{
      host.innerHTML=renderWatch(clauseWatch(r,ui,now),r.round,ui);
    }catch{
      host.innerHTML='<summary>Mis cláusulas</summary><p>No se pudo comparar. Pulsa Actualizar para reintentar.</p>';
    }
  };
}
