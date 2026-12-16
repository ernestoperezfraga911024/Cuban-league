import {outlook} from './market-view.mjs?v=300';
import {plan} from './planner.mjs?v=300';
import {icon} from './views.mjs?v=288';
import {roles} from './continuity.mjs?v=286';
import {euros} from './core.mjs?v=288';
import {num,euro} from './advice.mjs?v=285';

const millions=n=>String(n/1e6).replace('.',',');
const points=n=>num(n,2);
const delta=n=>(n>0?'+':'')+points(n);
const money=n=>n.toLocaleString('es-ES',{maximumFractionDigits:3})+' M';
const price=n=>money(n/1e6);
const names=(list,escape)=>list.map(p=>escape(p.name)).join(' + ');

function evidence(p,r,{escape,portrait},projection){
  const a=r.alert;
  const unavailable=p.status==='injured'?'Lesionado':p.status==='suspended'?'Sancionado':p.status==='doubt'?'En duda':null;
  return `<div class="dt-signing"><span class="dd-face" data-position="${escape(p.position)}">${portrait(p)}</span>
    <div><b>${escape(p.name)}</b> · ${p.position} · ${escape(p.club)}
      <small>${p.free?'Libre · referencia':'Cláusula'} ${euro(p.cost)} · ${p.supported?points(p.base)+' pts ahora':'Sin proyección'}</small></div>
    <strong class="${r.stable?'dt-regular':'dt-watch'}">${r.title}</strong></div>
    <div class="dt-metrics"><div>Titular ahora<b>${p.probability==null?'—':p.probability+' %'}</b></div>
      <div>Titular en liga<b>${r.n?r.starts+'/'+r.n:'—'}</b></div><div>Últimos 4<b>${r.last?r.recent+'/'+r.last:'—'}</b></div>
      <div>Titular después<b>${r.estimate==null?'—':Math.round(100*r.estimate)+' %'}</b></div></div>
    ${outlook(p,projection,escape)}
    ${unavailable?'<p class="dt-caution">'+unavailable+' · Fuera de los planes de esta jornada.</p>':
      !p.supported||p.chance<.7||p.probability==null||p.scores.length<2?
        '<p class="dt-caution">Fuera de los planes por disponibilidad o falta de evidencia.</p>':''}
    ${a?`<p class="dt-caution">${escape(a.name)} figura ${a.absence}. Con él de inicio, ${escape(p.name)} fue titular ${a.withStarts}/${a.withN} veces. Sin él de inicio, ${a.withoutStarts}/${a.withoutN}. Es una coincidencia que conviene revisar.</p>`:
    !r.stable?'<p>El historial aún no confirma un puesto estable.</p>':''}`;
}
const optionName=(p,escape)=>p.adds.length?names(p.adds,escape):'seguir sin comprar';
const captain=(xi,escape)=>xi.captain?escape(xi.captain.name):'sin confirmar';
function comparison(p,other,escape){
  if(!other)return '';
  const gain=other.sum-p.sum,saving=p.net-other.net;
  return `<div class="dt-proof"><p class="dt-caution"><b>Puedes pagarlo, pero no te conviene a este plazo.</b></p>
    ${row('Con '+names(p.adds,escape),points(p.sum)+' pts')}
    ${row(other.adds.length?'Con '+names(other.adds,escape):'Sin comprar',points(other.sum)+' pts')}
    ${row('Ahorro neto',euro(saving))}
    <p>La segunda opción ${gain<.005?'prácticamente empata':'suma '+points(gain)+' pts más'} en el total.
    ${p.total-other.total>=.005?'En esta jornada cederías '+points(p.total-other.total)+' pts.':''}</p></div>`;
}
function efficiency(p,o,escape){
  const roi=p.roi;
  if(!roi)return p===o.cheapest?'<p>Es la referencia de menor coste para completar el once.</p>':'';
  return `<div class="dt-efficiency"><p>Comparado con ${optionName(o.cheapest,escape)} en ${period(o)}</p>
    ${row('Puntos del equipo',delta(roi.gain)+' pts')}
    ${row('Diferencia de gasto',(roi.extra>0?'+':'')+euro(roi.extra))}
    ${roi.rate==null?'':row('Puntos por 10 M extra',points(roi.rate))}
    ${roi.rate>0?row('Coste por punto extra',euro(Math.round(roi.extra/roi.gain))):''}</div>`;
}
function scenarios(p,o,escape){
  const returns=p.returns.map(r=>`<p class="dt-caution">Si vuelve ${escape(r.alert.name)} al once,
    la continuidad simulada de ${escape(r.player.name)} baja al ${Math.round(r.replacement.chance*100)} %.
    El equipo sumaría ${points(r.sum)} pts (${delta(r.sum-p.sum)}).${p.weeks.some(w=>w.lineup.some(q=>q.id===r.player.id))?'':' Ya quedaba fuera del once posterior.'}</p>`).join('');
  const variance=p.high==null?'':`<p>Con ${names(p.rotation,escape)} de inicio en cada partido posterior,
    el equipo proyecta <b>${points(p.high)} pts</b>. Sin ${p.rotation.length===1?'él':'ellos'} en esos partidos,
    ${p.low==null?'no hay once completo con datos suficientes':points(p.low)+' pts'}. Son escenarios hipotéticos.</p>`;
  const fragile=p.critical.length?'Sin recambio en la J'+o.day+' para '+names(p.critical,escape)+'.':
    'Hay cobertura para cualquier baja individual.';
  const weak=p.fragile.filter(q=>!p.critical.includes(q));
  const warning=weak.length&&weak.length<=3?' Recambio incierto para '+names(weak,escape)+'.':'';
  const cover=p.absences.map(a=>!a.xi?'':`<p>Si falta ${escape(a.player.name)}, entra ${names(a.subs,escape)}${a.weak?' con titularidad incierta':''}.
    Quedan ${points(a.xi.total)} pts (${delta(a.xi.total-p.total)}) con ${captain(a.xi,escape)} de capitán.</p>`).join('');
  return `<p class="${p.critical.length?'dt-caution':'dt-ok'}"><b>${11-p.fragile.length}/11 puestos con recambio fiable.</b> ${fragile}${warning}</p>${cover}${returns}${variance}`;
}
function lineup(xi,adds,escape){
  return ['PT','DF','MC','DL'].map(pos=>'<div><b>'+pos+'</b> '+xi.lineup.filter(q=>q.position===pos)
    .map(q=>(adds.some(a=>a.id===q.id)?'<strong>'+escape(q.name)+'</strong>':escape(q.name))+(q===xi.captain?' (C)':'')).join(' · ')+'</div>').join('');
}

