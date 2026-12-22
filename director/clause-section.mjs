import {clauseWatch,watchStatus} from './clause-watch.mjs?v=346';
import {mountWatch,formationText,signed} from './clause-view.mjs?v=346';
import {compareClauses} from './clause-value.mjs?v=346';
import {euros} from './core.mjs?v=335';
import {num,euro} from './advice.mjs?v=335';
import {icon} from './views.mjs?v=293';

const money=n=>n<1e6?euro(n):num(n/1e6,2)+' M';
const pct=n=>n<.001?'<0,1 %':num(100*n,1)+' %';
const normalized=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const orders={discount:'Mayor descuento',saving:'Mayor ahorro en €',clause:'Menor cláusula',level:'Mayor rendimiento'};
const positions={all:'Todas las posiciones',PT:'Porteros',DF:'Defensas',MC:'Medios',DL:'Delanteros'};
const scope={all:'Toda la liga',rivals:'Solo rivales',own:'Mi plantilla'};
const groups={regular:'Habituales',warning:'Con avisos',all:'Todos'};
const options=(key,values,selected,label)=>`<select data-co="${key}" aria-label="${label}">${Object.entries(values).map(
  ([k,v])=>`<option value="${k}" ${selected===k?'selected':''}>${v}</option>`).join('')}</select>`;
const owner=(p,escape)=>p.own?'Tu plantilla':escape(p.owner);
function coverText(p,watch,escape){
  const matches=watch?.replacements?.get(p.id);
  if(!matches?.length)return '';
  const scope=watch.partial?' · Once incompleto':watch.provisional?' · Provisional':'';
  const rows=matches.map(q=>`<small>Si pierdes a <b>${escape(q.name)} (${escape(q.position)})</b> · ${formationText(q.change,escape)} · ${signed(q.delta)} pts</small>`);
  return `<p><b>Relevos para tu equipo · ${watch.horizon} J${scope}</b>${rows.join('')}</p>`;
}
function playerCard(item,index,{escape,portrait},watch){
  const {p,reference,saving,discount,level,warning,peers}=item;
  const row=x=>`<tr><th scope="row">${escape(x.p.name)}<small>${escape(x.p.position)} · ${owner(x.p,escape)}</small>${x.warning?'<small class="co-flag">'+escape(x.warning)+'</small>':''}</th>
    <td>${num(x.level,2)}</td><td>${num(x.rate*100,0)} %</td><td>${euro(x.p.clause)}</td></tr>`;
  return `<details class="co-card" data-offer="${escape(p.id)}">
    <summary>
      <span class="co-person"><span class="dd-face">${portrait(p)}</span>
        <span><b>${index+1}. ${escape(p.name)}</b><small>${escape(p.position)} · ${escape(p.club)}</small></span>
        <strong>${escape(pct(discount))} menos</strong>${icon('next')}</span>
      <span class="co-label">${owner(p,escape)} · Nivel ${num(level,2)} · Titular ${item.starts}/${item.n}</span>
      ${warning?`<span class="co-warning">${escape(warning)}</span>`:''}
      <span class="co-numbers"><span>Cláusula<b>${money(p.clause)}</b></span>
        <span>Mediana<b>${money(reference)}</b></span>
        <span>${p.own?'Diferencia':'Ahorro'}<b>${money(saving)}</b></span></span>
    </summary>
    <div class="co-comparison">
      ${coverText(p,watch,escape)}
      <b>Cuesta menos que ${peers.filter(y=>y.p.clause>p.clause).length} de ${peers.length} jugadores similares</b>
      <p>La cláusula está ${euro(saving)} por debajo de la mediana de ${euro(reference)}.${p.own?' Ya está en tu plantilla.':''}</p>
      <table><thead><tr><th>Jugador</th><th>Nivel</th><th>Titular</th><th>Cláusula</th></tr></thead>
        <tbody>${row(item)}${peers.map(row).join('')}</tbody></table>
      <small>Media ajustada ${num(item.average,2)} · Últimas cinco ${num(item.recent,2)} · Mediana ${num(item.middle,2)}.</small>
      <small>${item.played} partidos con nota · Titular en ${item.last} de los últimos 4${Number.isFinite(p.probability)?' · Próxima jornada '+num(p.probability,0)+' %':''}.</small>
    </div></details>`;
}
function method(data,at){
  return `<details class="co-method"><summary>Cómo comparamos las cláusulas</summary>
    <p>Notas de Mister del ${at} Miami. De ${data.total} jugadores con cláusula en equipos activos, ${data.measured} tienen al menos cinco partidos con nota y ${data.comparable} cuentan con suficientes comparables. Los libres van a subasta.</p>
    <p>El nivel combina la media ajustada de la temporada (50 %), la media de las últimas cinco oportunidades de jugar (25 %) y la mediana (25 %). Sin bono de capitán. Cada nota se limita a cuatro puntos por encima de la mediana de sus partidos jugados para moderar actuaciones extraordinarias.</p>
    <p>Contamos como cero los partidos en el banquillo sin jugar. Excluimos bajas confirmadas y notas desconocidas. Los negativos se conservan.</p>
    <p>Comparamos defensas, medios y delanteros entre sí. Los porteros se comparan aparte. El filtro de posición solo cambia la lista que ves.</p>
    <p>Buscamos de 3 a 7 jugadores con hasta 0,60 puntos y 15 puntos porcentuales de titularidad de diferencia. Elegimos a los más próximos por ambas medidas, sin usar el precio. Mostramos las cláusulas inferiores a la mediana de ese grupo.</p>
    <p>Cuando un fichaje cubre a un titular de «Mis cláusulas», indicamos el esquema de la primera jornada en que entra y el cambio de puntos de tu equipo en todo el periodo, incluido el capitán. Cada salida se simula por separado.</p>
    <p>Para aparecer en Habituales exigimos al menos un 60 % de titularidades y dos de las últimas cuatro, sin alertas de disponibilidad conocidas. El filtro «Con avisos» incluye dudas, bajas, rotaciones y previsiones inferiores al 60 %. El ahorro es una comparación de precios, no garantiza el fichaje.</p>
  </details>`;
}
const windowText=(r,now,time)=>now>=r.round.cutoff?'Cláusulas cerradas · Solo planificación.':
  'Cierre '+time(r.round.cutoff)+' Miami · Verifica el blindaje en Mister.';

