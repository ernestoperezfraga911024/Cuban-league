import {purchases,rankedMarket} from './purchases.mjs?v=300';
import {outlook} from './market-view.mjs?v=300';
import {dailyReview,readReviews} from './daily.mjs?v=311';
import {statusFor,changedXI} from './review-status.mjs?v=311';
export {readUpdates} from './daily.mjs?v=311';
import {activeBans} from './suspensions.mjs?v=293';
import {icon,disclosure,countLabel,compareLink,trialLabel,captainCard,duelView,pairFor,pitchAdvice} from './views.mjs?v=293';
import {breakdown,comparison,equation} from './insights.mjs?v=288';
import {pitch,playerReport} from './pitch.mjs?v=288';
import {upcoming} from './round.mjs?v=285';
import {prepare,analyze,euros,budget} from './core.mjs?v=293';
import {styles,coach,coachAvailable} from './coach.mjs?v=288';

import {num,euro,mult,hour,balanceReading,venueContext,matchup,availability,captainAdvice,purchaseAdvice} from './advice.mjs?v=300';

const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const millions=n=>(n/1e6).toLocaleString('es-ES',{maximumFractionDigits:6})+' M';
const added=n=>n==null?'—':(n>0?'+':'')+num(n);
const time=n=>new Date(n).toLocaleString('es-ES',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'America/New_York'});
const state=p=>p.status==='injured'?'Lesionado':p.status==='suspended'?'Sancionado':
  p.unlistedBy?'Riesgo alto · 0 de '+p.unlistedBy+' fuentes':p.status==='doubt'?'Duda':
  p.probability!==null?p.probability+' % titular':p.games?p.starts+'/'+p.games+' titular':'Sin pronóstico';
const match=p=>p.rival?(p.fixture.home?'Recibe a ':'Visita a ')+escape(p.rival):'Rival pendiente';
function limits(p){
  if(p.price<5e6)return 'Con una subida de '+euro(5e6-p.price)+' pasaría a ×2.';
  if(p.price<=1e7)return 'Para ×3 debe bajar más de '+euro(p.price-5e6)+'. A más de 10 M pasa a ×1,5.';
  return 'Para ×2 debe bajar a 10 M o menos.';
}
function portrait(p){
  const path=p.person?.photo;
  return path&&(/^catalog\/faces\/[a-z0-9-]+\.webp$/.test(path)||
    /^https:\/\/cdn-mister\.mundodeportivo\.com\/file\/cdn-common\/players\/\d+\.png(?:\?version=\d+)?$/.test(path))?
    '<img src="'+path+'" alt="" loading="lazy" width="40" height="40">':'<span>'+escape(p.position)+'</span>';
}
function explain(lines){
  return '<div class="dd-reasons">'+lines.filter(([,text])=>text).map(([label,text])=>
    '<p><b>'+escape(label)+'</b> '+escape(text)+'</p>').join('')+'</div>';
}
function row(p,mode,funds,venues){
  const buy=mode==='deals'||mode==='free',cap=mode==='captains';
  const right=buy?(p.cost%1000===0?millions(p.cost):euro(p.cost)):!p.supported?'—':cap?added(p.extra):num(p.base);
  const secondary=buy?(p.teamTotal!=null&&p.planGain==null?'Cubre el XI':p.completes?'Completa el XI':p.planGain!=null?added(p.planGain)+' en '+p.horizon+' J':p.gain===null?'Sin cálculo':added(p.gain)+' ahora'):cap?'extra':'base';
  const game=matchup(p,venues);
  const change=p.gain>0&&p.replaced?'Entraría por '+escape(p.replaced.name)+(p.asCaptain?' y sería capitán.':'.'):'';
  return `<details class="dd-row"><summary>
    <span class="dd-face">${portrait(p)}</span>
    <span><b>${escape(p.name)} <em>${mult(p)}</em></b><small>${escape(p.club)} · ${state(p)}</small></span>
    <span class="dd-right"><b>${right}</b><small>${secondary}</small></span>
    </summary><div class="dd-detail">
    <div>${escape(availability(p))}</div>
    ${game?'<div>'+escape(game)+'</div>':''}
    ${buy&&p.gain!==null&&p.gain<1?'<div>Esta jornada mejoraría tu once en menos de un punto.</div>':''}
    <div>${p.position} · ${match(p)} · Valor ${millions(p.value)}</div>
    ${buy?`<div>${p.free?'Libre · valor de referencia':'De '+escape(p.owner)+' · cláusula'} ${euro(p.cost)} · Quedarían ${funds.margin?'al menos ':''}${euro(funds.net-p.cost)}</div>`:''}
    ${p.completes?'<div>Con él podrías completar el once. Revisa su disponibilidad antes de fichar.</div>':''}
    ${buy?outlook(p,p.projection,escape,p.weekly):''}
    ${change?`<div>${change}</div>`:''}
    ${p.parts?equation(p)+breakdown(p):p.supported?'<div>Estimación anterior con los onces publicados · '+num(p.base)+' puntos</div>':'<div>Sin datos suficientes o no disponible.</div>'}
    <div>${limits(p)}</div></div></details>`;
}

async function readContext(config,signal){
  const read=async(table,select,filters={})=>{
    const url=new URL(config.url+'/rest/v1/'+table);
    url.search=new URLSearchParams({select,...filters});
    const response=await fetch(url,{cache:'no-store',signal,headers:{apikey:config.publishableKey}});
    if(!response.ok)throw Error('context_unavailable');
    const data=await response.json();
    if(!Array.isArray(data))throw Error('context_invalid');
    return data;
  };
  const [forecasts,health,past]=await Promise.all([
    read('forecast_season_public','team,status,matchday:payload->matchday,home:payload->>home,away:payload->>away,season:payload->>season,kickoff_at:payload->>kickoff_at,players:payload->players,candidates:payload->candidates',{limit:'20'}),
    read('forecast_health_public','team,player_id,matchday:payload->matchday,season:payload->>season,status:payload->>status'),
    read('forecast_history_public','matchday,team,home,away,kickoff_at,status,official_starters',
      {season:'eq.2026-27',status:'eq.evaluated',order:'kickoff_at.desc',limit:'120'})
  ]);
  return {forecasts,health,past};
}

