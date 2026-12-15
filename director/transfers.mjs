import {plan} from './planner.mjs?v=286';
import {roles} from './continuity.mjs?v=286';
import {euros} from './core.mjs?v=285';
import {num,euro} from './advice.mjs?v=285';

const millions=n=>String(n/1e6).replace('.',',');
const points=n=>num(n,2);
const delta=n=>(n>0?'+':'')+points(n);
const money=n=>n.toLocaleString('es-ES',{maximumFractionDigits:3})+' M';
const price=n=>money(n/1e6);
const names=(list,escape)=>list.map(p=>escape(p.name)).join(' + ');

function evidence(p,r,{escape,portrait}){
  const a=r.alert;
  const unavailable=p.status==='injured'?'Lesionado':p.status==='suspended'?'Sancionado':p.status==='doubt'?'En duda':null;
  return `<div class="dt-signing"><span class="dd-face">${portrait(p)}</span>
    <div><b>${escape(p.name)}</b> · ${p.position} · ${escape(p.club)}
      <small>${p.free?'Libre · referencia':'Cláusula'} ${euro(p.cost)} · ${p.supported?points(p.base)+' pts':'Sin proyección'}</small></div>
    <strong class="${r.stable?'dt-regular':'dt-watch'}">${r.title}</strong></div>
    <div class="dt-metrics"><div>Esta jornada<b>${p.probability==null?'—':p.probability+' %'}</b></div>
      <div>De inicio<b>${r.n?r.starts+'/'+r.n:'—'}</b></div><div>Recientes<b>${r.last?r.recent+'/'+r.last:'—'}</b></div>
      <div>Continuidad<b>${r.estimate==null?'—':Math.round(100*r.estimate)+' %'}</b></div></div>
    ${unavailable?'<p class="dt-caution">'+unavailable+' · Fuera de los planes de esta jornada.</p>':
      !p.supported||p.chance<.7||p.probability==null||p.scores.length<2?
        '<p class="dt-caution">Fuera de los planes por disponibilidad o falta de evidencia.</p>':''}
    ${a?`<p class="dt-caution">${escape(a.name)} figura ${a.absence}. Con él de inicio, ${escape(p.name)} fue titular ${a.withStarts}/${a.withN} veces. Sin él de inicio, ${a.withoutStarts}/${a.withoutN}. Es una coincidencia que conviene revisar.</p>`:
    !r.stable?'<p>El historial aún no confirma un puesto estable.</p>':''}`;
}
function card(p,o,ui,first){
  const {escape}=ui;
  const {current,hold,best,byId,budget}=o;
  const {sold,adds,xi,remaining,cost,total}=p;
  const gain=current?delta(total-current.total)+' vs. inicial':'Completa el once';
  const effect=sold&&(best||hold)?total-(best||hold).total:null;
  const exit=current?.lineup.filter(q=>!xi.lineup.includes(q));
  const eleven=['PT','DF','MC','DL'].map(pos=>'<div><b>'+pos+'</b> '+xi.lineup.filter(q=>q.position===pos)
    .map(q=>(adds.includes(q)?'<strong>'+escape(q.name)+'</strong>':escape(q.name))+(q===xi.captain?' (C)':'')).join(' · ')+'</div>').join('');
  return `<details class="dt-card" ${first?'open':''}><summary>
    <span><small>${p.title} · ${price(cost)}</small><b>${names(adds,escape)}</b></span>
    <span><b>${points(total)} pts</b><small>${gain}</small></span></summary>
    <div class="dt-breakdown">
      ${sold?`<p class="dt-caution">Venta simulada de <b>${escape(sold.name)}</b> por ${euro(p.income)}. Necesitarías cobrar al menos ${euro(cost-budget)} antes de comprar.
      ${effect==null?'':('Aporta '+delta(effect)+' pts sobre la mejor opción sin vender.'+(effect<1?' La mejora no llega a un punto. Conservaría al jugador.':''))}</p>`:''}
      ${adds.map(q=>evidence(q,byId.get(q.id),ui)).join('')}
      <p>Coste de compra <b>${euro(cost)}</b> · Margen tras reservar <b>${euro(remaining)}</b></p>
      <p>${xi.formation} · Capitán <b>${xi.captain?escape(xi.captain.name):'sin confirmar'}</b>
        ${exit?.length?'<br>Dejan el once '+names(exit,escape)+'.':''}</p>
      <p class="${p.missing.length?'dt-caution':'dt-ok'}">${p.missing.length?
      'Sin '+names(p.missing,escape)+' no completas el once en los esquemas disponibles.':
      'Puedes formar un once si falla cualquiera de estos fichajes por separado.'}</p>
      <details class="dt-eleven"><summary>Ver el once resultante</summary>${eleven}</details>
    </div></details>`;
}