function mountList(host,r,data,ui,state,now,watch){
  const {escape,time}=ui;
  host.innerHTML=`<header><h3>${icon('balance')} Oportunidades</h3>
    <small>${data.total} cláusulas · ${time(r.capturedAt)} Miami</small></header>
    <p>Comparamos cláusulas por rendimiento y titularidad entre defensas, medios y delanteros. Los porteros van aparte.</p>
    <div class="co-filters">
      ${options('position',positions,state.position,'Posición')}
      ${options('scope',scope,state.scope,'Plantilla')}
      ${options('group',groups,state.group,'Continuidad')}
      ${options('order',orders,state.order,'Orden')}
    </div>
    <div class="co-search">
      <input type="search" aria-label="Buscar jugador, club o dueño" placeholder="Jugador, club o dueño" value="${escape(state.query)}" maxlength="80">
      <input type="text" inputmode="decimal" aria-label="Cláusula máxima en millones" placeholder="Hasta (M)" value="${escape(state.max)}" maxlength="11">
    </div>
    <small class="co-window">${windowText(r,now,time)}</small>
    <div class="co-count" role="status"></div><div class="co-list"></div>
    ${method(data,time(r.scoredAt))}`;
  const list=host.querySelector('.co-list');
  function display(){
    const {scope,position,group,order}=state,query=normalized(state.query.trim());
    const limit=state.max.trim()?euros(state.max):Infinity;
    if(limit===null||limit<0){
      list.replaceChildren();
      host.querySelector('.co-count').textContent='Indica el máximo en millones, por ejemplo 8,5.';
      return;
    }
    const rows=data.items.filter(({p,warning})=>p.clause<=limit&&
      (position==='all'||p.position===position)&&(scope==='all'||(scope==='own')===p.own)&&
      (group==='all'||(group==='warning')===!!warning)&&
      (!query||normalized([p.name,p.club,p.owner].join(' ')).includes(query)));
    if(order!=='discount')rows.sort((a,b)=>order==='clause'?a.p.clause-b.p.clause:b[order]-a[order]);
    host.querySelector('.co-count').textContent=rows.length===1?'1 oportunidad':rows.length+' oportunidades';
    list.innerHTML=rows.length?rows.slice(0,state.limit).map((x,i)=>playerCard(x,i,ui,watch)).join('')+
      (rows.length>state.limit?'<button type="button" class="co-more">Ver más</button>':''):
      '<p>'+(data.comparable?'No hay cláusulas por debajo de la mediana con estos filtros.':'Aún no hay suficientes datos para comparar.')+'</p>';
  }
  const update=()=>{state.limit=10;display();};
  for(const control of host.querySelectorAll('select')){
    control.addEventListener('change',()=>{state[control.dataset.co]=control.value;update();});
  }
  const [search,cap]=host.querySelectorAll('input');
  search.addEventListener('input',()=>{state.query=search.value;update();});
  cap.addEventListener('input',()=>{state.max=cap.value;update();});
  list.addEventListener('click',e=>{
    if(!e.target.closest('.co-more'))return;
    e.stopPropagation();
    const open=[...list.querySelectorAll('details[open]')].map(el=>el.dataset.offer);
    const first=state.limit;
    state.limit+=10;display();
    for(const el of list.querySelectorAll('details'))el.open=open.includes(el.dataset.offer);
    list.querySelectorAll('summary')[first]?.focus({preventScroll:true});
  });
  display();
}
export const clauseFilters=()=>({view:'risk',position:'all',scope:'all',group:'regular',order:'discount',query:'',max:'',limit:10});