const markup=participant=>`
  <div class="dd-head"><b data-text="week" role="status"></b>
    <button type="button" data-act="refresh">${icon('sync')} Actualizar</button></div>
  <section class="dd-daily" data-area="daily" role="status" aria-atomic="true" hidden>
    <div class="dd-daily-title"><b data-text="dailyTitle"></b><span>Mar–vie · Miami</span></div>
    <div class="dd-dates">
      <div><span>Última revisión</span><b data-text="dailyLast"></b></div>
      <div><span>Próxima revisión</span><b data-text="dailyNext"></b></div>
    </div>
    <small data-text="dailyNote" hidden></small>
  </section>
  <div class="dd-tabs" role="group" aria-label="Director deportivo">
    <button type="button" data-view="captains">Capitán</button><button type="button" data-view="team">Mi once</button>
    <button type="button" data-view="deals">Cláusulas</button><button type="button" data-view="free">Libres</button>
    <button type="button" data-view="transfers">Fichajes</button>
    <button type="button" data-view="challenge">Desafío</button>
  </div>
  <section class="dt" data-area="transfers" hidden></section>
  <section class="dc" data-area="challenge" hidden></section>
  <section class="dd-coach" data-area="coach" hidden>
    <div><b id="dd-style-title">Estilo del entrenador</b><span data-text="projection"></span></div>
    <div class="dd-styles" role="group" aria-labelledby="dd-style-title">
      ${styles.map(s=>`<button type="button" data-style="${s.id}" aria-pressed="false">${icon(s.icon)}${s.label}</button>`).join('')}
    </div>
    <div role="status" aria-atomic="true"><span data-text="goal"></span><span data-text="difference"></span></div>
  </section>
  <div data-area="funds" hidden>
    <div class="dd-options"><small data-text="reading"></small>
      ${participant?'':'<button type="button" data-act="auto" hidden>Usar saldo de Mister</button>'}</div>
    <div class="dd-fields">
      <label>Saldo (M)<span class="dd-signed"><button type="button" data-act="sign" aria-label="Cambiar signo del saldo">±</button>
      <input aria-label="Saldo actual en millones" inputmode="decimal" autocomplete="off" placeholder="0" data-field="balance"></span></label>
      <label>Por cobrar (M)<input inputmode="decimal" autocomplete="off" value="0" data-field="income"></label>
      <label>Reserva (M)<input inputmode="decimal" autocomplete="off" value="0" data-field="reserve"></label>
    </div>
    <div data-text="net" aria-live="polite"></div>
    <div class="dd-options"><label>Posición <select data-field="position"><option value="">Todas</option><option>PT</option><option>DF</option><option>MC</option><option>DL</option></select></label>
      <button type="button" data-act="clear">Limpiar</button></div>
  </div>
  <div data-text="scenario" role="status"></div>
  <div data-area="output"></div>
  <div data-area="tools">
  ${participant?'':'<details class="dd-fold" data-area="brief" hidden><summary>'+icon('report')+'Informes<small data-text="report"></small></summary><div data-area="report"></div></details>'}
  <details class="dd-fold" data-area="record"><summary>${icon('chart')}Aciertos y errores<small>Últimas 5 jornadas</small></summary>
    <div data-area="results" aria-live="polite"></div>
  </details>
  <div data-area="price">
    <details class="dd-sim dd-fold"><summary>${icon("sim")}Simular un cambio de valor</summary>
      <div class="dd-fields"><label>Futbolista<select data-field="player"></select></label>
      <label>Valor (M)<input inputmode="decimal" autocomplete="off" data-field="value"></label>
      <button type="button" data-act="apply">Calcular</button></div>
      <button type="button" data-act="restore">Volver a precios reales</button></details>
  </div>
  <details class="dd-help dd-fold"><summary>${icon('info')}Cómo se calcula</summary>
    <small data-text="source"></small><div data-area="sources"></div>
    <p>El extra es lo que añade el brazalete al once. Se redondea cada puntuación histórica multiplicada antes de restar su base. Usamos ×3 por debajo de 5 M, ×2 de 5 a 10 M y ×1,5 por encima. Comprueba el multiplicador en Mister al inicio.</p>
    <p>La media de Mister se calcula con los partidos puntuados. Para el once, si la probabilidad de ser titular es inferior al 70 %, estimamos cuánto sumaría de inicio, entrando de suplente o sin jugar. Quedarse sin minutos aporta cero. Aun así, un suplente puede ser la mejor opción.</p>
    <p>Desde el 70 % inclusive combinamos la temporada (25 %), las cinco últimas notas (15 %), local o visitante (15 %), cómo puntúa su posición contra el rival (20 %), la mediana (20 %) y la titularidad (5 %).</p>
    <p>Cuando falta la previsión del equipo, estimamos la titularidad con sus últimos cuatro partidos y añadimos una titularidad y una suplencia para suavizar el cálculo. Si hay al menos tres onces completos y ninguna fuente lo incluye como titular o alternativa, estimamos un 10 %.</p>
    <p>Si es duda limitamos la estimación al 50 %. Para capitán se requieren dos puntuaciones, al menos un 60 % y ninguna duda médica. Lesionados, sancionados o con 0 % quedan fuera.</p>
    <p>Equilibrado usa la proyección de puntos. Para ordenar a cada futbolista y su bono, los otros estilos combinan un 70 % de esa proyección con un 30 % de la media de su peor cuarto de escenarios (Conservador) o del mejor (Agresivo). Los puntos que ves siempre son la proyección original. El estilo solo afecta al once y al capitán. Se recuerda en este navegador para tu perfil y esta jornada.</p>
    <p>Las simulaciones de riesgo usan la frecuencia de salir de inicio y, en caso de suplencia, la de entrar o quedarse sin jugar. Añadimos tres casos de referencia para estabilizar cada grupo. Comparamos las notas posibles de forma independiente, sin modelar lesiones de última hora ni relaciones entre compañeros. El riesgo de ausencia debe revisarse antes del cierre.</p>
    <p>Comparamos ${participant?'los esquemas utilizados en la liga':'tus esquemas anteriores'} con el mejor capitán antes y después de cada fichaje individual. Para aconsejar una compra pedimos un punto de mejora acumulada, dos puntuaciones y al menos un 70 % de titularidad publicada. Comparamos hasta cinco jornadas, con un once y capitán por jornada. Para los partidos posteriores ponderamos la previsión actual al 75 % y la frecuencia de titularidad de la temporada al 25 %. Ajustamos el rendimiento según el rival y la localía. La variación media mide la regularidad de sus notas. Los precios de jugadores libres son referencias. Verifica subasta y protección en Mister.</p>
    <p>Los goles de LaLiga se comparan por campo con la media de la competición. Sirven para valorar el partido y no se suman como puntos adicionales.</p>
    <p>${participant?'Escribe tu saldo en millones para estudiar fichajes. Los importes solo se usan en esta pantalla y se borran al cerrar el Director.':'El saldo se lee sin IA con las actualizaciones del mercado. Se conserva una sola lectura privada. Actualizar consulta la última disponible. Los cambios manuales, cobros previstos y reservas se borran al cerrar el perfil.'} No se hacen pujas ni cambios en Mister.</p>
  </details></div>`;