export function results(o,ui){
  if(o.error)return '<p class="dd-alert">'+ui.escape(o.error)+'</p>';
  const {escape}=ui;
  const {current,hold,budget,best,plans,stable,lost}=o;
  let verdict='';
  if(stable&&best!==stable)verdict='Con '+names(stable.adds,escape)+' cedes '+points(best.total-stable.total)+
    ' pts frente al máximo de esta jornada a cambio de fichar titulares habituales.';
  else if(stable)verdict='El mejor once sin ventas extra también incorpora titulares habituales.';
  else if(best)verdict='Ninguna opción sin venta adicional cumple el filtro de habituales. Revisa el riesgo de rotación.';
  else if(hold&&budget>=0)verdict='Mantener el once es la mejor opción sin ventas extra con estos filtros.';
  else verdict='No hay un plan viable sin vender con este presupuesto y estos filtros.';
  return `<div class="dt-results"><div class="dt-kicker">${o.count.toLocaleString('es-ES')} planes sin venta adicional · ${euro(budget)} tras reserva</div>
    <h4>${current?'Once inicial · '+points(current.total)+' pts':'Once inicial incompleto'}</h4>
    ${lost?'<p>Sin '+escape(lost.name)+' · '+(hold?points(hold.total)+' pts':'falta completar el once')+'</p>':''}
    <p class="dt-decision">${verdict}</p>
    ${hold&&best&&best.total-hold.total<1?'<p class="dt-caution">La mejora sobre el once disponible es inferior a un punto. Conviene valorar mantener la plantilla.</p>':''}
    ${o.locked?'<p class="dt-caution">Plazo de cláusulas cerrado. Solo caben libres si la subasta se resuelve a tiempo.</p>':''}
    ${budget<0?'<p class="dt-caution">Faltan '+euro(-budget)+' para cubrir saldo y reserva antes de comprar.</p>':''}
    ${!o.eligible?'<p>Sin candidatos con pronóstico suficiente en esta vía.</p>':''}
    ${plans.map((p,i)=>card(p,o,ui,i===0)).join('')}
    </div>`;
}

export function mount(host,result,ui){
  const {escape,time,signal}=ui;
  if(!document.getElementById('dt-css')){
    const css=document.createElement('link');
    css.id='dt-css';css.rel='stylesheet';css.href=new URL('./transfers.css?v=286',import.meta.url).href;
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
      <p>Probamos una o dos compras que entren en el once. Exigimos pronóstico de al menos el 70 %, dos notas y ninguna duda médica. Recalculamos formación y capitán sin modificar las notas de esta jornada.</p>
      <p>Habitual exige al menos 8 partidos conocidos, un 60 % de titularidades, dos de las últimas cuatro y ninguna señal de relevo. Las ausencias confirmadas cuentan como partidos sin titularidad. Los datos desconocidos quedan fuera.</p>
      <p>Continuidad estima la frecuencia de salir de inicio en los dos partidos posteriores. Pondera el pronóstico actual al 75 % y la frecuencia histórica al 25 %. Se necesitan cinco registros y dos actuaciones. La titularidad de esta jornada se mantiene separada de esta estimación.</p>
      <p>Comparamos compañeros del mismo club y posición cuando un habitual figura de baja, en duda o con pocas opciones. El patrón de coincidencias por sí solo no confirma una sustitución ni la fecha de vuelta.</p>
      <p>Ahorro busca el menor coste a un punto o menos del objetivo. Si simulas una baja, el objetivo es recuperar el once inicial hasta donde alcance el presupuesto. Las alternativas idénticas se muestran una vez.</p>
    </details></div>
    <div data-dt="out" role="status"><p class="dd-note">Elige una baja o introduce tu presupuesto para buscar oportunidades con tu plantilla actual.</p></div>
    </div>`;
  const el=k=>host.querySelector('[data-dt="'+k+'"]');
  const out=el('out'),run=host.querySelector('.dt-run');
  const sellers=[...host.querySelectorAll('.dt-seller')];
  let expiry=Infinity;
  el('player').addEventListener('change',()=>{
    const q=targets[el('player').value];
    el('check').innerHTML=q?evidence(q,byId.get(q.id),ui):'';
  },{signal});
  const changed=event=>{
    if(event?.target===el('player'))return;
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
          credit:euros(el('credit').value),source:el('source').value,sell:el('sell').checked,keep,offers};
        const o=plan(result,input);
        expiry=Math.min(result.round.start,result.capturedAt+86400000,result.scoredAt+7*86400000,
          o.locked?Infinity:result.round.cutoff);
        out.innerHTML=results(o,ui);
        if(host.clientWidth<740)out.scrollIntoView?.({block:'start',behavior:'instant'});
      }catch{out.textContent='No se pudo comparar. Actualiza el Director y vuelve a intentarlo.';}
      finally{run.disabled=false;}
    },20);
  },{signal});
  return ()=>{
    if(Date.now()>=expiry){
      expiry=Infinity;
      out.textContent='Han cambiado los plazos o la vigencia de los datos. Vuelve a comparar.';
    }
  };
}