const labelRisk=p=>p.risk==='Sin datos'?'Sin estimar':p.risk;
const risk=p=>`<span class="dt-risk" data-risk="${p.risk}"><i></i>${labelRisk(p)}</span>`;
const reasonText=(p,escape)=>`<small class="dt-risk-reason">${escape(p.riskReason)}</small>`;
const faceList=(p,{portrait,escape})=>`<span class="dt-faces" aria-hidden="true">${p.adds.map(q=>'<span class="dd-face" data-position="'+escape(q.position)+'">'+portrait(q)+'</span>').join('')}</span>`;
const change=n=>`<span class="dt-change" data-sign="${Math.abs(n)<.005?'same':n>0?'up':'down'}">${Math.abs(n)<.005?'Sin cambio':delta(n)+' pts'}</span>`;
const stat=(title,value,note='')=>`<div><small>${title}</small><b>${value}</b>${note?'<small>'+note+'</small>':''}</div>`;
const fold=(symbol,title,html)=>`<details class="dt-fold"><summary>${icon(symbol)}${title}</summary>${html}</details>`;
const period=o=>o.horizon+' jornadas';
const rounded=n=>num(n/1e6,2)+'\u00a0M';
const roleName=(p,o)=>p===o.wager?'Apuesta de riesgo':p.title;
const row=(label,value)=>`<div class="dt-line"><span>${label}</span><b>${value}</b></div>`;

