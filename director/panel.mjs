import {statusIcons,disciplineAdvice,disciplineFor,cardLabel} from './discipline.mjs?v=330';
import {pricesFor} from './future.mjs?v=319';
import {mount as marketPanel} from './market-intelligence.mjs?v=330';
import {watchMarket} from './market-watch.mjs?v=320';
import {outlook} from './market-view.mjs?v=300';
import {dailyReview,readReviews} from './daily.mjs?v=330';
import {statusFor,changedXI} from './review-status.mjs?v=311';
import {decisionContent} from './decision-view.mjs?v=316';
export {readUpdates} from './daily.mjs?v=330';
import {activeBans} from './suspensions.mjs?v=330';
import {icon,disclosure,countLabel,compareLink,trialLabel,captainCard,duelView,pairFor,pitchAdvice} from './views.mjs?v=321';
import {breakdown,comparison,equation} from './insights.mjs?v=321';
import {pitch,playerReport,capturePitch,animatePitch} from './pitch.mjs?v=335';
import {upcoming} from './round.mjs?v=285';
import {prepare,analyze,euros,reprice,bestXI} from './core.mjs?v=335';
import {styles,coach,coachAvailable,withdrawals} from './coach.mjs?v=329';

import {num,euro,mult,hour,balanceReading,venueContext,matchup,availability,captainAdvice} from './advice.mjs?v=335';

