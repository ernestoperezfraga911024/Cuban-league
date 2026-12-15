import {plan} from './planner.mjs?v=289';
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
  return `<div class="dt-signing"><span class="dd-face">${portrait(p)}</span>
    <div><b>${escape(p.name)}</b> · ${p.position} · ${escape(p.club)}
      <small>${p.free?'Libre · referencia':'Cláusula'} ${euro(p.cost)} · ${p.supported?points(p.base)+' pts ahora':'Sin proyección'}</small></div>
    <strong class="${r.stable?'dt-regular':'dt-watch'}">${r.title}</strong></div>
    <div class="dt-metrics"><div>Esta jornada<b>${p.probability==null?'—':p.probability+' %'}</b></div>
      <div>De inicio<b>${r.n?r.starts+'/'+r.n:'—'}</b></div><div>Recientes<b>${r.last?r.recent+'/'+r.last:'—'}</b></div>
      <div>Continuidad<b>${r.estimate==null?'—':Math.round(100*r.estimate)+' %'}</b></div></div>
    ${projection?'<p>Media posterior proyectada · <b>'+points(projection.normal.base)+' pts</b> por jornada sin brazalete.</p>':''}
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
  const proof=[gain>=.005?points(gain)+' pts más':'prácticamente los mismos puntos',
    saving?euro(saving)+' de ahorro':'el mismo gasto'].join(' con ');
  return `<p class="dt-caution"><b>Puedes pagarlo, pero no te conviene a este plazo.</b>
    Con ${optionName(other,escape)} proyectas ${points(other.sum)} pts, ${proof}.
    ${gain<1?'La diferencia acumulada es menor de un punto.':''}
    ${p.total-other.total>=.005?'Esta jornada cederías '+points(p.total-other.total)+' pts.':''}</p>`;
}
function efficiency(p,o,escape){
  const roi=p.roi;
  if(!roi)return p===o.cheapest?'<p>Es la referencia de menor coste para completar el once.</p>':'';
  const cost=roi.extra>0?euro(roi.extra)+' adicionales':roi.extra<0?euro(-roi.extra)+' menos de gasto neto':'el mismo gasto neto';
  return `<p>Frente a ${optionName(o.cheapest,escape)} · <b>${delta(roi.gain)} pts</b> por ${cost}.
    ${roi.rate==null?'':points(roi.rate)+' pts por cada 10 M extra.'}
    ${roi.rate>0?'Cada punto adicional cuesta '+euro(Math.round(roi.extra/roi.gain))+'.':''}</p>`;
}
function scenarios(p,o,escape){
  const returns=p.returns.map(r=>`<p class="dt-caution">Si vuelve ${escape(r.alert.name)} al once,
    la continuidad simulada de ${escape(r.player.name)} baja al ${Math.round(r.replacement.chance*100)} %.
    El equipo sumaría ${points(r.sum)} pts (${delta(r.sum-p.sum)}).${p.later.lineup.some(q=>q.id===r.player.id)?'':' Ya quedaba fuera del once posterior.'}</p>`).join('');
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

function card(p,o,ui,first){
  const {escape}=ui;
  const {current,leader,byId,budget,day,horizon}=o;
  const {sold,adds,xi,remaining,cost,total,later,sum}=p;
  const effect=sold&&leader&&sum!=null?sum-leader.sum:null;
  const exit=current?.lineup.filter(q=>!xi.lineup.includes(q));
  const risk=p===o.wager&&p.title!=='Apuesta de riesgo'?'Apuesta de riesgo':
    p.risk==='Sin datos'?'Riesgo sin estimar':'Riesgo '+p.risk.toLowerCase();
  const laterLine=later?`<div class="dt-totals"><span>J${day}<b>${points(total)}</b></span>
      <span>${horizon-1} posteriores<b>${points(later.total)} c/u</b></span><span>Acumulado<b>${points(sum)}</b></span></div>`:
      horizon>1?'<p class="dt-caution">Sin datos suficientes para proyectar el once completo a este plazo. Solo se valora esta jornada.</p>':'';
  return `<details class="dt-card" ${first?'open':''}><summary>
    <span><small>${p.title} · ${price(cost)}</small><b>${names(adds,escape)}</b>
    ${sold?'<small>Vender a '+escape(sold.name)+'</small>':''}
    <small class="${p.risk==='Alto'?'dt-watch':p.risk==='Bajo'?'dt-regular':''}">${risk}</small></span>
    <span><b>${points(sum??total)} pts</b><small>${later?horizon+' jornadas':'Solo J'+day}</small>
    ${later?'<small>J'+day+' · '+points(total)+'</small>':''}</span></summary>
    <div class="dt-breakdown">
      ${laterLine}
      ${current?'<p>J'+day+' · '+delta(total-current.total)+' pts frente al once inicial.'+(o.initial.sum!=null&&later?' En '+horizon+' jornadas, '+delta(sum-o.initial.sum)+' pts.':'')+'</p>':''}
      ${comparison(p,p.alternative,escape)}
      ${sold?`<p class="dt-caution">Venta simulada de <b>${escape(sold.name)}</b> por ${euro(p.income)}. Necesitas cobrar al menos ${euro(cost-budget)} antes de comprar.
      ${effect==null?'':delta(effect)+' pts acumulados frente a la mejor opción sin vender.'}</p>`:''}
      ${p.avoided?`<p class="dt-ok">Vender a ${escape(p.avoided.name)} daría los mismos puntos, pero dejaría ${p.avoided.covered}/11 puestos con recambio fiable frente a ${11-p.fragile.length}/11.</p>`:''}
      <p>Compra <b>${euro(cost)}</b> · Margen tras reservar <b>${euro(remaining)}</b></p>
      ${efficiency(p,o,escape)}
      ${scenarios(p,o,escape)}
      ${adds.map(q=>evidence(q,byId.get(q.id),ui,o.estimates.get(q.id))).join('')}
      <details class="dt-eleven"><summary>Ver alineaciones y capitanes</summary>
        <p>J${day} · ${xi.formation} · Capitán <b>${captain(xi,escape)}</b>
        ${exit?.length?'<br>Dejan el once '+names(exit,escape)+'.':''}</p>${lineup(xi,adds,escape)}
        ${later?`<p>Jornada posterior típica · ${later.formation} · Capitán <b>${captain(later,escape)}</b></p>${lineup(later,adds,escape)}`:''}
      </details>
    </div></details>`;
}

function decision(o,escape){
  const {prudent,stay,top,budget,hold,best,horizon}=o;
  if(prudent&&prudent===stay)return 'Mantendría la plantilla disponible. Sin gastar proyectas '+points(stay.sum)+
    ' pts en '+horizon+' jornadas. '+(top===stay?'Ninguna opción comparable lo supera.':'La mejor compra solo añade '+points(top.sum-stay.sum)+' pts por '+euro(top.net)+' netos.');
  if(prudent){
    const diff=prudent.sum-(o.leader?.sum??0);
    const reason=prudent.sold&&o.leader?' Ganarías '+points(diff)+' pts frente a la mejor opción sin vender.':
      prudent!==top?' Cedes '+points(top.sum-prudent.sum)+' pts frente al máximo para '+
        (top.sold?'evitar otra venta.':prudent.critical.length<top.critical.length||prudent.fragile.length<top.fragile.length?'cubrir más bajas.':prudent.rotation.length<top.rotation.length?'reducir el riesgo de rotación.':'gastar menos.'):'';
    return (prudent.sold?'Si cobras la venta de '+escape(prudent.sold.name)+', ficharía ':'Ficharía ')+names(prudent.adds,escape)+
      '. Proyecto '+points(prudent.sum)+' pts del equipo en '+horizon+' jornadas.'+reason;
  }
  if(best)return 'El máximo de esta jornada sin vender lo da '+names(best.adds,escape)+'.';
  if(hold&&budget>=0)return 'No hay una mejora acreditada sin vender con estos filtros.';
  return 'No hay un plan viable sin venta adicional con este presupuesto y estos filtros.';
}
export function results(o,ui){
  if(o.error)return '<p class="dd-alert">'+ui.escape(o.error)+'</p>';
  const {escape}=ui;
  const {current,hold,budget,plans,lost,day,horizon}=o;
  const rejected=plans.find(p=>p.alternative&&p!==o.prudent);
  return `<div class="dt-results"><div class="dt-kicker">${o.count.toLocaleString('es-ES')} planes sin venta adicional · ${euro(budget)} tras reserva</div>
    <h4>${current?'Once inicial · J'+day+' · '+points(current.total)+' pts':'Once inicial incompleto'}</h4>
    ${lost?'<p>Sin '+escape(lost.name)+' · '+(hold?points(hold.total)+' pts':'falta completar el once')+'</p>':''}
    <p class="dt-decision">${decision(o,escape)}</p>
    ${horizon>1?'<small>El acumulado incluye la J'+day+' y '+(horizon-1)+' jornadas típicas según el historial. '+(horizon>3?'A este plazo es una extrapolación.':'')+'</small>':''}
    ${rejected?`<details class="dt-reject"><summary>Por qué descartaría ${names(rejected.adds,escape)}</summary><p>${points(rejected.sum)} pts en ${horizon} jornadas por ${euro(rejected.net)} netos.</p>${comparison(rejected,rejected.alternative,escape)}</details>`:''}
    ${o.locked?'<p class="dt-caution">Plazo de cláusulas cerrado. Solo caben libres si la subasta se resuelve a tiempo.</p>':''}
    ${budget<0?'<p class="dt-caution">Faltan '+euro(-budget)+' para cubrir saldo y reserva antes de comprar.</p>':''}
    ${!o.eligible?'<p>Sin candidatos con pronóstico suficiente en esta vía.</p>':''}
    ${plans.map((p,i)=>card(p,o,ui,i===0&&o.prudent!==o.stay)).join('')}
    </div>`;
}

export function mount(host,result,ui){
  const {escape,time,signal}=ui;
  if(!document.getElementById('dt-css')){
    const css=document.createElement('link');
    css.id='dt-css';css.rel='stylesheet';css.href=new URL('./transfers.css?v=289',import.meta.url).href;
    document.head.append(css);
  }
  const targets=result.deals.slice().sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const byId=roles(result.players);
  host.innerHTML=`<div class="dt-title"><h3>Plan de fichajes</h3><b>J${result.round.day} · Equilibrado</b></div>
    <small>Mercado del ${time(result.capturedAt)} · Cierre de cláusulas ${time(result.round.cutoff)} · Miami</small>
    <div class="dt-layout"><div class="dt-config">
    <label>Simular una salida<select data-dt="loss"><option value="">Conservar la plantilla</option>
      ${result.own.map(p=>'<option value="'+escape(p.id)+'">'+escape(p.name)+' · '+p.position+'</option>').join('')}</select></label>
    <div class="dt-fields">
      <label>Saldo previo (M)<span class="dd-signed"><button type="button" data-dt="sign" aria-label="Cambiar signo del saldo de prueba">±</button><input autocomplete="off" inputmode="decimal" data-dt="cash" value="0"></span></label>
      <label>Reserva (M)<input autocomplete="off" inputmode="decimal" data-dt="reserve" value="0"></label>
    </div>
    <label hidden>Ingreso por salida (M)<input autocomplete="off" inputmode="decimal" data-dt="credit" value="0"></label>
    <small>Saldo de prueba. La salida añade la cláusula simulada. Si ya la cobraste, deja el ingreso en cero.</small>
    <label>Buscar en<select data-dt="source"><option value="clause">Cláusulas</option>
      <option value="mixed">Cláusulas y libres</option><option value="free">Solo libres</option></select></label>
    <label>Comparar durante<select data-dt="horizon">${[3,5].filter((h,i)=>!i||result.round.day<=35).map(h=>{
      const n=Math.min(h,39-result.round.day);
      return '<option value="'+h+'">'+(n===1?'Última jornada':n+' jornadas, incluida la actual')+'</option>';
    }).join('')}</select></label>
    <label class="dt-check"><input type="checkbox" data-dt="sell" checked> Probar también una venta adicional</label>
    <details class="dt-sellers"><summary>Intocables y ofertas de venta</summary>
    <small>Marca a quienes quieres conservar. Sustituye el valor de mercado por la oferta que cobrarías, en millones.</small>
    ${result.own.map((p,i)=>`<div class="dt-seller"><label class="dt-check"><input type="checkbox" data-keep="${i}"> ${escape(p.name)}</label>
      <input aria-label="Venta de ${escape(p.name)} en millones" autocomplete="off" data-offer="${i}" inputmode="decimal" value="${millions(p.value)}"></div>`).join('')}
    </details>
    <button type="button" class="dt-run">Comparar planes</button>
    <small>Simulación local. Verifica protecciones, ventas y subastas en Mister antes de actuar. Los libres se valoran a precio de referencia.</small>
    <details class="dt-inspect"><summary>Consultar a un jugador</summary>
      <label>Jugador del mercado<select data-dt="player"><option value="">Selecciona un nombre</option>
      ${targets.map((q,i)=>'<option value="'+i+'">'+escape(q.name)+' · '+escape(q.club)+'</option>').join('')}</select></label>
      <div data-dt="check"></div>
    </details>
    <details class="dt-help"><summary>Cómo se calcula</summary>
      <p>Probamos una o dos compras que entren en el once actual o en el posterior. Exigimos pronóstico de al menos el 70 %, dos notas y ninguna duda médica. Recalculamos formación y capitán sin modificar las notas de esta jornada.</p>
      <p>Habitual exige al menos 8 partidos conocidos, un 60 % de titularidades, dos de las últimas cuatro y ninguna señal de relevo. Las ausencias confirmadas cuentan como partidos sin titularidad. Los datos desconocidos quedan fuera.</p>
      <p>Continuidad estima la frecuencia de salir de inicio en los dos partidos posteriores. Pondera el pronóstico actual al 75 % y la frecuencia histórica al 25 %. Se necesitan cinco registros y dos actuaciones. La titularidad de esta jornada se mantiene separada de esta estimación.</p>
      <p>Comparamos compañeros del mismo club y posición cuando un habitual figura de baja, en duda o con pocas opciones. El patrón de coincidencias por sí solo no confirma una sustitución ni la fecha de vuelta.</p>
      <p>Ahorro busca el menor coste a un punto o menos del objetivo. Si simulas una baja, el objetivo es recuperar el once inicial hasta donde alcance el presupuesto. Las alternativas idénticas se muestran una vez.</p>
      <p>El total suma la jornada actual y las posteriores. En las posteriores combinamos la media al jugar y la media sin salir de inicio según la continuidad. Cada media se ajusta con tres observaciones de su posición. Se recalculan once y capitán. No se predicen rivales, fechas de alta ni nuevos precios.</p>
      <p>Si el compañero vuelve a ser titular, se simula la frecuencia histórica juntos, suavizada con tres partidos de continuidad estimada. El escenario se muestra aparte. Una baja se prueba quitando a ese jugador y recomponiendo el once con los esquemas disponibles.</p>
      <p>A un punto o menos del máximo acumulado preferimos evitar una venta, cubrir más puestos, reducir rotaciones y gastar menos, en ese orden. La rentabilidad compara puntos extra y gasto neto frente a seguir sin comprar o el plan comparable más barato si falta un once.</p>
      <p>Un recambio fiable pasa el mismo filtro del 70 % que los fichajes. El riesgo alto señala falta total de recambios fiables, dependencia, continuidad inferior al 70 %, varias posibles rotaciones o rotación sin cobertura de todos los fichajes. El medio indica menos recambios o regularidad. El bajo exige once recambios posibles por separado y fichajes habituales. Una apuesta muestra el resultado si los jugadores de rotación se consolidan o faltan.</p>
    </details></div>
    <div data-dt="out" role="status"><p class="dd-note">Elige una baja o introduce tu presupuesto para buscar oportunidades con tu plantilla actual.</p></div>
    </div>`;
  const el=k=>host.querySelector('[data-dt="'+k+'"]');
  const out=el('out'),run=host.querySelector('.dt-run');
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
  const changed=event=>{
    if(event?.target===el('player'))return;
    latest=null;inspect();
    out.innerHTML='<p class="dd-note">Pulsa Comparar planes para actualizar los resultados.</p>';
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
  host.addEventListener('input',changed,{signal});
  host.addEventListener('change',changed,{signal});
  run.addEventListener('click',()=>{
    run.disabled=true;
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
        if(host.clientWidth<740)out.scrollIntoView?.({block:'start',behavior:'instant'});
      }catch{out.textContent='No se pudo comparar. Actualiza el Director y vuelve a intentarlo.';}
      finally{run.disabled=false;}
    },20);
  },{signal});
  return ()=>{
    if(Date.now()>=expiry){
      expiry=Infinity;latest=null;inspect();
      out.textContent='Han cambiado los plazos o la vigencia de los datos. Vuelve a comparar.';
    }
  };
}