function details(p,o,ui){
  const {escape}=ui;
  const {current,byId,budget,day,horizon}=o;
  const {sold,adds,xi,remaining,cost,total,later,sum}=p;
  const exit=current?.lineup.filter(q=>!xi.lineup.includes(q));
  const math=later?row('J'+day+' · Once y capitán',points(total)+' pts')+
    p.weeks.map((w,i)=>row('J'+(day+i+1)+' · Once y capitán',points(w.total)+' pts')).join('')+
    row('Total estimado en '+period(o),points(sum)+' pts'):'';
  const account=row('Disponible tras reservar',euro(budget))+
    (sold?row('Venta de '+escape(sold.name),'+'+euro(p.income)):'')+
    adds.map(q=>row(escape(q.name)+(q.free?' · libre, precio orientativo':' · cláusula'),'−'+euro(q.cost))).join('')+
    row('Te quedan',euro(remaining))+
    (sold?`<p>Las compras suman ${euro(cost)}. Tienes que cobrar al menos <b>${euro(cost-budget)}</b> antes de fichar.</p>`:'')+
    efficiency(p,o,escape);
  const shirts=`<p>J${day} · ${xi.formation} · Capitán <b>${captain(xi,escape)}</b>
    ${exit?.length?'<br>Dejan el once '+names(exit,escape)+'.':''}</p>${lineup(xi,adds,escape)}
    ${later?p.weeks.map((w,i)=>`<p>J${day+1+i} · ${w.formation} · Capitán <b>${captain(w,escape)}</b></p>${lineup(w,adds,escape)}`).join(''):''}`;
  const coverage=`${scenarios(p,o,escape)}
    ${p.avoided?`<p class="dt-ok">Vender a ${escape(p.avoided.name)} daría los mismos puntos y dejaría ${p.avoided.covered}/11 puestos con recambio fiable frente a ${11-p.fragile.length}/11.</p>`:''}`;
  return `<div class="dt-breakdown">
    ${!later&&horizon>1?'<p class="dt-caution">Sin datos suficientes para proyectar el once completo en todas las jornadas. Solo se valora esta jornada.</p>':''}
    ${comparison(p,p.alternative,escape)}
    ${fold('balance','Dinero y coste por punto',account)}
    ${fold('shield','¿Qué pasa si falta alguien?',coverage)}
    ${fold('shirt','Titularidad de los fichajes',adds.map(q=>evidence(q,byId.get(q.id),ui,o.estimates.get(q.id))).join(''))}
    ${fold('chart','Puntos, alineaciones y capitanes',math+'<div class="dt-eleven">'+shirts+'</div>')}
  </div>`;
}

function scoreStrip(p,o){
  const {day,horizon,initial}=o;
  return `<div class="dt-scores">
    ${stat('J'+day+' · equipo',points(p.total)+' pts',initial?change(p.total-initial.total):'Once completo')}
    ${horizon>1?stat(period(o),p.sum==null?'—':points(p.sum)+' pts',initial?.sum!=null&&p.sum!=null?change(p.sum-initial.sum):'') :''}
    ${stat('Te quedan',rounded(p.remaining??o.budget),'Tras reservar')}
  </div>`;
}

function safety(p,o,escape){
  const covered=11-p.fragile.length;
  const holes=p.critical.length;
  const bars=Array.from({length:11},(_,i)=>'<i class="'+(i<covered?'good':i<11-holes?'weak':'gap')+'"></i>').join('');
  const weak=p.fragile.filter(q=>!p.critical.includes(q));
  const affected=group=>group.length>2?group.length+' puestos':names(group,escape);
  const warn=covered===11?'Puedes cubrir cualquier baja individual.':[
    weak.length?'<span class="dt-uncertain">Recambio incierto · '+affected(weak)+'</span>':'',
    holes?'<span class="dt-none">Sin recambio · '+affected(p.critical)+'</span>':''
  ].filter(Boolean).join('');
  return `<div class="dt-cover"><div>${icon('shield')} Recambio fiable en la J${o.day} <b>${covered}/11</b></div>
    <div class="dt-bar" aria-hidden="true">${bars}</div><small>${warn}</small></div>`;
}