const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const millions=n=>(n/1e6).toLocaleString('es-ES',{maximumFractionDigits:6})+' M';
const added=n=>n==null?'—':(n>0?'+':'')+num(n);
const time=n=>new Date(n).toLocaleString('es-ES',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'America/New_York'});
const state=p=>cardLabel(p)||standardState(p);
const standardState=p=>p.status==='injured'?'Lesionado':p.status==='suspended'?'Sancionado':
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
  const face=path&&(/^catalog\/faces\/[a-z0-9-]+\.webp$/.test(path)||
    /^https:\/\/cdn-mister\.mundodeportivo\.com\/file\/cdn-common\/players\/\d+\.png(?:\?version=\d+)?$/.test(path))?
    '<img src="'+path+'" alt="" loading="lazy" width="40" height="40">':'<span>'+escape(p.position)+'</span>';
  return face+statusIcons(p);
}
function explain(lines){
  return '<div class="dd-reasons">'+lines.filter(([,text])=>text).map(([label,text])=>
    '<p><b>'+escape(label)+'</b> '+escape(text)+'</p>').join('')+'</div>';
}
function row(p,mode,funds,venues,withdrawn=false){
  const buy=mode==='deals'||mode==='free',cap=mode==='captains';
  const right=buy?(p.cost%1000===0?millions(p.cost):euro(p.cost)):!p.supported?'—':cap?added(p.extra):num(p.base);
  const secondary=buy?(p.teamTotal!=null&&p.planGain==null?'Cubre el XI':p.completes?'Completa el XI':p.planGain!=null?added(p.planGain)+' en '+p.horizon+' J':p.gain===null?'Sin cálculo':added(p.gain)+' ahora'):cap?'extra':'base';
  const game=matchup(p,venues);
  const change=p.gain>0&&p.replaced?'Entraría por '+escape(p.replaced.name)+(p.asCaptain?' y sería capitán.':'.'):'';
  return `<details class="dd-row"><summary>
    <span class="dd-face">${portrait(p)}</span>
    <span><b>${escape(p.name)} <em>${mult(p)}</em></b><small>${escape(p.club)} · ${withdrawn?'Descartado por la IA':state(p)}</small></span>
    <span class="dd-right"><b>${right}</b><small>${secondary}</small></span>
    </summary><div class="dd-detail">
    <div>${escape(availability(p))}</div>${p.oneAway?'<div>4 amarillas · Si recibe otra, podría perderse el siguiente partido de Liga.</div>':''}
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
  const [forecasts,health,past,priceDays]=await Promise.all([
    // All profiles share only published player values. Missing history falls back to the current band.
    read('forecast_season_public','team,status,matchday:payload->matchday,home:payload->>home,away:payload->>away,season:payload->>season,kickoff_at:payload->>kickoff_at,players:payload->players,candidates:payload->candidates',{limit:'20'}),
    read('forecast_health_public','team,player_id,published_at,detail:payload->>detail,matchday:payload->matchday,season:payload->>season,status:payload->>status'),
    read('forecast_history_public','matchday,team,home,away,kickoff_at,status,official_starters',
      {season:'eq.2026-27',status:'eq.evaluated',order:'kickoff_at.desc',limit:'120'}),
    read('director_price_days','day,captured_at,prices',{order:'day.desc',limit:'4'}).catch(()=>[])
  ]);
  return {forecasts,health,past,priceDays};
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
  <details class="dd-decisions" data-area="decisions" hidden>
    <summary>${icon('report')}<b data-text="decisionTitle"></b><span data-text="decisionState"></span></summary>
    <div data-area="decisionBody"></div>
  </details>
  <div class="dd-tabs" role="group" aria-label="Director deportivo">
    <button type="button" data-view="captains">Capitán</button><button type="button" data-view="team">Mi once</button>
    <button type="button" data-view="transfers">Mercado</button>
    <button type="button" data-view="clauses">Cláusulas</button>
    <button type="button" data-view="challenge">Desafío</button>
  </div>
  <section class="mi" data-area="transfers" hidden></section>
  <section class="co-section" data-area="clauses" aria-label="Cláusulas" hidden></section>
  <section class="dc" data-area="challenge" hidden></section>
  <section class="dd-coach" data-area="coach" hidden>
    <div><b id="dd-style-title">Estilo del entrenador</b><span data-text="projection"></span></div>
    <div class="dd-styles" role="group" aria-labelledby="dd-style-title">
      ${styles.map(s=>`<button type="button" data-style="${s.id}" aria-pressed="false">${icon(s.icon)}${s.label}</button>`).join('')}
    </div>
    <div role="status" aria-atomic="true"><span data-text="goal"></span><span data-text="difference"></span></div>
  </section>
  <div data-text="scenario" role="status"></div>
  <div data-area="output"></div>
  <div data-area="tools">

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
    <p>Mercado compara el once y el capitán por jornada con los esquemas observados en la liga. Para las jornadas posteriores combina un 75 % de la previsión actual y un 25 % de las titularidades observadas, con ajustes por rival y localía. Los precios de los libres son orientativos.</p>
    <p>Los goles de LaLiga se comparan por campo con la media de la competición. Sirven para valorar el partido y no se suman como puntos adicionales.</p>
    <p>${participant?'Escribe tu saldo en millones para estudiar fichajes. Los importes solo se usan en esta pantalla y se borran al cerrar el Director.':'El saldo se lee sin IA con las actualizaciones del mercado. Se conserva una sola lectura privada. Actualizar consulta la última disponible. Los cambios manuales, cobros previstos y reservas se borran al cerrar el perfil.'} No se hacen pujas ni cambios en Mister.</p>
  </details></div>`;

export function start(panel,{visit,config,market,points,catalog,verify,readPrivate,readSports,readChallenge,participant,readUpdates,onWeek,initialTab}){
  const {signal}=visit;
  let result,base,mode=initialTab==='clauses'?'clauses':initialTab==='transfers'?'transfers':'captains',loading=false,timer;
  let daily=null,bans=null,reviewData={},reviewTimer,reviewRequest,due=0;
  const statusEnabled=typeof readUpdates==='function';
  let reading=null,venues=null,original;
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
  const clauses=area('clauses');
  const indicator=area('daily');
  const decisions=area('decisions'),body=area('decisionBody');
  let shownReview,shownOriginal;
  function showDecisions(review){
    decisions.hidden=!review;
    message('decisionTitle',review?'Decisiones de la IA':'');
    if(!review){
      shownReview=shownOriginal=null;
      message('decisionState','');
      body.replaceChildren();
      return;
    }
    const viewing=prices.size>0||!review.applied;
    const label=viewing?'Solo consulta':style!=='balanced'?
      (withdrawals(original,review.applied).length?'Exclusiones aplicadas':'Solo consulta'):review.adjusted?review.label:
      changedXI(original,review.applied)?'Once ajustado':'Coincide con el cálculo';
    message('decisionState',label);
    if(shownOriginal===original&&shownReview?.entry===review.entry&&shownReview.at===review.at&&
      !!shownReview.applied===!!review.applied&&shownReview.label===review.label)return;
    const sourcesOpen=body.querySelector('.dd-references')?.open;
    const open=[...body.querySelectorAll('[data-defender][open]')].map(b=>b.dataset.defender);
    body.innerHTML=decisionContent(original,review,{escape,time});
    if(sourcesOpen)body.querySelector('.dd-references')?.setAttribute('open','');
    for(const item of body.querySelectorAll('[data-defender]'))item.open=open.includes(item.dataset.defender);
    shownReview=review;shownOriginal=original;
  }
  function showStatus(waiting=false){
    if(!statusEnabled||signal.aborted)return;
    const now=Date.now(),review=original?dailyReview(original,daily,now):null;
    showDecisions(review);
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
  const viewingPlan=()=>mode==='transfers'&&!transfers.hidden&&!panel.closest('[hidden]')&&
    panel.isConnected&&!document.hidden&&!!refreshPlan?.snapshot?.();
  function resetTransfers(){
    planner?.abort();planner=refreshPlan=null;
    transfers.hidden=true;transfers.replaceChildren();
  }
  async function openTransfers(){
    if(signal.aborted||!result)return;
    if(record.parentElement!==extras)area('price').before(record);
    panel.dataset.mode=mode;
    for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.view===mode));
    challenge.hidden=coachBox.hidden=output.hidden=extras.hidden=find('text="scenario"').hidden=true;
    transfers.hidden=false;
    if(planner){refreshPlan?.();return;}
    const task=planner=new panel.ownerDocument.defaultView.AbortController();
    transfers.textContent='Preparando las opciones de fichaje…';
    try{
      // Rebuild from observed market values if the pitch has hypothetical prices.
      const originalMarket=prices.size?analyze(base):original;
      refreshPlan=marketPanel(transfers,originalMarket,{signal:task.signal,escape,portrait,time,reading,market:archive.capture,packet:archive,rows:archive.rows,
        playerRow:(p,funds)=>row(p,p.free?'free':'deals',funds,venues)});
      watchMarket({config,signal:task.signal,capturedAt:originalMarket.capturedAt,
        active:()=>!loading&&viewingPlan(),update:at=>load(true,at)});
    }catch{
      if(!task.signal.aborted){
        task.abort();planner=null;
        transfers.textContent='No se pudo cargar el simulador. Pulsa Actualizar para reintentar.';
      }
    }
  }
  let session,refreshChallenge,archive,historyRequest,refreshClauses,clauseTimer,clauseWatch,filters;
  async function openClauses(){
    if(!archive||signal.aborted)return;
    panel.dataset.mode=mode;
    for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.view===mode));
    coachBox.hidden=output.hidden=extras.hidden=find('text="scenario"').hidden=true;
    clauses.hidden=false;
    if(refreshClauses){refreshClauses(Date.now());return;}
    const source=archive;
    clauses.textContent='Comparando las cláusulas de tus jugadores clave…';
    try{
      const {mountClauses,clauseFilters}=await import('./clause-section.mjs?v=341');
      if(signal.aborted||source!==archive||mode!=='clauses'||refreshClauses)return;
      const {calendar}=source;
      filters??=clauseFilters();
      let capture=source.capture,latest=source;
      let current=prices.size?analyze(base):original;
      const show=context=>{
        latest=context;
        const {health,priceDays}=context;
        refreshClauses=mountClauses(clauses,current,{
          signal,escape,portrait,time,market:capture,packet:{calendar,health,priceDays}
        },filters);
        refreshClauses(Date.now());
      };
      show(source);
      // Only check public club names while the provisional view is on screen.
      // Keep the visible comparison and all simulations intact during the read.
      const live=()=>!signal.aborted&&archive===source&&Date.now()<current.round.start;
      const visible=()=>live()&&!loading&&mode==='clauses'&&!document.hidden&&
        clauses.isConnected&&!clauses.closest('[hidden]');
      // Refresh the observed market without resetting a transfer plan, a
      // simulated price or any of the other tabs. No private data is requested.
      const offersVisible=()=>visible()&&filters.view==='offers';
      clauseWatch=new AbortController();
      watchMarket({config,signal:clauseWatch.signal,capturedAt:current.capturedAt,active:offersVisible,
        update:async at=>{
          if(at<=current.capturedAt)return;
          const fresh=await market.read(true);
          if(!offersVisible()||!(Date.parse(fresh?.capturedAt)>=at))return;
          if(!await verify())return visit.abort();
          if(!offersVisible())return;
          const next=prepare({...source,market:fresh,participant,round:current.round,now:Date.now(),
            health:latest.health,past:latest.past});
          disciplineFor(next,bans,latest.health);
          current=analyze(next);
          capture=fresh;
          show(latest);
        }});
      const missing=()=>[...current.round.clubs].filter(([,f])=>!f.odds.size).map(([team])=>team);
      function schedule(){
        if(live()&&missing().length)clauseTimer=setTimeout(check,120000);
      }
      async function check(){
        if(!live())return;
        const request=new AbortController();
        const stop=()=>request.abort();
        const timeout=setTimeout(stop,15000);
        signal.addEventListener('abort',stop,{once:true});
        try{
          if(!visible())return;
          const pending=missing();
          const url=new URL(config.url+'/rest/v1/forecast_season_public');
          url.search=new URLSearchParams({select:'team',status:'eq.published',
            'payload->>season':'eq.'+capture.season,'payload->>matchday':'eq.'+current.round.day,limit:'20'});
          const response=await fetch(url,{signal:request.signal,headers:{apikey:config.publishableKey},
            credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
          if(!response.ok||!(await response.json()).some(row=>pending.includes(row.team))||!visible())return;
          const context=await readContext(config,request.signal);
          const now=Date.now(),round=upcoming(context.forecasts,now,calendar);
          if(round?.day!==current.round.day||!pending.some(team=>round.clubs.get(team)?.odds.size)||
            [...current.round.clubs].some(([team,f])=>f.odds.size&&!round.clubs.get(team)?.odds.size))return;
          if(!visible()||request.signal.aborted)return;
          if(!await verify())return visit.abort();
          if(!visible()||request.signal.aborted)return;
          const health=[...context.health,...(bans?.rows||[])];
          const next=prepare({...source,market:capture,participant,round,now,health,past:context.past});
          disciplineFor(next,bans,context.health);
          current=analyze(next);
          show({...context,health});
        }catch{/* A failed check must not clear the last valid estimate. */}
        finally{
          clearTimeout(timeout);signal.removeEventListener('abort',stop);schedule();
        }
      }
      schedule();
    }catch{
      if(!signal.aborted&&source===archive)clauses.textContent='No se pudieron comparar las cláusulas. Pulsa Actualizar para reintentar.';
    }
  }
  const record=area('record'),results=area('results');
  record.addEventListener('toggle',async()=>{
    if(!record.open||!archive||historyRequest)return;
    const request=historyRequest=new AbortController();
    results.textContent='Comprobando resultados…';
    try{
      const {loadHistory,historyView}=await import('./history.mjs?v=313');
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
    session=null;refreshChallenge=null;archive=null;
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
    coachBox.hidden=output.hidden=extras.hidden=find('text="scenario"').hidden=true;
    challenge.hidden=false;
    challenge.after(record);
    if(session){void refreshChallenge?.();return;}
    const task=session=new AbortController();
    const options=archive;
    challenge.innerHTML='<small role="status">Cargando el desafío…</small>';
    try{
      const ui=await import('./challenge.mjs?v=340');
      if(!task.signal.aborted){
        const refresh=await ui.mount(challenge,{signal:task.signal,config,participant,verify,readChallenge,escape,portrait,points,...options});
        if(!task.signal.aborted)refreshChallenge=refresh;
      }
    }catch{
      if(!task.signal.aborted){
        task.abort();session=null;
        challenge.textContent='No se pudo verificar el historial. Pulsa Actualizar para reintentar.';
      }
    }
  }
  const coachBox=area('coach');
  const styleButtons=coachBox.querySelectorAll('[data-style]');
  function showStyle(reference,from){
    const available=coachAvailable(reference);
    const current=result.style||'balanced';
    coachBox.querySelector('#dd-style-title').textContent=mode==='team'?'Pizarra viva':'Estilo del entrenador';
    for(const b of styleButtons){
      b.disabled=!available&&b.dataset.style!=='balanced';
      b.setAttribute('aria-pressed',String(b.dataset.style===current));
    }
    const plan=result.xi||result.draft,previous=from?.plan||reference.xi||reference.draft;
    message('projection',plan?(result.xi?'XI':'Subtotal')+' · '+num(plan.total)+' pts':'');
    message('goal',available?styles.find(s=>s.id===current).goal:'Faltan datos de riesgo para comparar estilos.');
    let change='';
    if(plan&&previous&&(from||result.style)){
      const baseline=from?styles.find(s=>s.id===from.style).label:'Equilibrado';
      const incoming=plan.lineup.filter(p=>!previous.lineup.some(q=>q.id===p.id));
      const outgoing=previous.lineup.filter(p=>!plan.lineup.some(q=>q.id===p.id));
      const parts=[];
      if(incoming.length===1&&outgoing.length===1)parts.push('Entra '+incoming[0].name+' por '+outgoing[0].name);
      else if(from){
        if(outgoing.length)parts.push((outgoing.length===1?'Sale ':'Salen ')+outgoing.map(p=>p.name).join(', '));
        if(incoming.length)parts.push((incoming.length===1?'Entra ':'Entran ')+incoming.map(p=>p.name).join(', '));
      }else if(incoming.length)parts.push(incoming.length+' cambios en el once');
      if(incoming.length===1&&plan.captain===incoming[0])parts[0]+=' y toma el brazalete';
      else if(plan.captain?.id!==previous.captain?.id)parts.push(plan.captain?'Brazalete para '+plan.captain.name:'Sin capitán');
      const delta=plan.total-previous.total;
      if(Math.abs(delta)>=.05)parts.push(added(delta)+' pts'+(from?'':' frente a Equilibrado'));
      change=parts.length?(from?'Desde '+baseline+' · ':'')+parts.join(' · ')+'.':'Misma elección que en '+baseline+'.';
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
  function render(from){
    if(signal.aborted)return;
    showStatus();
    clauses.hidden=mode!=='clauses';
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
    if(mode==='clauses'){
      if(Date.now()>=result.round.start){void load(true);return;}
      void openClauses();
      return;
    }
    output.hidden=extras.hidden=find('text="scenario"').hidden=false;
    const {round,own}=original;
    const now=Date.now();
    if(now>=round.start){void load(true);return;}
    if(venues&&now>=venues.at+7*24*hour)venues=null;
    area('price').hidden=false;
    for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.view===mode));
    const simulated=own.filter(p=>p.price!==p.value);
    message('scenario',simulated.length?'Simulación · '+simulated.map(p=>p.name+' '+millions(p.price)+' '+mult(p)).join(' · '):'');
    const report=dailyReview(original,daily,now);
    // All styles honor current withdrawals. Only balanced takes the exact
    // recommendation. The other styles choose their own XI and captain.
    const useDaily=report?.applied&&!simulated.length&&
      (style==='balanced'||withdrawals(original,report.applied).length>0);
    const reference=useDaily?report.applied:original;
    result=coach(reference,style,original);
    coachBox.hidden=false;
    showStyle(reference,from);
    const {xi,draft,captains}=result;
    const plan=xi||draft;
    if(captains.length<2)duel=false;
    panel.dataset.mode=duel?'duel':mode;
    const leader=plan?plan.captain:captains[0];
    const totalKnown=own.filter(p=>p.probability!==null).length;
    const unlisted=own.filter(p=>p.unlistedBy).length;
    const provisional=totalKnown!==own.length;
    const warning=now-result.capturedAt>86400000?'Precios de hace más de 24 h. Actualiza antes de decidir.':'';
    let html=warning?'<p class="dd-alert">'+warning+'</p>':'';
    if(!warning&&!simulated.length&&leader&&xi){
      const forecast=pricesFor({...original,players:own},{priceDays:archive?.priceDays,calendar:archive?.calendar,now});
      const roster=own.filter(p=>!result.withdrawn?.includes(p.id));
      const changes=roster.filter(p=>p.eligible&&forecast.get(p.id)?.price?.day===round.day);
      const possible=changes.length?bestXI(roster.map(p=>changes.includes(p)?reprice(p,forecast.get(p.id).price.value):p),result.shapes)?.captain:null;
      for(const p of changes){
        if(p.id!==leader.id&&p.id!==possible?.id)continue;
        const change=forecast.get(p.id).price;
        html+='<p class="dd-alert"><b>'+escape(p.name)+' · '+mult(p)+' → '+mult({mult:change.to})+' posible</b> · A '+euro(change.gap)+
          ' del cambio. Si se cumple la tendencia, el cálculo por puntos da el brazalete a '+escape(possible?.name||leader.name)+
          '. Confirma el valor al inicio de la J'+round.day+' ('+time(round.start)+' Miami).</p>';
      }
      const watch=forecast.get(leader.id)?.watch;
      if(watch)html+='<p class="dd-alert"><b>'+escape(leader.name)+'</b> · A '+euro(watch.gap)+' de pasar a '+mult({mult:watch.to})+
        '. Sin tendencia clara. Revisa el valor antes de que empiece la J'+round.day+'.</p>';
    }
    for(const p of own.filter(p=>p.status==='suspended')){
      const reason=bans?.rows.find(x=>x.team===p.team&&x.player_id===p.person?.id)?.reason;
      html+='<p class="dd-alert"><b>'+escape(p.name)+' · Sancionado</b> · J'+round.day+(reason?' · '+escape(reason):'')+'</p>';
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
      '. Revisa Mercado.</p>';
    if(!result.scoredAt)html+='<p class="dd-alert">Sin fichas privadas de Mister. Cálculo anterior con los onces publicados, ponderado por la probabilidad de ser titular.</p>';
    else if(result.scoredAt+7*86400000<now)html+='<p class="dd-alert">La última lectura de puntos tiene más de una semana. Comprueba si hay resultados nuevos.</p>';
    if(mode==='team'){
      const discipline=readUpdates?disciplineAdvice(result,bans,escape):'';
      const bench=own.filter(p=>!plan?.lineup.includes(p));
      const benchRows=bench.map(p=>row(p,mode,null,venues,result.withdrawn?.includes(p.id))).join('');
      if(plan){
        html+='<div class="dd-layout">'+pitch(result,{escape,portrait,state})+'<div class="dd-side">'+
          pitchAdvice(plan.captain,captains.find(p=>p!==plan.captain),useDaily,escape,result.style)+
          disclosure('chart','Análisis del once','<div class="dd-staff" role="status">Calculando escenarios…</div>')+
          discipline+(bench.length?disclosure('shirt','Banquillo',benchRows,bench.length===1?'1 jugador':bench.length+' jugadores'):'')+
          compareLink(captains.length)+'</div></div>';
      }else html+='<p class="dd-alert">Faltan datos para completar un once en los esquemas de la liga.</p><h4>Plantilla</h4>'+discipline+benchRows;
    }else{
      if(leader){
        const alt=captains.find(p=>p!==leader);
        const pair=pairFor(captains,leader,duelIds);
        const advice=useDaily||result.style?explain([['El partido',matchup(leader,venues)],['Titularidad',availability(leader)]]):
          explain(captainAdvice(leader,alt,venues));
        const risk=comparison(result,escape);
        html+='<div class="dd-layout"><div class="dd-primary">';
        if(duel){
          duelIds=pair.map(p=>p.id);
          html+=duelView(result,leader,pair,{escape,portrait});
        }else html+=captainCard(leader,alt,xi&&leader.probability!==null,useDaily,{escape,portrait,match},result.style);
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
    if(from&&plan)animatePitch(output,from,result);
    const box=output.querySelector('.dd-staff');
    if(box){
      const current=result,forecasts=archive.forecasts;
      const dropped=current.withdrawn||[];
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
    const now=Date.now(),next=[result.round.cutoff,result.round.start,result.scoredAt+7*86400000,result.capturedAt+86400000,reading?.at+12*hour,venues?.at+7*24*hour].filter(t=>t>now);
    if(next.length)timer=setTimeout(()=>{render();if(result)arm();},Math.min(2147483647,Math.min(...next)-now+50));
  }
  function clearForLoad(){
    resetChallenge();resetTransfers();
    clearTimeout(clauseTimer);clauseWatch?.abort();
    refreshClauses=null;clauses.hidden=true;clauses.replaceChildren();
    result=original=null;
    reviewRequest?.abort();reviewRequest=null;
    reviewData={};daily=null;
    showStatus(true);
    delete panel.dataset.mode;
    onWeek?.('');
    area('sources').replaceChildren();
    clearTimeout(timer);
    message('week','Actualizando…');message('source','');message('scenario','');
    coachBox.hidden=area('price').hidden=tabs.hidden=true;
    panel.append(extras);
    output.replaceChildren();
  }
  async function load(force=false,publishedAt){
    if(loading||signal.aborted)return;
    loading=true;
    // Keep a calculated plan visible until its replacement has passed validation.
    // An untouched form still resets to the latest verified balance as before.
    let holding=force&&mode==='transfers'&&!!refreshPlan?.snapshot?.();
    if(!holding)clearForLoad();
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
      if(holding&&(mode!=='transfers'||publishedAt&&!viewingPlan()))return;
      if(publishedAt&&!(Date.parse(capture?.capturedAt)>=publishedAt))throw Error('pending_market');
      const now=Date.now(),round=upcoming(context.forecasts,now,facts?.calendar);
      if(holding&&!round&&now<result.round.start)throw Error('pending_calendar');
      const nextBans=updates&&round?activeBans(updates.bans,round.day,now):null;
      const nextBase=round&&prepare({round,now,market:capture,participant,scoring:facts?.scoring,calendar:facts?.calendar,model:points.snapshot().model,catalog:catalog(),rows,health:[...context.health,...(nextBans?.rows||[])],past:context.past});
      if(round&&participant&&(!nextBase.scoredAt||!verify()))throw Error('league_input_unavailable');
      if(nextBase)disciplineFor(nextBase,nextBans,context.health);
      const nextResult=round&&analyze(nextBase);
      if(round&&!nextResult.own.length)throw Error('no_roster');
      const savedPlan=holding&&refreshPlan?.snapshot?.();
      if(holding){
        if(!savedPlan)return;
        clearForLoad();
        holding=false;
      }
      archive={capture,rows,health:[...context.health,...(nextBans?.rows||[])],priceDays:context.priceDays,forecasts:context.forecasts,past:context.past,calendar:facts?.calendar,scoring:facts?.scoring,catalog:catalog(),model:points.snapshot().model};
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
      bans=nextBans;
      daily=updates?.daily;
      base=nextBase;
      prices.clear();
      original=result=nextResult;
      if(styleDay!==round.day){
        styleDay=round.day;
        style='balanced';
        duelIds=[];
        try{
          const saved=panel.ownerDocument.defaultView.localStorage.getItem(styleKey);
          style=styles.find(s=>saved===styleDay+':'+s.id)?.id||'balanced';
        }catch{} // A blocked storage API still allows in-memory switching.
      }
      reading=participant?null:balanceReading(facts,result.capturedAt,now);
      venues=venueContext(facts,now);
      field('player').innerHTML=result.own.map(p=>'<option value="'+escape(p.id)+'">'+escape(p.name)+'</option>').join('');
      priceInput();
      tabs.hidden=false;
      const week='J'+round.day+' · '+time(round.start)+' Miami';
      onWeek?.(week);
      message('week',onWeek?participant?.name||'Privado':week);
      message('source','Mercado del '+time(result.capturedAt)+' · '+result.own.length+' jugadores'+(result.scoredAt?' · Puntos de Mister del '+time(result.scoredAt):''));
      render();arm();
      if(savedPlan)refreshPlan?.restore?.(savedPlan);
    }catch{
      if(holding){
        const status=transfers.querySelector('[data-mi=status]');
        if(!signal.aborted&&status)status.textContent='No se pudo actualizar. Sigues viendo la captura anterior. Comprueba los precios antes de fichar.';
        return;
      }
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
    if(!result||challenge.contains(button)||transfers.contains(button)||clauses.contains(button))return;
    if(Date.now()>=result.round.start){void load(true);return;}
    if(button.dataset.style){
      const next=button.dataset.style;
      if(button.disabled||next===style||!styles.some(s=>s.id===next))return;
      const from=mode==='team'?capturePitch(output,result):null;
      style=next;
      duelIds=[];
      try{panel.ownerDocument.defaultView.localStorage.setItem(styleKey,styleDay+':'+style);}catch{}
      render(from);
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
    if(view){mode=view;duel=false;duelIds=[];}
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
  signal.addEventListener('abort',()=>{clearTimeout(timer);clearTimeout(clauseTimer);clauseWatch?.abort();clearTimeout(reviewTimer);reviewRequest?.abort();resetChallenge();resetTransfers();original=result=base=reading=venues=null;prices.clear();panel.replaceChildren();},{once:true});
  void load();
  return checkReview;
}