export function start(panel,{visit,config,market,points,catalog,verify,readPrivate,readSports,readChallenge,readTrial,participant,reportTools,readUpdates,onWeek}){
  const {signal}=visit;
  const tools=participant?null:reportTools;
  let result,base,mode='captains',funds,limit=10,loading=false,timer;
  let daily=null,bans=null,reviewData={},reviewTimer,reviewRequest,due=0;
  const statusEnabled=typeof readUpdates==='function';
  let reading=null,venues=null,manual=false,original,reports=[];
  let duel=false,duelIds=[];
  let style='balanced',styleDay;
  const styleKey='cuban-league:coach:2026-27:'+(participant?.id??1);
  const prices=new Map();
  panel.innerHTML=markup(participant);
  const find=key=>panel.querySelector('[data-'+key+']');
  const field=key=>find('field="'+key+'"');
  const area=key=>find('area="'+key+'"');
  const message=(key,text)=>{find('text="'+key+'"').textContent=text;};
  const output=area('output');
  const tabs=panel.querySelector('.dd-tabs');
  const extras=area('tools');
  const challenge=area('challenge');
  const transfers=area('transfers');
  const indicator=area('daily');
  function showStatus(waiting=false){
    if(!statusEnabled||signal.aborted)return;
    const now=Date.now(),review=original?dailyReview(original,daily,now):null;
    const info=statusFor({...reviewData,original,review,now,loading:waiting,simulation:prices.size>0});
    indicator.hidden=false;
    indicator.dataset.tone=info.tone;
    for(const [key,value] of Object.entries({dailyTitle:info.title,dailyLast:info.lastLabel,dailyNext:info.nextLabel,dailyNote:info.detail})){
      const label=find('text="'+key+'"');
      if(label.textContent!==value)label.textContent=value;
      if(key==='dailyNote')label.hidden=!value;
    }
    clearTimeout(reviewTimer);
    if(waiting)return;
    due=info.refresh;
    reviewTimer=setTimeout(()=>void checkReview(),Math.min(2147483647,Math.max(1000,due-now+50)));
  }
  // Refresh just the public review while waiting. Keep the user's budget,
  // simulation, current tab and private data untouched.
  async function checkReview(){
    if(!statusEnabled||signal.aborted||loading||reviewRequest||panel.hidden||document.hidden)return;
    if(result&&Date.now()>=result.round.start){void load(true);return;}
    if(Date.now()<due)return;
    const request=reviewRequest=new AbortController();
    try{
      const data=await readReviews(config,request.signal);
      if(signal.aborted||request.signal.aborted)return;
      const changed=daily?.created_at!==data.daily?.created_at;
      reviewData=data;
      if(!data.dailyError)daily=data.daily;
      if(changed&&!data.dailyError&&result)render();
      else showStatus();
    }finally{if(reviewRequest===request)reviewRequest=null;}
  }
  let planner,refreshPlan;
  function resetTransfers(){
    planner?.abort();planner=refreshPlan=null;
    transfers.hidden=true;transfers.replaceChildren();
  }
  async function openTransfers(){
    if(signal.aborted||!result)return;
    if(record.parentElement!==extras)area('price').before(record);
    panel.dataset.mode=mode;
    for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.view===mode));
    area('funds').hidden=challenge.hidden=coachBox.hidden=output.hidden=extras.hidden=find('text="scenario"').hidden=true;
    transfers.hidden=false;
    if(planner){refreshPlan?.();return;}
    const task=planner=new AbortController();
    transfers.textContent='Preparando las opciones de fichaje…';
    try{
      const ui=await import('./transfers.mjs?v=300');
      if(task.signal.aborted)return;
      // Rebuild from observed market values if the pitch has hypothetical prices.
      const originalMarket=prices.size?analyze(base):original;
      refreshPlan=ui.mount(transfers,originalMarket,{signal:task.signal,escape,portrait,time});
    }catch{
      if(!task.signal.aborted){
        task.abort();planner=null;
        transfers.textContent='No se pudo cargar el simulador. Pulsa Actualizar para reintentar.';
      }
    }
  }
  let session,archive,historyRequest;
  const record=area('record'),results=area('results');
  record.addEventListener('toggle',async()=>{
    if(!record.open||!archive||historyRequest)return;
    const request=historyRequest=new AbortController();
    results.textContent='Comprobando resultados…';
    try{
      const {loadHistory,historyView}=await import('./history.mjs?v=303');
      if(request.signal.aborted)return;
      const items=await loadHistory({participant,readChallenge,config,signal:request.signal,archive});
      if(request.signal.aborted)return;
      if(!await verify())return visit.abort();
      if(signal.aborted||request.signal.aborted)return;
      results.innerHTML=historyView(items,archive.catalog,escape);
    }catch{
      if(request.signal.aborted)return;
      results.textContent='No se pudo comprobar el historial. Cierra y vuelve a abrir este apartado.';
      historyRequest=null;
    }
  },{signal});
  function resetChallenge(){
    historyRequest?.abort();historyRequest=null;
    results.replaceChildren();record.open=false;
    area('price').before(record);
    session?.abort();
    session=null;archive=null;
    challenge.replaceChildren();
    challenge.hidden=true;
    output.hidden=extras.hidden=find('text="scenario"').hidden=false;
  }
  async function openChallenge(){
    if(!archive||signal.aborted)return;
    transfers.hidden=true;
    mode='challenge';duel=false;duelIds=[];
    panel.dataset.mode=mode;
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.view===mode));
    area('funds').hidden=coachBox.hidden=output.hidden=extras.hidden=find('text="scenario"').hidden=true;
    challenge.hidden=false;
    challenge.after(record);
    if(session)return;
    const task=session=new AbortController();
    const options=archive;
    challenge.innerHTML='<small role="status">Cargando el desafío…</small>';
    try{
      const ui=await import('./challenge.mjs?v=309');
      if(!task.signal.aborted)await ui.mount(challenge,{signal:task.signal,config,participant,verify,readChallenge,readTrial,escape,portrait,...options});
    }catch{
      if(!task.signal.aborted){
        task.abort();session=null;
        challenge.textContent='No se pudo verificar el historial. Pulsa Actualizar para reintentar.';
      }
    }
  }
  const coachBox=area('coach');
  const styleButtons=coachBox.querySelectorAll('[data-style]');
  function showStyle(reference){
    const available=coachAvailable(reference);
    const current=result.style||'balanced';
    for(const b of styleButtons){
      b.disabled=!available&&b.dataset.style!=='balanced';
      b.setAttribute('aria-pressed',String(b.dataset.style===current));
    }
    const plan=result.xi||result.draft,previous=reference.xi||reference.draft;
    message('projection',plan?(result.xi?'XI':'Subtotal')+' · '+num(plan.total)+' pts':'');
    message('goal',available?styles.find(s=>s.id===current).goal:'Faltan datos de riesgo para comparar estilos.');
    let change='';
    if(result.style){
      const incoming=plan.lineup.filter(p=>!previous.lineup.includes(p));
      const outgoing=previous.lineup.filter(p=>!plan.lineup.includes(p));
      const parts=[];
      if(incoming.length===1)parts.push('Entra '+incoming[0].name+' por '+outgoing[0].name);
      else if(incoming.length)parts.push(incoming.length+' cambios en el once');
      if(incoming.length===1&&plan.captain===incoming[0])parts[0]+=' y toma el brazalete';
      else if(plan.captain!==previous.captain)parts.push(plan.captain?'Brazalete para '+plan.captain.name:'Sin capitán');
      const delta=plan.total-previous.total;
      if(Math.abs(delta)>=.05)parts.push(added(delta)+' pts frente a Equilibrado');
      change=parts.length?parts.join(' · ')+'.':'Misma elección que en Equilibrado.';
    }
    message('difference',change);
  }
  // Keep the same disclosure state and simulator fields in both layouts.
  function showOutput(html){
    output.innerHTML=html;
    const side=output.querySelector('.dd-side')||panel;
    if(extras.parentElement!==side)side.append(extras);
  }
  const player=()=>result.own.find(p=>p.id===field('player').value);
  function priceInput(){field('value').value=String(player().price/1e6).replace('.',',');}
  function useReading(){
    manual=false;
    field('balance').value=reading?String(reading.value/1e6).replace('.',','):'';
    field('income').value='0';
  }
  function render(){
    if(signal.aborted)return;
    showStatus();
    if(mode==='challenge'){
      if(result&&Date.now()>=result.round.start){void load(true);return;}
      void openChallenge();
      return;
    }
    if(!result)return;
    challenge.hidden=true;
    if(mode==='transfers'){
      if(Date.now()>=result.round.start){void load(true);return;}
      void openTransfers();
      return;
    }
    transfers.hidden=true;
    if(record.parentElement!==extras)area('price').before(record);
    output.hidden=extras.hidden=find('text="scenario"').hidden=false;
    const {round,own}=original;
    const now=Date.now();
    if(now>=round.start){void load(true);return;}
    if(reading&&now>=reading.at+12*hour){reading=null;if(!manual)useReading();}
    if(venues&&now>=venues.at+7*24*hour)venues=null;
    if(!participant)find('act="auto"').hidden=!reading||!manual;
    const margin=manual?0:reading?.margin||0;
    message('reading',participant?'Saldo manual · Se borra al cerrar el Director.':manual?'Simulación manual':reading?(margin?'Saldo aproximado de Mister':'Saldo de Mister')+' · '+time(reading.at)+' Miami'+
      (margin?'. Descuento '+euro(margin)+' del presupuesto por redondeo. Puedes escribir el saldo exacto.':''):
      'Sin saldo verificado. Puedes introducirlo manualmente.');
    const buy=['free','deals'].includes(mode);
    area('funds').hidden=!buy;
    const price=area('price');
    price.hidden=buy;
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.view===mode));
    const simulated=own.filter(p=>p.price!==p.value);
    message('scenario',simulated.length?'Simulación · '+simulated.map(p=>p.name+' '+millions(p.price)+' '+mult(p)).join(' · '):'');
    const current=tools?.currentReports(reports,round,now)??[];
    const latest=current.find(r=>r.stage!==25),reviewDeal=current.find(r=>r.stage===25);
    const personal=simulated.length||buy?null:tools?.reconcile(original,latest,now);
    const report=buy?null:dailyReview(original,daily,now);
    const useDaily=report?.applied&&!simulated.length&&style==='balanced'&&(!personal||report.at>Date.parse(latest.createdAt));
    const review=useDaily?null:personal;
    const reference=useDaily?report.applied:review||original;
    result=buy?original:coach(reference,style,original);
    const reviewed=result.style?null:review;
    coachBox.hidden=buy;
    if(!buy)showStyle(reference);
    const {xi,draft,captains}=result;
    const plan=xi||draft;
    const areaBrief=area('brief');
    if(areaBrief)areaBrief.hidden=!tools||mode==='free'||(mode==='deals'&&!reviewDeal);
    const dealReady=!!(reviewDeal&&reading&&!manual&&!simulated.length&&Date.parse(reviewDeal.marketAt)===result.capturedAt&&
      !euros(field('reserve').value)&&!euros(field('income').value)&&rankedMarket(original,now).deals.some(p=>p.id===reviewDeal.deal&&p.planGain>=1&&
        p.cost<=reading.value-margin&&p.probability>=70&&p.chance>=.7&&p.scores.length>=2));
    if(areaBrief&&!areaBrief.hidden){
      const focus=mode==='deals'?reviewDeal:latest;
      const pending=round.start-48*hour;
      message('report',simulated.length?'Simulación activa':result.style&&focus?'Solo consulta':reviewed?'Aplicado al once':
        focus?'Disponible':now<pending?'Previa · '+time(pending):current.length?'Ver estado':'Pendiente');
      area('report').innerHTML=tools.brief({round,reports,now,applied:!!reviewed,simulation:simulated.length>0||!!result.style,escape,mode,dealReady});
    }
    if(captains.length<2)duel=false;
    panel.dataset.mode=duel?'duel':mode;
    const leader=plan?plan.captain:captains[0];
    const totalKnown=own.filter(p=>p.probability!==null).length;
    const unlisted=own.filter(p=>p.unlistedBy).length;
    const provisional=totalKnown!==own.length;
    const warning=now-result.capturedAt>86400000?'Precios de hace más de 24 h. Actualiza antes de decidir.':'';
    let html=warning?'<p class="dd-alert">'+warning+'</p>':'';
    for(const p of own.filter(p=>p.status==='suspended')){
      const reason=bans?.rows.find(x=>x.team===p.team&&x.player_id===p.person?.id)?.reason;
      html+='<p class="dd-alert"><b>'+escape(p.name)+' · Sancionado</b> · J'+round.day+(reason?' · '+escape(reason):'')+'</p>';
    }
    if(report){
      const {reason,risk,sources}=report.entry;
      const showLive=report.adjusted&&!simulated.length&&style==='balanced'&&!review;
      const state=showLive?report.label:useDaily?(changedXI(original,report.applied)?'Aplicado al once':'Sin cambios'):report.applied?'Solo consulta':'Datos actualizados · solo consulta';
      const links=sources.map(url=>'<a target="_blank" rel="noreferrer" href="'+escape(url)+'">'+escape(new URL(url).hostname.replace(/^www\./,''))+'</a>');
      html+=disclosure('report','Análisis IA · J'+round.day,
        (showLive?explain([['Ahora',report.note]]):'')+
        '<p class="dd-note">'+time(report.at)+' Miami</p>'+explain([[report.adjusted?'Informe original':'Recomendación',reason],['Riesgo',risk]])+
        (links.length?'<p class="dd-note">'+links.join(' · ')+'</p>':''),state);
    }
    const suspensions=!readUpdates?'':bans?disclosure('flag','Sancionados · J'+round.day,
      explain(bans.rows.map(b=>[original.players.find(p=>p.person?.id===b.player_id)?.name||
        catalog().playersById?.get(b.player_id)?.displayName||b.player_id,b.reason]))+
      '<p class="dd-note"><a target="_blank" rel="noreferrer" href="https://www.futbolfantasy.com/laliga/sancionados/'+round.day+'">FútbolFantasy</a> · '+
      time(bans.at)+' Miami'+(bans.unmatched.length?' · Identidades pendientes de confirmar':'')+'</p>',String(bans.rows.length)):
      '<p class="dd-note">Sanciones de J'+round.day+' pendientes de verificar.</p>';
    const source=suspensions+'<p class="dd-note">'+(provisional?'Provisional · ':'')+totalKnown+'/'+own.length+' con pronóstico de J'+round.day+'. '+
      (unlisted?unlisted+' sin respaldo de las fuentes. ':'')+'Las fracciones indican titularidades recientes.</p>'+
      (result.scoredAt?'<p class="dd-note">Por debajo del 70 % de titularidad, los puntos ya contemplan que entre de suplente o se quede sin jugar.</p>':'')+
      (venues?'<small>Goles · <a href="https://www.laliga.com/laliga-easports/clasificacion" target="_blank" rel="noreferrer">LaLiga</a> · '+time(venues.at)+' Miami</small>':'<small>Sin datos recientes de goles por campo.</small>');
    if(draft)html+='<p class="dd-alert">Once incompleto · '+draft.lineup.length+'/11 disponibles. Para un '+escape(draft.formation)+
      ' necesitas '+draft.gaps.map(pos=>({PT:'un portero',DF:'un defensa',MC:'un medio',DL:'un delantero'})[pos]).join(' · ')+
      '. Revisa Cláusulas o Libres.</p>';
    if(!result.scoredAt)html+='<p class="dd-alert">Sin fichas privadas de Mister. Cálculo anterior con los onces publicados, ponderado por la probabilidad de ser titular.</p>';
    else if(result.scoredAt+7*86400000<now)html+='<p class="dd-alert">La última lectura de puntos tiene más de una semana. Comprueba si hay resultados nuevos.</p>';
    if(buy){
      const balance=euros(field('balance').value),income=euros(field('income').value),reserve=euros(field('reserve').value);
      funds=budget(balance===null?null:balance-margin,income,reserve);
      if(funds)funds.margin=margin;
      message('net',funds?'Disponible hoy '+euro(Math.max(0,balance-margin-reserve))+(income?' · Tras cobrar '+euro(funds.available):''):
        field('balance').value?'Revisa las cantidades. Cobro y reserva deben ser positivos o cero.':'Escribe tu saldo en millones. Usa ± si tienes deuda.');
      if(!funds){showOutput(html);area('sources').innerHTML=source;return;}
      const free=mode==='free';
      const {list:shown,pick:choice,stale,locked,view}=purchases(result,funds,free,now,field('position').value);
      const pending=shown.find(p=>p.probability===null&&!p.unlistedBy&&p.gain>=1&&p.scores.length>=2&&p.chance>0);
      const advice=locked?'Plazo cerrado':stale?'Revisa los precios':choice&&choice.planGain==null?'Completar con '+escape(choice.name):!xi?'Once incompleto':!view.comparable?'Proyección incompleta':
        choice?(free?'Vigilar a ':'Estudiar a ')+escape(choice.name):pending?'Esperar a los pronósticos':'Conservar el saldo';
      html+=`<div class="dd-verdict"><b>${advice}</b><small>${shown.length} ${free?'libres por valor de mercado':'cláusulas dentro del presupuesto'} · ${view.horizon} ${view.horizon===1?'jornada':'jornadas'}${choice?.planGain!=null?' · '+added(choice.planGain)+' pts al once':''}</small></div>`;
      if(draft&&!locked&&!stale){
        const fills=shown.filter(p=>p.completes);
        if(fills.length)html+='<p class="dd-note">'+fills.length+' opciones para completar el once. Comprueba el pronóstico antes de fichar.</p>';
        else html+='<p class="dd-note">Con estos filtros no hay un solo fichaje que complete tu once.</p>';
      }
      if(choice&&choice.planGain==null){
        html+=explain([['Cobertura','Con '+choice.name+' hay once en las '+view.horizon+' jornadas y se estiman '+num(choice.teamTotal)+' puntos totales. Sin él no hay once proyectable en todas, por eso no se calcula una ganancia.']]);
      }else if(choice){
        const lines=purchaseAdvice(choice,funds,venues);
        if(view.horizon>1)lines.splice(1,0,['A '+view.horizon+' jornadas','El once ganaría '+num(choice.planGain)+' puntos acumulados frente a mantener la plantilla, incluido el brazalete.']);
        html+=explain(lines);
      }
      if(!choice&&xi&&!view.comparable)html+='<p class="dd-note">Faltan datos para comparar dos onces completos en todas las jornadas. Se muestran estimaciones individuales, sin atribuir una ganancia al equipo.</p>';
      if(!choice&&!locked&&!stale&&xi&&view.comparable&&pending){
        html+=explain([['A quién seguiría',pending.name+' podría mejorar tu once en '+num(pending.gain)+
          ' puntos. Antes de gastar '+euro(pending.cost)+', esperaría a saber si saldrá de inicio.'],['El partido',matchup(pending,venues)]]);
      }else if(!choice&&!locked&&!stale&&xi&&view.comparable&&shown.some(p=>p.gain>=1)){
        html+='<p class="dd-note">Sin una mejora acumulada verificable y suficiente, esperaría antes de gastar.</p>';
      }
      if(!shown.length&&!locked&&!stale&&xi){
        const nearest=view.deals.filter(p=>p.free===free&&p.planGain>=1&&p.probability>=70&&p.scores.length>=2&&
          p.chance>=.7&&(!field('position').value||p.position===field('position').value)).sort((a,b)=>a.cost-b.cost)[0];
        if(nearest)html+='<p class="dd-note">Para llegar a '+escape(nearest.name)+' te faltarían '+
          euro(nearest.cost-funds.net+reserve)+'. Mejoraría el once en '+num(nearest.planGain)+' puntos en el periodo.</p>';
      }
      if(!choice&&!locked&&!stale&&xi&&view.comparable&&shown.length&&!pending&&!shown.some(p=>p.gain>=1)){
        html+='<p class="dd-note">Ninguna opción con datos suficientes mejora el once en un punto acumulado.</p>';
      }
      const loneForward=own.filter(p=>p.position==='DL');
      if(loneForward.length===1&&!free&&!field('position').value&&!shown.some(p=>p.position==='DL')){
        html+='<p class="dd-note">'+escape(loneForward[0].name)+' es tu único delantero. No hay cláusulas de DL en este presupuesto. Revisa Libres.</p>';
      }
      if(funds.net<0)html+='<p class="dd-alert">'+(margin?'Con el margen de redondeo te faltarían ':'Aún te faltan ')+euro(-funds.net)+' para salir de números rojos.</p>';
      else if(income>0)html+='<p class="dd-alert">Hoy tienes '+(margin?'aproximadamente ':'')+euro(balance)+'. Espera al ingreso antes de contar con él.</p>';
      html+='<p class="dd-note">'+(free?'Sin propietario en la captura. La subasta y el precio final pueden variar.':
        'Cierre '+time(round.cutoff)+' en Miami. Verifica la protección en Mister.')+'</p>';
      html+=shown.slice(0,limit).map(p=>row(p,mode,funds,venues)).join('');
      if(shown.length>limit)html+='<button type="button" data-act="more">Ver más fichajes</button>';
    }else if(mode==='team'){
      const bench=own.filter(p=>!plan?.lineup.includes(p));
      const benchRows=bench.map(p=>row(p,mode,null,venues)).join('');
      if(plan){
        html+='<div class="dd-layout">'+pitch(result,{escape,portrait,state})+'<div class="dd-side">'+
          pitchAdvice(plan.captain,captains.find(p=>p!==plan.captain),reviewed||useDaily,escape,result.style)+
          disclosure('chart','Análisis del once','<div class="dd-staff" role="status">Calculando escenarios…</div>')+
          (bench.length?disclosure('shirt','Banquillo',benchRows,bench.length===1?'1 jugador':bench.length+' jugadores'):'')+
          compareLink(captains.length)+'</div></div>';
      }else html+='<p class="dd-alert">Faltan datos para completar un once en tus esquemas habituales.</p><h4>Plantilla</h4>'+benchRows;
    }else{
      if(leader){
        const alt=captains.find(p=>p!==leader);
        const pair=pairFor(captains,leader,duelIds);
        const advice=reviewed||useDaily||result.style?explain([['El partido',matchup(leader,venues)],['Titularidad',availability(leader)]]):
          explain(captainAdvice(leader,alt,venues));
        const risk=comparison(result,escape);
        html+='<div class="dd-layout"><div class="dd-primary">';
        if(duel){
          duelIds=pair.map(p=>p.id);
          html+=duelView(result,leader,pair,{escape,portrait});
        }else html+=captainCard(leader,alt,xi&&leader.probability!==null,reviewed||useDaily,{escape,portrait,match},result.style);
        html+='</div><div class="dd-side">';
        if(!duel)html+=compareLink(captains.length);
        html+=disclosure('shirt','Ver '+countLabel(captains.length),captains.map(p=>row(p,mode,null,venues)).join(''))+
          disclosure('chart',duel?'Análisis del capitán':'Proyección y riesgo',
            '<h4>'+escape(leader.name)+' · '+mult(leader)+'</h4>'+equation(leader)+breakdown(leader)+advice+risk,
            risk?trialLabel:'');
      }else html+='<p class="dd-alert">No hay un candidato con suficiente respaldo todavía.</p>';
      const thresholds=own.filter(p=>Math.min(Math.abs(p.price-5e6),Math.abs(p.price-1e7))<=350000);
      if(thresholds.length){
        const alerts=thresholds.map(p=>{
          const boundary=Math.abs(p.price-5e6)<=350000?5e6:1e7;
          return '<div class="dd-alert">'+escape(p.name)+' · '+millions(p.price)+' · '+mult(p)+' · A '+euro(Math.abs(p.price-boundary))+' del límite de '+millions(boundary)+'.</div>';
        });
        html+=disclosure('flag','Cambios de multiplicador',alerts.join(''),String(alerts.length));
      }
      if(leader)html+='</div></div>';
    }
    showOutput(html);
    const box=output.querySelector('.dd-staff');
    if(box){
      const current=result,forecasts=archive.forecasts;
      const dropped=reference!==original&&original.xi?
        original.xi.lineup.filter(p=>!reference.xi?.lineup.some(q=>q.id===p.id)).map(p=>p.id):[];
      const fold=box.closest('details');
      const open=async()=>{
        if(!fold.open||!box.isConnected)return;
        fold.removeEventListener('toggle',open);
        try{
          const {renderStaff}=await import('./staff-view.mjs?v=303');
          await renderStaff(box,current,forecasts,dropped,escape);
        }catch{box.textContent='No se pudo comparar. Pulsa Actualizar para reintentar.';}
      };
      fold.addEventListener('toggle',open);
    }
    area('sources').innerHTML=source;
  }
  function arm(){
    clearTimeout(timer);
    const start=result.round.start;
    const now=Date.now(),next=[start-48*hour,start-47*hour,start-25*hour,result.round.cutoff,result.round.start,result.scoredAt+7*86400000,result.capturedAt+86400000,reading?.at+12*hour,venues?.at+7*24*hour].filter(t=>t>now);
    if(next.length)timer=setTimeout(()=>{render();if(result)arm();},Math.min(2147483647,Math.min(...next)-now+50));
  }
  async function load(force=false){
    if(loading||signal.aborted)return;
    loading=true;
    resetChallenge();resetTransfers();
    result=original=null;
    reviewRequest?.abort();reviewRequest=null;
    reviewData={};daily=null;
    showStatus(true);
    reports=[];
    delete panel.dataset.mode;
    onWeek?.('');
    area('sources').replaceChildren();
    if(area('brief')){area('brief').hidden=true;area('report').replaceChildren();}
    clearTimeout(timer);
    message('week','Actualizando…');message('source','');message('scenario','');
    coachBox.hidden=area('funds').hidden=area('price').hidden=tabs.hidden=true;
    panel.append(extras);
    output.replaceChildren();
    const reload=find('act="refresh"');
    reload.disabled=true;
    const request=new AbortController();
    const stop=()=>request.abort();
    signal.addEventListener('abort',stop,{once:true});
    const timeout=setTimeout(stop,15000);
    try{
      if(force&&!await verify())return visit.abort();
      const privateData=async()=>{
        try{return await readPrivate?.(request.signal);}catch{return null;}
      };
      const [capture,rows,context,facts,updates]=await Promise.all([
        market.read(force),points.readRows({force}),readContext(config,request.signal),participant?readSports(request.signal):privateData(),
        readUpdates?.(config,request.signal)
      ]);
      if(signal.aborted)return;
      const now=Date.now(),round=upcoming(context.forecasts,now,facts?.calendar);
      archive={rows,forecasts:context.forecasts,past:context.past,calendar:facts?.calendar,scoring:facts?.scoring,catalog:catalog(),model:points.snapshot().model};
      for(const button of tabs.children)button.disabled=!round&&button.dataset.view!=='challenge';
      reviewData=updates||{};
      if(!round){
        showStatus();
        tabs.hidden=false;
        message('week','Calendario pendiente');
        if(archive.calendar?.length)void openChallenge();
        else output.textContent='Aún no hay una jornada futura completa. Vuelve a consultar cuando se publiquen los partidos.';
        return;
      }
      bans=updates?activeBans(updates.bans,round.day,now):null;
      daily=updates?.daily;
      base=prepare({round,now,market:capture,participant,scoring:facts?.scoring,calendar:facts?.calendar,model:points.snapshot().model,catalog:catalog(),rows,health:[...context.health,...(bans?.rows||[])],past:context.past});
      if(participant&&(!base.scoredAt||!verify()))throw Error('league_input_unavailable');
      prices.clear();
      original=result=analyze(base);
      if(styleDay!==round.day){
        styleDay=round.day;
        style='balanced';
        duelIds=[];
        try{
          const saved=panel.ownerDocument.defaultView.localStorage.getItem(styleKey);
          style=styles.find(s=>saved===styleDay+':'+s.id)?.id||'balanced';
        }catch{} // A blocked storage API still allows in-memory switching.
      }
      reports=tools&&Array.isArray(facts?.reports)?facts.reports:[];
      const previous=reading;
      reading=participant?null:balanceReading(facts,result.capturedAt,now);
      venues=venueContext(facts,now);
      if(!manual&&(reading?.at!==previous?.at||reading?.value!==previous?.value))useReading();
      if(!result.own.length)throw Error('no_roster');
      field('player').innerHTML=result.own.map(p=>'<option value="'+escape(p.id)+'">'+escape(p.name)+'</option>').join('');
      priceInput();
      tabs.hidden=false;
      const week='J'+round.day+' · '+time(round.start)+' Miami';
      onWeek?.(week);
      message('week',onWeek?participant?.name||'Privado':week);
      message('source','Mercado del '+time(result.capturedAt)+' · '+result.own.length+' jugadores'+(result.scoredAt?' · Puntos de Mister del '+time(result.scoredAt):''));
      render();arm();
    }catch{
      if(!signal.aborted){result=original=null;reviewData={dailyError:true};showStatus();message('week','Datos no disponibles');output.textContent='No se pudo verificar la jornada. Pulsa Actualizar para reintentar.';}
    }finally{
      clearTimeout(timeout);signal.removeEventListener('abort',stop);loading=false;reload.disabled=false;
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)output.querySelector('.dd-report[open]')?.close();
    else if(statusEnabled&&Date.now()>=due)void checkReview();
    else if(result)render();
  },{signal});
  panel.addEventListener('input',event=>{
    if(event.target.dataset.field==='balance')manual=true;
    if(['balance','income','reserve','position'].includes(event.target.dataset.field)){limit=10;render();}
  },{signal});
  panel.addEventListener('change',event=>{
    const side=event.target.dataset.side;
    if(!duel||!result||(side!=='0'&&side!=='1'))return;
    const candidate=result.captains[Number(event.target.value)];
    if(!candidate||candidate.id===duelIds[1-side])return;
    duelIds[side]=candidate.id;
    render();
    const picks=output.querySelector('#dd-pickers');
    if(!picks)return;
    picks.hidden=false;
    output.querySelector('[data-act="change-pair"]').setAttribute('aria-expanded','true');
    picks.querySelector('[data-side="'+side+'"]').focus({preventScroll:true});
  },{signal});
  field('player').addEventListener('change',priceInput,{signal});
  panel.addEventListener('keydown',event=>{
    // Keep Escape inside the player sheet instead of closing the whole profile.
    if(event.key==='Escape'&&event.target.closest('.dd-report')){
      event.stopPropagation();
      event.preventDefault();
      event.target.closest('.dd-report').close();
    }
  },{signal});
  panel.addEventListener('click',event=>{
    if(event.target.matches('.dd-report')){event.target.close();return;}
    const button=event.target.closest('button');
    if(!button)return;
    const {view,act}=button.dataset;
    if(act==='refresh'){void load(true);return;}
    if(view==='challenge'&&archive&&!result){void openChallenge();return;}
    if(!result||challenge.contains(button)||transfers.contains(button))return;
    if(Date.now()>=result.round.start){void load(true);return;}
    if(button.dataset.style){
      const next=button.dataset.style;
      if(button.disabled||next===style||!styles.some(s=>s.id===next))return;
      style=next;
      duelIds=[];
      try{panel.ownerDocument.defaultView.localStorage.setItem(styleKey,styleDay+':'+style);}catch{}
      render();
      return;
    }
    if(act==='close-report'){button.closest('.dd-report').close();return;}
    if(mode==='team'&&button.hasAttribute('data-starter')){
      const player=result.own[Number(button.dataset.starter)];
      if(!(result.xi||result.draft)?.lineup.includes(player))return;
      const sheet=output.querySelector('.dd-report');
      sheet.innerHTML=playerReport(result,player,venues,{escape,portrait,match,limits,millions});
      sheet.showModal();
      sheet.scrollTop=0;
      return;
    }
    if(act==='change-pair'){
      const picks=output.querySelector('#dd-pickers');
      picks.hidden=!picks.hidden;
      button.setAttribute('aria-expanded',String(!picks.hidden));
      if(!picks.hidden)picks.querySelector('select').focus();
      return;
    }
    if(act==='compare'||act==='advice'){
      duel=act==='compare'&&result.captains.length>=2;
      duelIds=[];
      mode='captains';
      render();
      const target=duel?output.querySelector('[data-act=advice]'):tabs.querySelector('[data-view=captains]');
      target.focus({preventScroll:true});
      tabs.scrollIntoView?.({block:'start'});
      return;
    }
    if(view){mode=view;limit=10;duel=false;duelIds=[];}
    if(!participant&&act==='auto'&&reading)useReading();
    if(act==='sign'){
      manual=true;
      const input=field('balance');
      input.value=input.value.startsWith('-')?input.value.slice(1):'-'+input.value.replace(/^\+/,'');
      input.focus();
    }
    if(act==='clear'){manual=true;field('balance').value='';field('income').value=field('reserve').value='0';}
    if(act==='more')limit+=10;
    if(act==='restore'||act==='apply'){
      if(act==='restore')prices.clear();
      else{
        const n=euros(field('value').value);
        if(!n||n<0){message('scenario','Introduce un valor de mercado positivo en millones.');return;}
        prices.set(player().id,n);
      }
      original=result=analyze(base,prices);priceInput();
    }
    render();
  },{signal});
  signal.addEventListener('abort',()=>{clearTimeout(timer);clearTimeout(reviewTimer);reviewRequest?.abort();resetChallenge();resetTransfers();reports=[];original=result=base=reading=venues=funds=null;prices.clear();panel.replaceChildren();},{once:true});
  void load();
  return checkReview;
}