function hero(o,ui){
  const {escape}=ui;
  const {prudent:p,top,leader,stay,best,hold,budget}=o;
  if(!p){
    const note=best?(o.horizon>1?'No se puede proyectar un once completo para todo el periodo. ':'')+'El máximo de esta jornada sin vender lo da '+names(best.adds,escape)+'.':
      hold&&budget>=0?'No hay una mejora acreditada sin vender con estos filtros.':
      'No hay un plan viable sin venta adicional con este presupuesto y estos filtros.';
    return `<p class="dd-note">${note}</p>`;
  }
  const keep=p===stay;
  let why='';
  if(keep)why=top===stay?'Ningún plan comparable mejora tu puntuación acumulada.':
    'La mejor compra solo añade '+points(top.sum-p.sum)+' pts en '+period(o)+'.';
  else if(p.sold&&leader)why='La venta aporta '+points(p.sum-leader.sum)+' pts más en '+period(o)+' frente al mejor plan sin vender.';
  else if(p!==top){
    const reason=top.sold?'evitar otra venta':p.critical.length<top.critical.length||p.fragile.length<top.fragile.length?
      'cubrir más bajas':p.rotation.length<top.rotation.length?'reducir rotaciones':'gastar menos';
    why='Cedes '+points(top.sum-p.sum)+' pts frente al máximo para '+reason+'.';
  }else why='Es el plan con más puntos previstos en '+period(o)+'.';
  const warning=keep?'Puedes seguir sin comprar.':
    (p.sold?'Venta simulada de <b>'+escape(p.sold.name)+'</b> por '+rounded(p.income):'Sin venta adicional')+
    ' · Compras por '+rounded(p.cost);
  return `<section class="dt-pick dt-card" aria-label="Recomendación">
    <div class="dt-accent">${icon('star')} ${p===o.wager?'Apuesta de riesgo':'Recomendación'} <span>Riesgo ${risk(p)}</span>
      ${reasonText(p,escape)}</div>
    <div class="dt-move">${faceList(p,ui)}<div><h4>${keep?'Mantendría la plantilla':names(p.adds,escape)}</h4>
    <small>${warning}</small></div></div>
    ${scoreStrip(p,o)}
    ${o.initial?`<small class="dt-vs">Once inicial · J${o.day} ${points(o.initial.total)} pts${o.initial.sum==null?'':' · '+period(o)+' '+points(o.initial.sum)+' pts'}</small>`:''}
    <p class="dt-why">${why}</p>
    ${safety(p,o,escape)}
    ${keep?'':`<details class="dt-more"><summary>Ver detalles del plan</summary>${details(p,o,ui)}</details>`}
  </section>`;
}

