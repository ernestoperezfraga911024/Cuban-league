import {projectMarket} from './future.mjs?v=319';
import {mountFuture} from './future-controls.mjs?v=320';
import {movements,optionsFor,scenario} from './market-scenario.mjs?v=319';
import {mountRecord} from './market-record.mjs?v=317';
import {icon} from './views.mjs?v=293';
import {euros} from './core.mjs?v=313';
import {ready} from './strategy.mjs?v=319';
import {rankedMarket} from './purchases.mjs?v=319';
import {euro} from './advice.mjs?v=300';

const amount=n=>String(n/1e6).replace('.',',');
const million=n=>(n/1e6).toLocaleString('es-ES',{maximumFractionDigits:3})+' M';
const fmtDate=s=>s.slice(8,10)+'/'+s.slice(5,7);
const clean=s=>String(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const attr='inputmode="decimal" autocomplete="off" spellcheck="false"';
const kinds={in:'Ya lo fiché',out:'Ya salió',loss:'Simular baja',sale:'Venta prevista'};
const goals=[['chart','Mejorar equipo'],['swap','Recuperar bajas'],['shirt','Vender'],['sim','Probar fichajes']];

function sheet(doc,name,version=320){
  if(doc.getElementById(name))return;
  const link=doc.createElement('link');
  link.id=name;link.rel='stylesheet';link.href=new URL('./'+name+'.css?v='+version,import.meta.url).href;
  doc.head.append(link);
}

export function mount(host,r,ui){
  const {signal,escape,portrait,time,market,playerRow}=ui;
  const doc=host.ownerDocument;
  sheet(doc,'market-intelligence');sheet(doc,'market-results');sheet(doc,'future-controls');
  const players=optionsFor(r),recent=movements(r,market,players);
  const changes=new Map(),fixed=new Map(),blocked=new Set();
  const byName=(a,b)=>a.name.localeCompare(b.name,'es');
  const others=[...players.values()].filter(p=>!p.own).sort(byName);
  const list=a=>a.map(p=>`<option value="${escape(p.id)}">${escape(p.name)} · ${escape(p.club)}</option>`).join('');
  const tag=(key,label,opts)=>`<label>${label}<select data-mi="${key}">${opts}</select></label>`;
  const pick=(key,opts,label)=>`<select aria-label="${label}" data-mi="${key}"><option value="">${label}</option>${opts}</select>`;
  const own=list(r.own);
  const periods=[5,1,3,10].filter((v,i,a)=>!a.slice(0,i).some(q=>Math.min(v,39-r.round.day)===Math.min(q,39-r.round.day)));
  let manual=false,reading=r.participantId===1?ui.reading:null,goal=0,limit=10;
  let replacementSlots=0,hasPlan=false,previous=null;
  let worker=null,version=0,rerun=false,delay,boundary,active=false;
  host.innerHTML=`
    <div class="mi-head"><div><h3>Mercado inteligente</h3><small>J${r.round.day} · Actualizado ${time(r.capturedAt)}</small></div>
      <button type="button" data-mi="reset">${icon('sync')} Reiniciar</button></div>
    ${r.participantId===1?'<details class="cw-watch" data-mi="clauses"><summary>Mis cláusulas</summary><p>Comparando jugadores…</p></details>':''}
    <div class="mi-steps" role="group" aria-label="Objetivo">${goals.map(([i,t],n)=>
      `<button type="button" data-goal="${n}" aria-pressed="${n===0}">${icon(i)}${t}</button>`).join('')}</div>
    <div class="mi-card">
      <div data-mi="recent"></div>
      <div data-mi="depart" hidden>
        <p class="mi-note">Marca las bajas y las compras que quieras comparar. Comprueba las fechas, el historial puede estar incompleto.</p>
        <div data-mi="history"></div>
        <div class="mi-fields">
          ${pick('lost',list(others),'Ya no está en mi equipo')}
          ${pick('leaving',own,'Simular otra baja')}
          ${pick('arrival',own,'Ya fiché a…')}
        </div>
      </div>
      <div data-mi="sellbox" hidden><p class="mi-note">Elige a uno o varios jugadores y ajusta el importe que cobrarías por cada venta.</p>
        ${pick('sale',own,'Añadir venta')}</div>
      <div data-mi="transactions"></div>
      <label class="mi-check" data-mi="rewindLine" hidden><input type="checkbox" data-mi="rewind"> Probar otras compras en lugar de las que ya hice</label>
      <div class="mi-fields mi-money">
        <label><span data-mi="cashLabel">Saldo actual (M)</span><span class="dd-signed"><button type="button" aria-label="Cambiar signo del saldo" data-mi="sign">±</button>
          <input data-mi="cash" data-field="balance" ${attr} placeholder="0"></span></label>
        <label>Reserva (M)<input data-mi="reserve" data-field="reserve" value="0" ${attr}></label>
        <label>Por cobrar (M)<input data-mi="income" data-field="income" value="0" ${attr}></label>
      </div>
      <div class="mi-info"><small data-text="reading" data-mi="reading"></small>
        ${r.participantId===1?'<button type="button" data-act="auto" data-mi="auto" hidden>Usar saldo de Mister</button>':''}</div>
      <label class="mi-check" data-mi="priorLine" hidden><input type="checkbox" data-mi="prior"> Estoy indicando el saldo anterior a estas operaciones</label>
      <small data-mi="cashHelp"></small>
      <button type="button" data-mi="proceeds" hidden></button>
      <div class="mi-settings">
        ${tag('source','Buscar en','<option value="mixed">Todo el mercado</option><option value="clause">Cláusulas</option><option value="free">Libres</option>')}
        ${tag('horizon','Comparar',periods.map(h=>{const n=Math.min(39-r.round.day,h);return `<option value="${h}">${n===1?'Solo esta jornada':n+' jornadas'}</option>`;}).join(''))}
      </div>
      <details class="mi-fold"><summary>${icon('chart')} Regresos y valor del capitán</summary><div data-mi="future"></div></details>
      <details class="mi-fold" data-mi="sales"><summary>${icon('shield')} Intocables y ventas opcionales</summary>
        <label class="mi-check"><input type="checkbox" data-mi="sell"> Permitir que el Director sugiera una venta extra</label>
        <small>Marca a quienes quieres conservar. Si permites vender, indica la oferta que recibirías en millones.</small>
        ${r.own.map((p,i)=>`<div class="mi-protect"><label class="mi-check"><input type="checkbox" data-keep="${i}">${escape(p.name)}</label>
          <input data-offer="${i}" aria-label="Oferta por ${escape(p.name)} en millones" value="${amount(p.value)}" ${attr} disabled></div>`).join('')}
      </details>
      <details class="mi-fold" data-mi="catalog"><summary>${icon('shirt')} Explorar y elegir fichajes</summary>
        <div class="mi-search"><input data-mi="query" type="search" aria-label="Buscar jugador o club" autocomplete="off" placeholder="Nombre o club">
        <select data-mi="pos" aria-label="Posición"><option value="">Todas</option><option>PT</option><option>DF</option><option>MC</option><option>DL</option></select></div>
        <label class="mi-check"><input type="checkbox" data-mi="within" checked> Dentro del presupuesto</label>
        <small data-mi="matches"></small><div data-mi="players"></div>
        <button type="button" class="mi-btn" data-mi="more" hidden>Ver más jugadores</button>
      </details>
      <div data-mi="fixed"></div>
      <label class="mi-check" data-mi="exactLine" hidden><input type="checkbox" data-mi="exact"> Probar solo estas compras</label>
      <div data-mi="excluded"></div>
      <div class="mi-budget"><div><small>Para fichar</small><strong data-mi="available"></strong></div>
        <button type="button" class="mi-run" data-mi="run">Buscar planes ${icon('next')}</button></div>
      <small data-mi="net" data-text="net"></small>
      <small data-mi="cutoff"></small>
      <div class="mi-status" data-mi="status" role="status"></div>
    </div>
    <button type="button" data-mi="undoTrial" hidden>Volver a mi búsqueda</button>
    <div data-mi="notice" role="status" hidden></div>
    <div class="mi-output" data-mi="out"></div>
    <div data-mi="record"></div>
    <details class="mi-fold"><summary>${icon('info')} Cómo se comparan los planes</summary>
      <p>Reconstruimos el equipo original con las operaciones que marcas. Volvemos a elegir formación, once y capitán para cada jornada con los mismos pronósticos en todos los escenarios. Una plantilla incompleta no vale cero.</p>
      <p>Buscamos hasta tres compras con al menos dos notas, un 70 % de titularidad publicada y sin dudas médicas ni sanciones. El valor de mercado determina el multiplicador del capitán. La puja y la cláusula afectan solo al presupuesto.</p>
      <p>A un punto o menos del máximo acumulado priorizamos seguridad, evitar ventas y gastar menos. Una diferencia pequeña puede desaparecer con una rotación. Cuanto más lejos esté la jornada, mayor será la incertidumbre.</p>
      <p>Las jornadas siguientes combinan el pronóstico actual (75 %) y la titularidad observada (25 %), con ajuste por rival y localía. Con plazo de lesión y partido fechado, simulamos una vuelta gradual según el historial. Dos variaciones diarias seguidas en la misma dirección permiten probar un cambio de multiplicador en las dos próximas actualizaciones. Son supuestos ajustables. El análisis es local. No hace operaciones en Mister.</p>
    </details>`;
  const el=k=>host.querySelector('[data-mi="'+k+'"]');
  let refreshWatch;
  const watch=el('clauses');
  if(watch){
    sheet(doc,'clause-watch',324);
    import('./clause-view.mjs?v=324').then(({mountWatch})=>{
      if(signal.aborted)return;
      refreshWatch=mountWatch(watch,r,ui);
      refreshWatch(Date.now());
    }).catch(()=>{if(!signal.aborted)watch.querySelector('p').textContent='Pulsa Actualizar para reintentar.';});
  }
  const value=k=>el(k).value;
  const check=k=>el(k).checked;
  const save=mountRecord(el('record'),{...ui,r});
  let projected;
  function notify(text){
    el('notice').textContent=text;el('notice').hidden=!text;
  }
  const controls=mountFuture(el('future'),r,{escape,signal,onChange:()=>{projected=null;changed();}});
  function view(){
    return projected??=projectMarket(r,{...ui.packet,season:market.season,...controls.read()});
  }
  const action=(attr,label,aria=label)=>`<button type="button" ${attr} aria-label="${escape(aria)}">${label}</button>`;
  const pickName=p=>`<span class="mi-person"><span class="dd-face">${portrait(p)}</span><b>${escape(p.name)}</b></span>`;
  const cashReading=()=>{
    manual=false;
    el('cash').value=reading?amount(reading.value):'';
    el('prior').checked=false;
  };
  function inputs(){
    const keep=[],offers=new Map(),bids=new Map();
    host.querySelectorAll('[data-keep]').forEach(n=>{
      const p=r.own[+n.dataset.keep];
      if(n.checked)keep.push(p.id);
      else if(check('sell'))offers.set(p.id,euros(host.querySelector('[data-offer="'+n.dataset.keep+'"]').value));
    });
    for(const [id,n] of fixed)if(players.get(id)?.free)bids.set(id,n);
    const s=scenario(view(),{cash:euros(value('cash')||'0'),income:euros(value('income')||'0'),reserve:euros(value('reserve')||'0'),
      margin:manual?0:reading?.margin||0,prior:check('prior'),rewind:check('rewind'),moves:[...changes.values()],keep});
    if(s.error)return s;
    const {r:source,...settings}=s;
    return {r:source,options:{...settings,keep,offers,bids,pinned:[...fixed.keys()],excluded:[...s.excluded,...blocked],
      source:value('source'),sell:check('sell'),maxBuys:replacementSlots|| (fixed.size&&check('exact')?fixed.size:3),horizon:+value('horizon'),now:Date.now()}};
  }
  function movementsView(){
    const selected=[...changes.values()];
    const historic=selected.some(m=>['in','out'].includes(m.kind));
    el('priorLine').hidden=!historic;
    if(!historic)el('prior').checked=false;
    el('rewindLine').hidden=!selected.some(m=>m.kind==='in');
    if(el('rewindLine').hidden)el('rewind').checked=false;
    for(const id of fixed.keys())if(players.get(id)?.own&&(!check('rewind')||changes.get(id)?.kind!=='in'))fixed.delete(id);
    const last=recent.find(m=>m.kind==='out');
    const group=last?recent.filter(m=>m.date===last.date).sort((a,b)=>Number(a.kind==='in')-Number(b.kind==='in')):[];
    el('recent').innerHTML=group.length&&!selected.length&&goal===0?
      `<button type="button" class="mi-detect" data-batch="${last.date}"><span>${icon('swap')}<b>Reconstruir el ${fmtDate(last.date)}</b></span><span>${group.map(m=>(m.kind==='out'?'− ':'+ ')+escape(players.get(m.id).name)).join(' · ')} ${icon('next')}</span></button>`:'';
    const events=recent.filter(m=>!changes.has(m.id)).map(m=>action('class="mi-event" data-hist="'+escape(m.id)+'"',
      fmtDate(m.date)+' · '+(m.kind==='in'?'Llegó ':'Salió ')+escape(players.get(m.id).name)+' · '+million(m.amount)));
    el('history').innerHTML=events.slice(0,3).join('')+(events.length>3?
      '<details class="mi-fold"><summary>Ver '+(events.length-3)+' movimientos anteriores</summary>'+events.slice(3).join('')+'</details>':'');
    el('transactions').innerHTML=selected.map(m=>{
      const p=players.get(m.id);
      return `<div class="mi-change">${pickName(p)}<label>${kinds[m.kind]} (M)<input data-price="${escape(m.id)}" value="${m.amount==null?'':amount(m.amount)}" ${attr}></label>
        ${action('data-undo="'+escape(m.id)+'"','×','Deshacer movimiento de '+p.name)}</div>`;
    }).join('');
    el('fixed').innerHTML=[...fixed].map(([id,n])=>{
      const p=players.get(id);
      return `<div class="mi-change">${pickName(p)}${p.free?`<label>Puja (M)<input data-bid="${escape(id)}" value="${n==null?'':amount(n)}" ${attr}></label>`:
        `<div><small>${p.own?'Compra anterior':'Cláusula'}</small><b>${million(n)}</b></div>`}${action('data-unpin="'+escape(id)+'"','×','Quitar a '+p.name)}</div>`;
    }).join('');
    el('exactLine').hidden=!fixed.size;
    if(!fixed.size)el('exact').checked=false;
    el('excluded').innerHTML=blocked.size?'<small>Fuera de la búsqueda · Toca para recuperar</small>'+
      [...blocked].map(id=>action('class="mi-event" data-allow="'+escape(id)+'"',escape(players.get(id).name)+' ×')).join(''):'';
    host.querySelectorAll('[data-offer]').forEach(n=>n.disabled=!check('sell')||host.querySelector('[data-keep="'+n.dataset.offer+'"]').checked);
  }

  function browse(){
    if(!el('catalog').open)return;
    const {options}=inputs(),budget=options?.budget||0;
    const blockedByTime=Date.now()>=r.round.cutoff,term=clean(value('query'));
    const optionsList=rankedMarket(view(),Date.now()).deals.filter(p=>
      (!check('within')||p.cost<=budget)&&(!value('pos')||p.position===value('pos'))&&
      (!term||clean(p.name+' '+p.club).includes(term))&&
      (p.free?value('source')!=='clause':value('source')!=='free'&&!blockedByTime)&&
      !blocked.has(p.id)&&!options?.excluded.includes(p.id));
    el('matches').textContent=optionsList.length?optionsList.length+' opciones. La ficha individual compara con tu plantilla actual a '+Math.min(5,39-r.round.day)+' J. El plan usa el periodo que elijas.':
      'Sin coincidencias. Revisa el saldo y los filtros.';
    const funds={net:budget,margin:!manual&&reading?.margin};
    el('players').innerHTML=optionsList.slice(0,limit).map(p=>{
      const pin=fixed.has(p.id),why=!ready(p)?'Sin un 70 % publicado, con baja o con pocas notas.':null;
      return `<div class="mi-player">${playerRow(p,funds)}<div><small>${p.free?'Libre · referencia':'Cláusula · '+escape(p.owner)}${why?' · '+why:''}</small>
      ${why?'':action('data-'+(pin?'unpin':'pin')+'="'+escape(p.id)+'"',pin?'Quitar':'+ Fijar',(pin?'Quitar ':'Fijar ')+p.name)}</div></div>`;
    }).join('');
    el('more').hidden=optionsList.length<=limit;
  }
  function refreshMoney(){
    const {options:s,error}=inputs();
    const approximate=!manual&&reading?.margin;
    el('reading').textContent=manual?'Saldo manual · Solo en esta sesión':reading?
      (approximate?'Saldo aproximado de Mister. Descontamos '+euro(reading.margin)+' por redondeo.':'Saldo de Mister · '+time(reading.at)):
      r.participantId===1?'Sin saldo verificado. Escribe el saldo o simula desde cero.':'Saldo manual. Se borra al cerrar el Director.';
    if(el('auto'))el('auto').hidden=!manual||!reading;
    el('available').textContent=s?million(s.budget):'—';
    el('cashLabel').textContent=check('prior')?'Saldo previo (M)':'Saldo actual (M)';
    el('cashHelp').textContent=!s||el('priorLine').hidden?'':(check('prior')?'Aplicamos los movimientos marcados al saldo previo.':'El saldo actual ya incluye los cobros y compras realizados.')+
      (check('rewind')?' Recuperamos el coste de las compras marcadas solo en esta simulación.':'');
    const proceeds=s?s.received-(check('rewind')?0:s.spent):0;
    el('proceeds').hidden=proceeds<=0||check('prior')&&euros(value('cash'))===0;
    el('proceeds').textContent='Simular con saldo previo de 0 · '+million(proceeds)+' de estas operaciones';
    el('net').textContent=error||(s.budget<0?'Faltan '+euro(-s.budget)+' para cubrir el saldo y la reserva.':
      'Disponible '+euro(s.budget)+(s.future||euros(value('income'))?' tras cobrar. No incluyas esas ventas otra vez en «Por cobrar».':''));
    el('cutoff').textContent=(Date.now()>=r.round.cutoff?'Cláusulas cerradas. Solo libres.':'Cierre de cláusulas · '+time(r.round.cutoff)+' Miami.')+
      ' Confirma protecciones y subastas en Mister.';
    browse();
  }
  function goalView(n){
    goal=n;
    host.querySelectorAll('[data-goal]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.goal===n)));
    el('depart').hidden=n!==1;el('sellbox').hidden=n!==2;
    el('catalog').open=n===3;
    if(n===3&&!fixed.size)el('within').checked=false;
    movementsView();refreshMoney();
  }
  function cancel(){
    hasPlan=false;clearTimeout(delay);version++;
    worker?.terminate();worker=null;
    active=false;el('run').disabled=false;el('out').replaceChildren();el('status').textContent='';
  }
  function changed(immediate=false){
    replacementSlots=0;el('notice').hidden=true;
    cancel();limit=10;refreshMoney();
    if(rerun||immediate)delay=setTimeout(()=>run(false),immediate?30:500);
  }
  function refresh(){
    const now=Date.now();
    refreshWatch?.(now);
    const next=[r.round.start,r.round.cutoff,r.capturedAt+86400000,r.scoredAt+604800000,reading?.at+43200000]
      .filter(t=>Number.isFinite(t)&&t>now).sort((a,b)=>a-b)[0];
    if(boundary&&now>=boundary){
      const reroute=boundary===r.round.cutoff&&hasPlan&&now<r.round.start;
      const state=reroute?refresh.snapshot():null;
      cancel();rerun=false;
      el('status').textContent='Han cambiado los plazos o la vigencia de los datos. Vuelve a calcular.';
      if(state)refresh.restore(state);
    }
    if(reading&&now>=reading.at+43200000){reading=null;if(!manual)cashReading();}
    boundary=next;refreshMoney();
  }
  // State never leaves this open profile. Refresh only a completed comparison.
  // Reuse manual inputs, but always reread the actual roster and live cash.
  refresh.snapshot=(forTrial=false)=>{
    if((!hasPlan&&!forTrial)||signal.aborted)return null;
    const ownIds=r.own.map(p=>p.id);
    const protect=ownIds.map((id,i)=>({id,keep:host.querySelector('[data-keep="'+i+'"]').checked,
      offer:host.querySelector('[data-offer="'+i+'"]').value,prior:r.own[i].value}));
    return {id:r.participantId,day:r.round.day,goal,protect,manual,cash:value('cash'),
      income:value('income'),reserve:value('reserve'),horizon:value('horizon'),source:value('source'),
      sell:check('sell'),prior:check('prior'),rewind:check('rewind'),exact:check('exact'),replacementSlots,
      moves:[...changes.values()].map(m=>({...m})),blocked:[...blocked],future:controls.read(),
      fixed:[...fixed].map(([id,bid])=>({id,bid,source:players.get(id)?.ownerId,prior:players.get(id)?.cost}))};
  };
  refresh.restore=(state,undo=false)=>{
    if(!state||signal.aborted||state.id!==r.participantId||state.day!==r.round.day)return;
    if(state.moves.some(m=>!players.has(m.id))||state.protect.length!==r.own.length||state.protect.some(t=>!players.get(t.id)?.own)){
      notify('Cambió tu plantilla. Revisa el saldo y las operaciones antes de comparar de nuevo.');
      return;
    }
    cancel();changes.clear();blocked.clear();fixed.clear();
    const unavailable=[];
    for(const m of state.moves)changes.set(m.id,{...m});
    for(const id of state.blocked)if(players.has(id))blocked.add(id);
    for(const k of ['income','reserve','horizon','source'])el(k).value=state[k];
    for(const k of ['sell','prior','rewind','exact'])el(k).checked=state[k];
    if(state.manual){manual=true;el('cash').value=state.cash;}
    else cashReading();
    for(const [index,p] of r.own.entries()){
      const t=state.protect.find(x=>x.id===p.id);
      host.querySelector('[data-keep="'+index+'"]').checked=t.keep;
      host.querySelector('[data-offer="'+index+'"]').value=euros(t.offer)===t.prior?amount(p.value):t.offer;
    }
    controls.restore(state.future);projected=null;
    for(const item of state.fixed){
      const p=players.get(item.id);
      const replay=p?.own&&state.rewind&&changes.get(p.id)?.kind==='in';
      const closed=!p?.free&&Date.now()>=r.round.cutoff;
      if(!p||!ready(p)||closed||(!replay&&(!p.cost||p.ownerId!==item.source))){
        unavailable.push(p?.name||'Fichaje anterior');
        if(p)blocked.add(item.id);
        continue;
      }
      fixed.set(p.id,replay?changes.get(p.id).amount:p.free&&item.bid!==item.prior?item.bid:p.cost);
    }
    if(!undo){
      // Release only a pin whose quote rose beyond the available funds.
      // Never increase a manual bid or spend the reserve to rescue a plan.
      const {options}=inputs();
      if(options){
        const extra=options.sell?Math.max(0,...options.pool.filter(q=>!options.keep.includes(q.id))
          .map(q=>options.offers.get(q.id)??q.value)):0;
        let shortfall=[...fixed.values()].reduce((n,x)=>n+x,0)-options.budget-extra;
        const raised=state.fixed.filter(x=>fixed.get(x.id)>x.bid)
          .sort((a,b)=>(fixed.get(b.id)-b.bid)-(fixed.get(a.id)-a.bid));
        for(const item of raised){
          if(shortfall<=0)break;
          unavailable.push(players.get(item.id).name);
          shortfall-=fixed.get(item.id);fixed.delete(item.id);blocked.add(item.id);
        }
      }
    }
    if(unavailable.length)el('exact').checked=false;
    replacementSlots=state.replacementSlots||(state.exact&&unavailable.length?state.fixed.length:0);
    goalView(state.goal);el('catalog').open=false;
    if(!manual&&!reading&&state.cash){
      notify('Falta el nuevo saldo. Compruébalo antes de recalcular.');return;
    }
    notify(unavailable.length?'Cambio de mercado. Buscamos un plan B sin '+unavailable.join(', ')+'.':undo?'Se restauró tu búsqueda anterior.':
      'Mercado actualizado. Volvemos a evaluar el plan con los datos nuevos.');
    if(undo)el('notice').scrollIntoView?.({block:'start'});
    rerun=true;delay=setTimeout(()=>run(false),30);
  };
  function exclude(id){
    blocked.add(id);fixed.delete(id);el('exact').checked=false;
    movementsView();changed(true);
  }
  function endTrial(){previous=null;el('undoTrial').hidden=true;}
  function tryPlan(p){
    previous??=refresh.snapshot(true);
    el('undoTrial').hidden=!previous;
    edit(p,true);
  }
  function edit(p,trial=false){
    fixed.clear();p.adds.forEach(q=>fixed.set(q.id,q.cost));
    if(p.sold){
      changes.set(p.sold.id,{id:p.sold.id,kind:'sale',amount:p.income});
      el('sell').checked=false;
    }
    el('exact').checked=!!fixed.size;
    goalView(3);el('catalog').open=false;
    changed(trial);
    if(trial&&previous)el('undoTrial').scrollIntoView?.({block:'start'});
    else el('fixed').scrollIntoView?.({block:'center'});
  }
  async function run(move=true){
    if(active||signal.aborted)return;
    cancel();refresh();rerun=true;
    const ticket=version,{r:source,options,error}=inputs();
    if(error){el('status').textContent=error;return;}
    active=true;el('run').disabled=true;
    el('status').textContent='Comparando onces, capitanes y presupuesto…';
    const show=async o=>{
      if(signal.aborted||ticket!==version)return;
      if(o.error){el('status').textContent=o.error;return;}
      const {showResults}=await import('./market-results.mjs?v=320');
      if(signal.aborted||ticket!==version)return;
      if(boundary&&Date.now()>=boundary){refresh();return;}
      el('status').textContent='';
      const names=kinds=>[...changes.values()].filter(m=>kinds.includes(m.kind)).map(m=>players.get(m.id).name).join(' y ');
      o.lostNames=names(['out','loss']);o.gainedNames=names(['in']);o.rewind=check('rewind');
      o.samePool=options.current.length===options.pool.length&&options.current.every(p=>options.pool.includes(p));
      hasPlan=o.plans.length>0;
      showResults(el('out'),o,{...ui,r:source,now:options.now,exclude,edit,tryPlan,save:(plan,initial)=>{
        if(save(plan,initial))el('status').textContent='Descarga solicitada. Abre el archivo después en «Revisar un plan guardado».';
      }});
      if(move&&!host.hidden)el('out').scrollIntoView?.({block:'start',behavior:'instant'});
    };
    const local=async()=>{
      const {optimize}=await import('./optimizer.mjs?v=320');
      if(!signal.aborted&&ticket===version)await show(optimize(source,options));
    };
    const done=()=>{
      if(ticket!==version||signal.aborted)return;
      worker?.terminate();worker=null;active=false;el('run').disabled=false;
    };
    const fail=()=>{if(ticket===version&&!signal.aborted)el('status').textContent='No se pudo comparar. Pulsa Actualizar y vuelve a intentarlo.';};
    try{
      if(typeof Worker==='function'){
        const job=worker=new Worker(new URL('./market-worker.mjs?v=320',import.meta.url),{type:'module'});
        job.onmessage=e=>show(e.data).catch(fail).finally(done);
        job.onerror=e=>{e.preventDefault();job.terminate();local().catch(fail).finally(done);};
        job.postMessage({r:source,options});
        return;
      }
    }catch{worker?.terminate();worker=null;}
    await local().catch(fail).finally(done);
  }
  function add(m){
    if(changes.has(m.id))return;
    changes.set(m.id,{...m});fixed.delete(m.id);
  }
  host.addEventListener('click',ev=>{
    const b=ev.target.closest('button');
    if(!b||el('out').contains(b)||el('record').contains(b))return;
    const {mi,goal:target,batch,hist,allow,pin,unpin,undo}=b.dataset;
    if(mi==='run'){void run();return;}
    if(mi==='undoTrial'&&previous){const state=previous;endTrial();refresh.restore(state,true);return;}
    if(mi==='more'){limit+=10;browse();return;}
    if(target!==undefined){goalView(+target);return;}
    if(mi==='reset'){
      endTrial();replacementSlots=0;el('notice').hidden=true;
      cancel();rerun=false;controls.reset();projected=null;fixed.clear();blocked.clear();changes.clear();cashReading();
      for(const k of ['reserve','income'])el(k).value='0';
      for(const k of ['source','horizon','pos'])el(k).selectedIndex=0;
      host.querySelectorAll('input[type=checkbox]').forEach(x=>x.checked=x===el('within'));
      host.querySelectorAll('[data-offer]').forEach(x=>x.value=amount(r.own[+x.dataset.offer].value));
      el('query').value='';el('sales').open=false;goalView(0);return;
    }
    if(batch){
      recent.filter(m=>m.date===batch).sort((a,b)=>Number(a.kind==='in')-Number(b.kind==='in')).forEach(add);
      goal=1;
      host.querySelectorAll('[data-goal]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.goal===goal)));
      el('depart').hidden=true;
    }
    else if(hist)add(recent.find(m=>m.id===hist));
    else if(undo)changes.delete(undo);
    else if(allow)blocked.delete(allow);
    else if(unpin)fixed.delete(unpin);
    else if(pin){
      if(fixed.size>=3){el('status').textContent='Puedes fijar hasta tres compras. Quita una para probar otra.';return;}
      fixed.set(pin,players.get(pin).cost);
      el('query').value='';el('catalog').open=false;
    }else if(mi==='auto')cashReading();
    else if(mi==='proceeds'){manual=true;el('cash').value='0';el('prior').checked=true;}
    else if(mi==='sign'){
      manual=true;el('cash').value=value('cash').startsWith('-')?value('cash').slice(1):'-'+value('cash').replace(/^\+/,'');
      el('cash').focus();
    }else return;
    movementsView();changed();
  },{signal});
  host.addEventListener('input',ev=>{
    const t=ev.target;
    if(t.tagName!=='INPUT'||t.type==='checkbox'||t.type==='file')return;
    const {mi,price,bid}=t.dataset;
    if(mi==='query'){limit=10;browse();return;}
    if(mi==='cash')manual=true;
    if(price)changes.get(price).amount=euros(t.value);
    if(bid)fixed.set(bid,euros(t.value));
    changed();
  },{signal});
  host.addEventListener('change',ev=>{
    const t=ev.target,k=t.dataset.mi;
    if(el('out').contains(t)||el('record').contains(t)||t.tagName==='INPUT'&&t.type!=='checkbox')return;
    if(['pos','within'].includes(k)){limit=10;browse();return;}
    if(['lost','arrival','leaving','sale'].includes(k)){
      const p=players.get(t.value);t.value='';
      if(!p)return;
      const kind={lost:'out',arrival:'in',leaving:'loss',sale:'sale'}[k];
      const exact=recent.find(m=>m.id===p.id&&m.kind===kind);
      add(exact||{id:p.id,kind,amount:kind==='sale'?p.value:kind==='loss'?p.clause??p.value:0});
    }
    if(k==='prior'&&t.checked&&!manual){manual=true;el('cash').value='';}
    movementsView();changed();
  },{signal});
  el('catalog').addEventListener('toggle',browse,{signal});
  host.addEventListener('error',ev=>{
    const face=ev.target.closest?.('.mi-person .dd-face');
    if(face)face.textContent='·';
  },{signal,capture:true});
  signal.addEventListener('abort',()=>{clearTimeout(delay);version++;worker?.terminate();},{once:true});
  cashReading();goalView(0);refresh();
  return refresh;
}