export function mountClauses(host,r,ui,state){
  const doc=host.ownerDocument;
  if(!doc.getElementById('clause-section')){
    const link=doc.createElement('link');
    link.id='clause-section';link.rel='stylesheet';
    link.href=new URL('./clause-section.css?v=341',import.meta.url).href;
    doc.head.append(link);
  }
  const open=new Set([...host.querySelectorAll('.co-card[open]')].map(el=>el.dataset.offer));
  const editing=host.contains(doc.activeElement)&&doc.activeElement.matches('.co-search input')?doc.activeElement:null;
  host.innerHTML=`<div class="co-switch" role="group" aria-label="Cláusulas">
    <button type="button" data-clause="risk">Mis cláusulas</button>
    <button type="button" data-clause="offers">Oportunidades</button></div>
    <div class="cw-watch" hidden></div><div class="co-board" hidden></div>`;
  const watch=host.querySelector('.cw-watch'),board=host.querySelector('.co-board');
  // Both tabs share one squad simulation per market/forecast snapshot.
  let snapshot;
  const read=now=>{
    if(snapshot?.status!==watchStatus(r,now))snapshot=clauseWatch(r,ui,now);
    return snapshot;
  };
  const risk=mountWatch(watch,r,ui,read);
  let previous;
  function refresh(now){
    if(ui.signal.aborted)return;
    const offers=state.view==='offers';
    for(const button of host.querySelectorAll('[data-clause]'))
      button.setAttribute('aria-pressed',String(button.dataset.clause===state.view));
    watch.hidden=offers;board.hidden=!offers;
    if(!offers){risk(now);return;}
    const status=watchStatus(r,now);
    if(previous===status)return;
    const notice=board.querySelector('.co-window');
    if(previous==='open'&&status==='closed'&&notice){
      notice.textContent=windowText(r,now,ui.time);
    }else if(status==='stale'||status==='hidden'){
      board.innerHTML='<p>Falta una lectura reciente de Mister. Pulsa Actualizar para comparar las cláusulas.</p>';
    }else{
      const data=compareClauses(r,ui.market);
      if(data){
        // Keep market comparisons available even when the squad cannot be projected.
        let projection;
        try{if(r.shapes?.size)projection=read(now);}catch{projection=null;}
        mountList(board,r,data,ui,state,now,projection);
        for(const el of board.querySelectorAll('.co-card'))el.open=open.has(el.dataset.offer);
        if(editing){
          const input=board.querySelector('input[type="'+editing.type+'"]');
          input.focus({preventScroll:true});
          input.setSelectionRange(editing.selectionStart,editing.selectionEnd);
        }
      }else board.innerHTML='<p>No se pudo verificar la plantilla de este perfil.</p>';
    }
    previous=status;
  }
  for(const button of host.querySelectorAll('[data-clause]')){
    button.addEventListener('click',e=>{
      e.stopPropagation();
      state.view=button.dataset.clause;refresh(Date.now());
    });
  }
  return refresh;
}