function option(p,i,o,ui){
  const {escape}=ui;
  const title=roleName(p,o);
  const signings=p.adds.map(q=>'<b>'+escape(q.name)+'</b>').join('<span class="dt-plus"> + </span>');
  const hint=p.sold?'Vende a '+escape(p.sold.name):'';
  return `<details class="dt-card dt-option" data-plan="${i}"><summary class="dt-grid">
    <span class="dt-choice">${faceList(p,ui)}<span class="dt-names">${signings}<small>${title}${hint?' · '+hint:''}</small></span></span>
    <span class="dt-risk-cell">${risk(p)}<span class="dt-mobile"> · ${rounded(p.net)} netos</span>
      ${reasonText(p,escape)}</span>
    <span class="dt-wide">${rounded(p.net)}</span>
    <span>${points(p.total)}</span>
    ${o.horizon>1?'<strong>'+ (p.sum==null?'—':points(p.sum))+'</strong>':''}
    </summary>
    ${scoreStrip(p,o)}
    ${o.initial?'<small>Los cambios se comparan con el once inicial.</small>':''}
    ${details(p,o,ui)}
    </details>`;
}
const levels=['Bajo','Medio','Alto','Sin datos'];
function order(plans,by){
  const total=(a,b)=>(b.sum??-Infinity)-(a.sum??-Infinity)||b.total-a.total;
  const primary={total,now:(a,b)=>b.total-a.total,cost:(a,b)=>a.net-b.net,
    risk:(a,b)=>levels.indexOf(a.risk)-levels.indexOf(b.risk)}[by];
  return plans.map((_,i)=>i).sort((a,b)=>primary(plans[a],plans[b])||total(plans[a],plans[b]));
}
function comparisonList(o,ui){
  if(!o.plans.some(p=>p!==o.prudent))return '';
  const multi=o.horizon>1;
  return `<section class="dt-alternatives${multi?'':' dt-last'}">
    <div class="dt-heading"><h4>${o.prudent?'Otros planes':'Planes'}</h4>
      <select data-dt="order" aria-label="Ordenar planes por">
        ${multi?'<option value="total">Más puntos en '+period(o)+'</option>':''}
        <option value="now">Más puntos en J${o.day}</option>
        <option value="cost">Menor gasto neto</option><option value="risk">Menor riesgo</option>
      </select>
    </div>
    <div class="dt-grid dt-key"><span>Fichajes</span><span class="dt-wide dt-risk-key">Riesgo</span><span class="dt-wide">Gasto neto</span><span>J${o.day}</span>${multi?'<span>'+o.horizon+' jorn.</span>':''}</div>
    <div data-dt="list">${order(o.plans,multi?'total':'now').filter(i=>o.plans[i]!==o.prudent).map(i=>option(o.plans[i],i,o,ui)).join('')}</div>
    <small class="dt-foot">Puntos del equipo con capitán. El gasto neto descuenta la venta adicional. Abre un plan para ver el desglose.</small>
    </section>`;
}
export function results(o,ui){
  if(o.error)return '<p class="dd-alert">'+ui.escape(o.error)+'</p>';
  const {escape}=ui;
  const {hold,budget,plans,lost,day,horizon}=o;
  const rejected=plans.find(p=>p.alternative&&p!==o.prudent);
  return `<div class="dt-results">
    ${o.locked?'<p class="dt-caution">Plazo de cláusulas cerrado. Solo caben libres si la subasta se resuelve a tiempo.</p>':''}
    ${budget<0?'<p class="dt-caution">Faltan '+euro(-budget)+' para cubrir saldo y reserva antes de comprar.</p>':''}
    ${!o.eligible?'<p>Sin candidatos con pronóstico suficiente en esta vía.</p>':''}
    ${hero(o,ui)}
    ${horizon>1&&(plans.length||o.prudent)?`<small class="dt-foot">${period(o)} = J${day} + ${horizon-1} ${horizon===2?'jornada estimada':'jornadas estimadas'} según el historial, el rival y la localía.</small>`:''}
    ${rejected?`<details class="dt-reject"><summary>${icon('info')}Por qué descartaría ${names(rejected.adds,escape)}</summary>${comparison(rejected,rejected.alternative,escape)}</details>`:''}
    ${comparisonList(o,ui)}
    <small class="dt-foot">${o.count.toLocaleString('es-ES')} planes sin venta adicional. ${lost?'Sin '+escape(lost.name)+', '+(hold?points(hold.total)+' pts en la J'+day:'el once queda incompleto')+'.':''}</small>
  </div>`;
}

export function mount(host,result,ui){
  const {escape,time,signal}=ui;
  if(!document.getElementById('dt-css')){
    const css=document.createElement('link');
    css.id='dt-css';css.rel='stylesheet';css.href=new URL('./transfers.css?v=292',import.meta.url).href;
    document.head.append(css);
  }
  host.addEventListener('error',event=>{
    const img=event.target;
    if(img.matches?.('.dd-face[data-position] > img'))img.replaceWith(img.parentElement.dataset.position);
  },{capture:true,signal});
  const targets=result.deals.slice().sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const byId=roles(result.players);
  host.innerHTML=`<div class="dt-title"><h3>Plan de fichajes</h3><b>J${result.round.day} · Equilibrado</b></div>
    <small>Mercado del ${time(result.capturedAt)} · Cierre de cláusulas ${time(result.round.cutoff)} · Miami</small>
    <details class="dt-setup" open>
    <summary>${icon('sim')}<span data-dt="caption">Configura la simulación</span><b>Editar</b></summary>
    <div class="dt-config"><div>
    <label>¿Quién sale?<select data-dt="loss"><option value="">Conservar la plantilla</option>
      ${result.own.map(p=>'<option value="'+escape(p.id)+'">'+escape(p.name)+' · '+p.position+'</option>').join('')}</select></label>
    <div class="dt-fields">
      <label>Saldo previo (M)<span class="dd-signed"><button type="button" data-dt="sign" aria-label="Cambiar signo del saldo de prueba">±</button><input autocomplete="off" inputmode="decimal" data-dt="cash" value="0"></span></label>
      <label>Reservar (M)<input autocomplete="off" inputmode="decimal" data-dt="reserve" value="0"></label>
    </div>
    <label hidden>Ingreso por salida (M)<input autocomplete="off" inputmode="decimal" data-dt="credit" value="0"></label>
    <small>${result.participantId>1?'El saldo es manual y se borra al cerrar el Director. ':'Importes en millones. '}Si ya cobraste la salida y está en el saldo, deja el ingreso en cero.</small>
    <div class="dt-budget"><span>Para fichar</span><b data-dt="available" aria-live="polite"></b></div>
    </div><div>
    <label>¿Dónde buscar?<select data-dt="source"><option value="clause">Cláusulas</option>
      <option value="mixed">Cláusulas y libres</option><option value="free">Solo libres</option></select></label>
    <label>¿Cuánto tiempo?<select data-dt="horizon">${[5,3].filter((h,i)=>!i||result.round.day<=35).map(h=>{
      const n=Math.min(h,39-result.round.day);
      return '<option value="'+h+'">'+(n===1?'Última jornada':n+' jornadas, incluida la actual')+'</option>';
    }).join('')}</select></label>
    <label class="dt-check"><input type="checkbox" data-dt="sell" checked> Permitir una venta adicional</label>
    <details class="dt-sellers"><summary>Intocables y ofertas de venta</summary>
    <small>Marca a quienes quieres conservar. Sustituye el valor de mercado por la oferta que cobrarías, en millones.</small>
    ${result.own.map((p,i)=>`<div class="dt-seller"><label class="dt-check"><input type="checkbox" data-keep="${i}"> ${escape(p.name)}</label>
      <input aria-label="Venta de ${escape(p.name)} en millones" autocomplete="off" data-offer="${i}" inputmode="decimal" value="${millions(p.value)}"></div>`).join('')}
    </details>
    <button type="button" class="dt-run">Comparar planes</button>
    </div></div></details>
    <div data-dt="out" role="region" aria-label="Resultados de fichajes" tabindex="-1"></div>
    <small class="dt-note">Simulación sin compras reales. Los libres usan precios de referencia. Confirma subastas, protecciones y ventas en Mister.</small>
    <div class="dt-tools">
    <details class="dt-inspect"><summary>Consultar a un jugador</summary>
      <label>Jugador del mercado<select data-dt="player"><option value="">Selecciona un nombre</option>
      ${targets.map((q,i)=>'<option value="'+i+'">'+escape(q.name)+' · '+escape(q.club)+'</option>').join('')}</select></label>
      <div data-dt="check"></div>
    </details>
    <details class="dt-help"><summary>Cómo se calcula</summary>
      <p>Probamos una o dos compras que entren en el once actual o en el posterior. Exigimos pronóstico de al menos el 70 %, dos notas y ninguna duda médica. Recalculamos formación y capitán sin modificar las notas de esta jornada.</p>
      <p>Habitual exige al menos 8 partidos conocidos, un 60 % de titularidades, dos de las últimas cuatro y ninguna señal de relevo. Las ausencias confirmadas cuentan como partidos sin titularidad. Los datos desconocidos quedan fuera.</p>
      <p>Continuidad estima la frecuencia de salir de inicio en las jornadas posteriores. Pondera el pronóstico actual al 75 % y la frecuencia histórica al 25 %. Se necesitan cinco registros y dos actuaciones. La titularidad de esta jornada se mantiene separada de esta estimación.</p>
      <p>Comparamos compañeros del mismo club y posición cuando un habitual figura de baja, en duda o con pocas opciones. El patrón de coincidencias por sí solo no confirma una sustitución ni la fecha de vuelta.</p>
      <p>Ahorro busca el menor coste a un punto o menos del objetivo. Si simulas una baja, el objetivo es recuperar el once inicial hasta donde alcance el presupuesto. Las alternativas idénticas se muestran una vez.</p>
      <p>El total suma la jornada actual y las posteriores. En las posteriores combinamos la media al jugar y la media sin salir de inicio según la continuidad. Cada media se ajusta con tres observaciones de su posición. En cada jornada se ajustan los puntos por localía y rival, y se recalculan once y capitán. La corrección es el 20 % del ajuste de calendario, ponderado por la continuidad. El partido se considera favorable si su posición promedia al menos 0,3 puntos más de lo habitual ante el rival y difícil si pierde al menos 0,3, tras ajustar por el tamaño de la muestra. Si el partido ya se jugó, no suma otra vez. Mantenemos los precios de la captura.</p>
      <p>Si el compañero vuelve a ser titular, se simula la frecuencia histórica juntos, suavizada con tres partidos de continuidad estimada. El escenario se muestra aparte. Una baja se prueba quitando a ese jugador y recomponiendo el once con los esquemas disponibles.</p>
      <p>A un punto o menos del máximo acumulado preferimos evitar una venta, cubrir más puestos, reducir rotaciones y gastar menos, en ese orden. La rentabilidad compara puntos extra y gasto neto frente a seguir sin comprar o el plan comparable más barato si falta un once.</p>
      <p>Un recambio fiable pasa el mismo filtro del 70 % que los fichajes. El riesgo alto señala falta total de recambios fiables, dependencia, continuidad inferior al 70 %, varias posibles rotaciones o rotación sin cobertura de todos los fichajes. El medio indica menos recambios o regularidad. El bajo exige once recambios posibles por separado y fichajes habituales. Una apuesta muestra el resultado si los jugadores de rotación se consolidan o faltan.</p>
    </details></div>
    `;
  const el=k=>host.querySelector('[data-dt="'+k+'"]');
  const out=el('out'),run=host.querySelector('.dt-run');
  const setup=host.querySelector('.dt-setup');
  function funds(){
    const amounts=['cash','credit','reserve'].map(k=>euros(el(k).value));
    const [cash,credit,reserve]=amounts;
    const valid=amounts.every(Number.isSafeInteger)&&credit>=0&&reserve>=0;
    const amount=cash+credit-reserve;
    el('available').textContent=valid?euro(amount):'Revisa los importes';
    el('available').classList.toggle('dt-caution',!valid||amount<0);
  }
  funds();
  const sellers=[...host.querySelectorAll('.dt-seller')];
  let expiry=Infinity,latest=null;
  function inspect(){
    const q=targets[el('player').value];
    const test=q&&latest?.inspect(q.id);
    const p=test?.p;
    let note='';
    if(p){
      note='<p>'+ (p.adds.length===1?'Compra individual':names(p.adds,escape))+' · '+points(p.total)+' pts ahora'+
        (p.later?' · '+points(p.sum)+' en '+latest.horizon+' jornadas':'')+'.</p>'+
        (p.used?comparison(p,test.alternative,escape):'<p class="dt-caution">Puedes pagarlo, pero no entra en el once proyectado. Ahorrarías '+euro(p.cost)+' al descartarlo.</p>');
      if(p.used&&test.returns.length)note+=scenarios({...p,...test},latest,escape);
    }else if(test)note='<p>'+(test.eligible?'Sin una combinación útil y completa sin venta adicional.':'Fuera de los filtros de esta comparación.')+'</p>';
    el('check').innerHTML=q?evidence(q,byId.get(q.id),ui,latest?.estimates?.get(q.id))+note:'';
  }
  el('player').addEventListener('change',inspect,{signal});
  const changed=()=>{
    latest=null;inspect();funds();
    el('caption').textContent='Configura la simulación';
    out.replaceChildren();
    host.querySelector('.dt-sellers').hidden=!el('sell').checked;
    sellers.forEach((row,i)=>{
      row.hidden=result.own[i].id===el('loss').value;
      row.lastElementChild.disabled=row.querySelector('input').checked;
    });
  };
  el('sign').addEventListener('click',()=>{
    const cash=el('cash');
    cash.value=cash.value.startsWith('-')?cash.value.slice(1):'-'+cash.value.replace(/^\+/,'');
    cash.focus();
    changed();
  },{signal});
  el('loss').addEventListener('change',()=>{
    const player=result.own.find(p=>p.id===el('loss').value);
    el('credit').value=millions(player?.clause??0);
    el('credit').parentElement.hidden=!player;
    changed();
  },{signal});
  setup.addEventListener('input',changed,{signal});
  setup.addEventListener('change',changed,{signal});
  out.addEventListener('change',event=>{
    const select=el('order');
    if(!latest||event.target!==select)return;
    const list=el('list');
    for(const i of order(latest.plans,select.value)){
      const item=list.querySelector('[data-plan="'+i+'"]');
      if(item)list.append(item);
    }
  },{signal});
  run.addEventListener('click',()=>{
    run.disabled=true;
    latest=null;inspect();
    out.textContent='Comparando alineaciones y capitanes…';
    setTimeout(()=>{
      if(signal.aborted)return;
      try{
        const keep=[],offers=new Map();
        sellers.forEach((row,i)=>{
          const id=result.own[i].id;
          if(row.querySelector('input').checked)keep.push(id);
          else offers.set(id,euros(row.lastElementChild.value));
        });
        const input={loss:el('loss').value,cash:euros(el('cash').value),reserve:euros(el('reserve').value),
          credit:euros(el('credit').value),source:el('source').value,horizon:Number(el('horizon').value),sell:el('sell').checked,keep,offers};
        const o=plan(result,input);
        expiry=Math.min(result.round.start,result.capturedAt+86400000,result.scoredAt+7*86400000,
          o.locked?Infinity:result.round.cutoff);
        out.innerHTML=results(o,ui);
        latest=o.error?null:o;inspect();
        if(latest){
          el('caption').textContent=(o.lost?'Sin '+o.lost.name:'Sin salida inicial')+' · '+price(o.budget)+' disponibles';
          setup.open=false;
        }
        out.focus({preventScroll:true});
        (latest?setup:out).scrollIntoView?.({block:'start',behavior:'instant'});
      }catch{out.textContent='No se pudo comparar. Actualiza el Director y vuelve a intentarlo.';}
      finally{run.disabled=false;}
    },20);
  },{signal});
  return ()=>{
    if(Date.now()>=expiry){
      expiry=Infinity;latest=null;inspect();
      setup.open=true;
      el('caption').textContent='Configura la simulación';
      out.textContent='Han cambiado los plazos o la vigencia de los datos. Vuelve a comparar.';
    }
  };
}
