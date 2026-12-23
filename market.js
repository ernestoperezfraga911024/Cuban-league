/* One lazy, read-only capture powers Mercado and every Equipo actual panel. */
(()=>{
 'use strict';
 const core=window.CubanLeagueMarketCore,section=document.getElementById('market'),host=document.getElementById('marketBody');
 if(!core||!section||!host)return;
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const moneyFormat=new Intl.NumberFormat('es-ES',{maximumFractionDigits:0});
 const millionFormats={1:new Intl.NumberFormat('es-ES',{minimumFractionDigits:1,maximumFractionDigits:1}),2:new Intl.NumberFormat('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})};
 const money=n=>n===null?'—':moneyFormat.format(n)+' €';
 const date=s=>new Intl.DateTimeFormat('es-ES',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'America/New_York'}).format(new Date(s));
 const clauseDate=s=>`${Number(s.slice(8,10))} ${['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'][Number(s.slice(5,7))-1]}`;
 const names={PT:'Porteros',DF:'Defensas',MC:'Centrocampistas',DL:'Delanteros'};
 const state={view:'players',historyView:'ranking',participant:null,player:null,search:'',owner:'all',position:'all',sort:'value',metric:'made',limit:40,eventLimit:20,pendingOnly:false,info:false};
 let cached=null,cachedAt=0,pending=null,active=false,sequence=0;
 let performanceParticipant=null,performanceOperation=null;
 const activityState={view:'bars',metric:'count',participant:'all',direction:'all',anchor:null,selected:null,limit:10};
 const activityCaptures=new WeakMap();
 const activityWeekdays=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
 const activityLabel=(day,options)=>new Intl.DateTimeFormat('es-ES',{...options,timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
 const activityShortMoney=n=>n>=1000000?millionFormats[1].format(n/1000000)+' M€':n>=1000?averageFormat.format(n/1000)+' mil €':money(n);
 const teamRequests=new WeakMap(),rivalCaptures=new WeakMap();
 const pointStore=window.CubanLeaguePlayerPoints?.store;
 const pointFormat=new Intl.NumberFormat('es-ES',{maximumFractionDigits:0});
 const averageFormat=new Intl.NumberFormat('es-ES',{maximumFractionDigits:2});
 function pointsContent(id){
  const snapshot=pointStore?.snapshot(),model=snapshot?.model;
  if(!model)return {number:snapshot?.status==='error'?'—':'…',label:snapshot?.status==='error'?'Puntos no disponibles':'Consultando puntos',detail:''};
  const player=model.playersByMisterId.get(String(id));
  if(!player)return {number:'—',label:'Sin puntos registrados',detail:''};
  if(player.points===null)return {number:'—',label:'Puntos pendientes de verificar',detail:''};
  const n=player.matchdays.length,bonus=player.captainBonus;
  const number=pointFormat.format(player.points),detail=`${n} ${n===1?'jornada':'jornadas'}${bonus===null?' · Bonus pendiente':''}${player.provisional?' · Provisional':''}`;
  const captain=bonus?`${bonus>0?'+':''}${pointFormat.format(bonus)}`:'';
  return {number,label:`${number} puntos en liga. ${captain?`Bonus de capitán ${captain}. `:''}${detail}`,detail,captain,negativeBonus:bonus<0};
 }
 function playerPoints(id){const p=pointsContent(id);return `<span class="market-player-points" data-player-points="${escape(id)}" role="img" aria-label="${escape(p.label)}" title="${escape(p.label)}">${escape(p.number)}</span>`;}
 function pointsDetailContent(p){return `${p.captain?`<span class="market-captain-bonus${p.negativeBonus?' is-negative':''}" aria-label="Bonus de capitán: ${escape(p.captain)} puntos">Capitán <b>${escape(p.captain)}</b></span>`:''}${p.detail?`<small class="market-player-points-detail">${escape(p.detail)}</small>`:''}`;}
 function playerPointsDetail(id){return `<div data-player-points-detail="${escape(id)}">${pointsDetailContent(pointsContent(id))}</div>`;}
 function refreshPoints(){
  document.querySelectorAll('[data-player-points]').forEach(el=>{const p=pointsContent(el.dataset.playerPoints);el.textContent=p.number;el.setAttribute('aria-label',p.label);el.title=p.label;});
  document.querySelectorAll('[data-player-points-detail]').forEach(el=>{el.innerHTML=pointsDetailContent(pointsContent(el.dataset.playerPointsDetail));});
  refreshOwnerDetails();
  refreshPerformance();
  document.querySelectorAll('[data-player-points-note]').forEach(el=>{
   const partial=pointStore?.snapshot().model?.partial;
   el.textContent='Puntos de los XI publicados en Cuban League. El bonus de capitán va separado.'+(partial?' Hay jornadas con datos incompletos.':'');
  });
 }
 function refreshOwnerDetails(){const panel=document.getElementById('marketPlayerOwners'+state.player);if(panel&&cached)panel.innerHTML=ownerDetails(cached,state.player);}
 function loadPoints(force=false){if(pointStore)void pointStore.readRows({force}).catch(()=>{});}
 const pointsNote=()=>'<p class="market-points-note" data-player-points-note>Puntos de los XI publicados en Cuban League. El bonus de capitán va separado.</p>';
 pointStore?.subscribe(refreshPoints);
 async function read(force=false){
  if(pending)return pending;
  if(!force&&cached&&Date.now()-cachedAt<120000)return cached;
  pending=(async()=>{
   const c=window.CUBAN_LEAGUE_SUPABASE;if(!c?.url||!c.publishableKey)throw Error('unavailable');
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
   try{
    const url=new URL(c.url+'/rest/v1/mister_market_public');
    url.search=new URLSearchParams({league_id:'eq.649733',season:'eq.2026-27',select:'payload',limit:'1'});
    const response=await fetch(url,{headers:{apikey:c.publishableKey},cache:'no-store',signal:controller.signal});
    if(!response.ok)throw Error('unavailable');
    const rows=await response.json();if(!Array.isArray(rows)||rows.length>1)throw Error('invalid_response');
    cached=rows.length?core.validate(rows[0].payload):null;cachedAt=Date.now();return cached;
   }catch(error){cached=null;cachedAt=0;throw error;}
   finally{clearTimeout(timer);}
  })();
  try{return await pending;}finally{pending=null;}
 }
 const icon=name=>`<svg class="market-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${({search:'<circle cx="10.8" cy="10.8" r="7.3"/><path d="m16 16 5 5"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>'})[name]}</svg>`;
 function price(n,digits=2,sign=''){
  if(n===null)return '<span class="market-price-empty">—</span>';
  const label=sign+(n>=1000000?millionFormats[digits].format(n/1000000)+' M €':money(n)),exact=sign+money(n);
  return `<details class="market-price"><summary aria-label="${escape(exact)}. Ver importe exacto" title="${escape(exact)}">${escape(label)}</summary><span class="market-price-exact">${escape(exact)}</span></details>`;
 }
 function isWithdrawn(m){
  return typeof DATA!=='undefined' && DATA?.withdrawal?.misterId===m.id;
 }
 function participantPhoto(m){
  // Reuse the catalog already loaded by app.js, matched by stable participant ID.
  const participant=typeof DATA!=='undefined'?(DATA?.marketParticipants||DATA?.participants)?.find(p=>p.id===m.participantId):null;
  const shield=participant?.shield;
  if(typeof shield==='string'&&/^[\w/-]+\.(?:png|jpe?g|webp|svg)$/i.test(shield))return `<img class="market-participant-logo" src="${escape(shield)}" width="46" height="46" alt="" loading="lazy" decoding="async">`;
  return `<span class="market-participant-fallback" aria-hidden="true">${escape(m.name.slice(0,2).toUpperCase())}</span>`;
 }
 function photo(p){return p.photo?`<img src="${escape(p.photo)}" width="46" height="50" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:'<span class="market-avatar" aria-hidden="true">⚽</span>';}
 function stamp(p){return `<p class="market-updated">Captura del ${escape(date(p.capturedAt))} · hora de Miami</p>${Date.now()-Date.parse(p.capturedAt)>86400000?'<p class="market-notice">Esta captura tiene más de 24 horas. Los valores y propietarios pueden haber cambiado.</p>':''}`;}
 // Public market only. The profile squad still uses the original three columns.
 const wide=window.matchMedia?.('(min-width: 1050px)');
 // Mister publishes the current club name, even for players missing from the catalog.
 const clubAliases=new Map([
  ['fc-barcelona',['Barcelona']],['atletico-madrid',['Atlético','Atlético Madrid']],
  ['real-betis',['Betis']],['celta-vigo',['Celta','Celta de Vigo']],
  ['deportivo-la-coruna',['Deportivo da Coruña','Deportivo de La Coruña','Deportivo']],
  ['racing-santander',['Racing de Santander','Racing']],['athletic-club',['Athletic']],['rayo-vallecano',['Rayo']]
 ]);
 const crests=new Map();
 const clubKey=name=>window.CubanLeaguePlayerCatalog.fold(name);
 function crestImage(club){
  const src=crests.get(clubKey(club));
  return src?`<img class="st-club" src="${escape(src)}" alt="" width="18" height="18">`:'';
 }
 function indexClubs(catalog){
  if(!catalog)return;
  for(const club of catalog.clubs){
   for(const name of [club.id,club.name,...(clubAliases.get(club.id)||[])])crests.set(clubKey(name),club.crest);
  }
  // Keep searches, focus and open details intact when Mercado loads first.
  section.querySelectorAll('[data-pending-club]').forEach(el=>{
   el.insertAdjacentHTML('beforeend',crestImage(el.dataset.pendingClub));
   delete el.dataset.pendingClub;
  });
 }
 if(typeof PLAYER_CATALOG!=='undefined'&&PLAYER_CATALOG)indexClubs(PLAYER_CATALOG);
 else if(typeof PLAYER_CATALOG_PROMISE!=='undefined')PLAYER_CATALOG_PROMISE.then(indexClubs);
 function publicPhoto(x){
  const pending=crests.size?'':` data-pending-club="${escape(x.club)}"`;
  return `<span class="market-player-visual"${pending}>${photo(x)}${pending?'':crestImage(x.club)}</span>`;
 }
 function marketRows(p,players){
  const owners=new Map(p.managers.map(m=>[m.id,m]));
  return `<div class="market-table-wrap"><table class="market-table">
   <thead><tr><th scope="col">Futbolista</th><th class="st-owner" scope="col">Propietario</th>
   <th scope="col">PTS</th><th scope="col">Valor €</th><th scope="col">Cláusula €</th></tr></thead>
   <tbody>${players.map(x=>{
    const owner=owners.get(x.ownerId),withdrawn=owner&&isWithdrawn(owner);
    const name=withdrawn?'Equipo retirado':escape(owner?.name||'Libre');
    const open=state.player===x.id;
    return `<tr data-market-player-row="${x.id}" class="${open?'is-expanded':''}">
     <th scope="row"><div class="market-player">${publicPhoto(x)}<div>
      <button type="button" class="market-player-toggle" data-market-player="${x.id}" aria-expanded="${open}" aria-controls="marketPlayerOwners${x.id}" aria-label="Dueños y rendimiento de ${escape(x.name)}"><strong>${escape(x.name)}</strong><span aria-hidden="true">⌄</span></button>
      <span>${escape(x.position)} · ${escape(x.club)}</span><span class="market-owner${owner?'':' is-free'}">${name}</span>
     </div></div></th>
     <td class="st-owner">${owner&&!withdrawn?participantPhoto(owner):''}${name}</td>
     <td>${playerPoints(x.id)}</td>
     ${[x.value,x.clause].map(n=>`<td><span class="st-full">${escape(money(n))}</span>${price(n)}</td>`).join('')}
    </tr>${open&&!wide?.matches?ownerDetailRow(p,x.id):''}`;
   }).join('')}</tbody></table></div>`;
 }
 function rows(p,players,showOwner=true,compact=false,expandable=false){
  if(expandable)return marketRows(p,players);
  const owners=new Map(p.managers.map(m=>[m.id,isWithdrawn(m)?'Equipo retirado':m.name]));
  return `<div class="market-table-wrap"><table class="market-table"><thead><tr><th scope="col">Futbolista</th><th scope="col">Valor</th><th scope="col">Cláusula</th></tr></thead><tbody>${players.map(x=>`<tr><th scope="row"><div class="market-player"><span class="market-player-visual">${photo(x)}${playerPoints(x.id)}</span><div><strong>${escape(x.name)}</strong><span>${showOwner?escape(x.position)+' · ':''}${escape(x.club)}</span>${showOwner?`<span class="market-owner${x.ownerId===null?' is-free':''}">${escape(owners.get(x.ownerId)||'Libre')}</span>`:''}${playerPointsDetail(x.id)}</div></div></th><td>${compact?price(x.value):escape(money(x.value))}</td><td>${compact?price(x.clause):escape(money(x.clause))}</td></tr>`).join('')}</tbody></table></div>`;
 }
 function ownerDetails(p,id){
  const snapshot=pointStore?.snapshot(),model=snapshot?.model,player=p.players.find(x=>x.id===id);
  const owners=core.playerOwners(p,id,model?.playersByMisterId.get(id));
  const score=(n)=>model?(n===null?'—':pointFormat.format(n)):'—';
  return `<div class="market-owners-heading"><h4>Dueños y rendimiento</h4>${player?.ownerId===null?'<span>Actualmente libre</span>':''}</div><p class="market-owners-help">Puntos y media con bonus de capitán. Jornadas en su XI.</p>${!model?`<p class="market-owners-status" role="status">${snapshot?.status==='error'?'No se pudieron cargar las estadísticas. Pulsa Actualizar para reintentar.':'Consultando puntos por dueño…'}</p>`:''}${owners.length?`<div class="market-owners-labels" aria-hidden="true"><span>Dueño</span><span>Pts</span><span>J</span><span>Media</span></div><ul class="market-owners-list">${owners.map(owner=>`<li data-player-owner="${owner.id}"><div class="market-owner-identity">${participantPhoto(owner)}<div><strong>${escape(owner.name)}</strong>${owner.current?'<span class="market-owner-current">Actual</span>':''}${model&&!owner.matchdays.length?'<small>Sin XI publicados</small>':''}${owner.provisional?'<small>Provisional</small>':''}</div></div><span class="market-owner-stat" aria-label="Puntos con bonus: ${score(owner.points)}">${score(owner.points)}</span><span class="market-owner-stat" aria-label="Jornadas alineado: ${model?owner.matchdays.length:'no disponibles'}">${model?owner.matchdays.length:'—'}</span><span class="market-owner-stat market-owner-average" aria-label="Media con bonus: ${model&&owner.average!==null?averageFormat.format(owner.average):'no disponible'}">${model&&owner.average!==null?averageFormat.format(owner.average):'—'}</span>${owner.lastMovement?`<small class="market-owner-movement">Último movimiento: <time datetime="${owner.lastMovement}">${owner.lastMovement.split('-').reverse().join('/')}</time></small>`:''}</li>`).join('')}</ul>`:'<p class="market-empty">Todavía no hay dueños registrados.</p>'}<p class="market-owners-footnote">Según movimientos y XI publicados. Puede faltar historial anterior.${model?.partial?' Hay jornadas con datos incompletos.':''}</p>`;
 }
 function detailContent(p,id){
  const x=p.players.find(row=>row.id===id);
  return `<div class="st-focus">
   <button type="button" data-market-close="${id}" aria-label="Cerrar detalle">×</button>
   ${publicPhoto(x)}<strong>${escape(x.name)}</strong><span>${escape(x.position)} · ${escape(x.club)}</span>
   <div>${playerPoints(id)} puntos base ${playerPointsDetail(id)}</div>
  </div><div id="marketPlayerOwners${id}" class="market-player-owners" role="region" aria-label="Dueños y rendimiento de ${escape(x.name)}">${ownerDetails(p,id)}</div>`;
 }
 function ownerDetailRow(p,id){return `<tr class="market-player-detail-row"><td colspan="5">${detailContent(p,id)}</td></tr>`;}
 function sidebar(){
  section.querySelector('.st-market-detail')?.remove();
  if(!wide?.matches||!state.player||!section.querySelector('[data-market-player-row].is-expanded'))return;
  document.getElementById('marketResults').insertAdjacentHTML('beforeend',`<aside class="st-market-detail">${detailContent(cached,state.player)}</aside>`);
 }
 wide?.addEventListener?.('change',()=>{if(active&&state.view==='players'&&state.player)playerResults();});
 function togglePlayer(id){
  const next=state.player===id?null:id;
  section.querySelectorAll('.market-player-detail-row').forEach(row=>row.remove());
  section.querySelectorAll('[data-market-player-row]').forEach(row=>{
   const open=row.dataset.marketPlayerRow===next;row.classList.toggle('is-expanded',open);
   row.querySelector('[data-market-player]').setAttribute('aria-expanded',String(open));
   if(open&&!wide?.matches)row.insertAdjacentHTML('afterend',ownerDetailRow(cached,next));
  });
  state.player=next;sidebar();
 }
 function playerResults(){
  const target=document.getElementById('marketResults');if(!target||!cached)return;
  const players=core.select(cached,state);
  target.innerHTML=`<p class="market-result-count" role="status">${players.length} ${players.length===1?'futbolista':'futbolistas'}</p>${pointsNote()}${players.length?rows(cached,players.slice(0,state.limit),true,true,true):'<p class="market-empty">No hay futbolistas con estos filtros.</p>'}${players.length>state.limit?`<button type="button" class="market-more" data-market-action="more">Ver más <span aria-hidden="true">›</span><small>${Math.min(state.limit,players.length)} de ${players.length}</small></button>`:''}`;
  sidebar();refreshPoints();
 }
 function playerView(p){
  return `<div class="market-filters"><label class="market-search"><span class="market-sr-only">Buscar por nombre, club o participante</span>${icon('search')}<input id="marketSearch" type="search" placeholder="Buscar futbolista, club o participante" value="${escape(state.search)}" autocomplete="off"></label><label>Propietario<select id="marketOwner"><option value="all">Todos</option><option value="free">Libres</option>${p.managers.filter(m=>!isWithdrawn(m)).sort((a,b)=>a.name.localeCompare(b.name,'es')).map(m=>`<option value="${m.id}">${escape(m.name)}</option>`).join('')}</select></label><label>Ordenar por<select id="marketSort"><option value="value">Mayor valor</option><option value="clause">Mayor cláusula</option><option value="name">Nombre</option></select></label></div><div class="market-positions" role="group" aria-label="Filtrar por posición">${[['all','Todos'],...core.positions.map(pos=>[pos,pos])].map(([id,label])=>`<button type="button" data-market-position="${id}" aria-pressed="${state.position===id}">${label}</button>`).join('')}</div><div id="marketResults"></div>`;
 }
 function rivalRows(p){
  if(!rivalCaptures.has(p))rivalCaptures.set(p,core.clauseRivals(p));
  return rivalCaptures.get(p);
 }
 function detectionLabel(e){
  if(!e.detectedOn)return '';
  const day=e.detectedOn.split('-').reverse().join('/');
  return e.initialImport?'Importado el '+day+' · fecha pendiente':'Detectado el '+day+' · provisional';
 }
 function pendingDate(e){
  return e.detectedOn?`<span class="market-detection">${escape(detectionLabel(e))}</span>`:'<span class="market-no-date">Fecha no disponible</span>';
 }
 function rivalDetails(p,target){
  if(!target.top.length)return '<p class="market-empty">Sin clausulazos recibidos en el historial registrado.</p>';
  const players=new Map(p.players.map(player=>[player.id,player]));
  return `<ul class="market-rivals">${target.top.map(rival=>`<li class="market-rival"><details><summary class="market-rival-heading">${participantPhoto(rival)}<strong>${escape(rival.name)}</strong><span>${rival.count} ${rival.count===1?'clausulazo':'clausulazos'}</span></summary><ul class="market-rival-players" aria-label="Futbolistas que ${escape(rival.name)} le fichó a ${escape(target.name)}">${rival.events.map(event=>`<li><div><strong>${escape(players.get(event.playerId).name)}</strong>${event.date?`<time datetime="${event.date}" title="${event.date.split('-').reverse().join('/')}" aria-label="${event.date.split('-').reverse().join('/')}">${clauseDate(event.date)}</time>`:pendingDate(event)}</div><div class="market-rival-price">${price(event.amount)}</div></li>`).join('')}</ul></details></li>`).join('')}</ul>`;
 }
 function participantDetails(p,id){
  const target=rivalRows(p).find(row=>row.id===id);
  return target?rivalDetails(p,target):'';
 }
 function toggleParticipant(id){
  const next=state.participant===id?null:id;
  section.querySelectorAll('[data-market-row]').forEach(row=>{
   const open=row.dataset.marketRow===next,body=row.querySelector('.market-ranking-detail');
   row.classList.toggle('is-expanded',open);
   row.querySelector('[data-market-participant]').setAttribute('aria-expanded',String(open));
   body.hidden=!open;
   if(open&&!body.childElementCount)body.innerHTML=participantDetails(cached,next);
  });
  state.participant=next;
 }
 function expensiveHistory(p){
  const events=core.topClauses(p),players=new Map(p.players.map(player=>[player.id,player])),managers=new Map(p.managers.map(manager=>[manager.id,manager]));
  const party=(label,manager)=>`<div><span>${label}</span>${participantPhoto(manager)}<strong>${escape(manager.name)}</strong></div>`;
  return `<div class="market-rivals-intro"><h4>Top 10 operaciones más caras</h4><p>Los mayores importes pagados por cláusula en el historial registrado. Los empates comparten puesto.</p></div>${events.length?`<ol class="market-expensive" aria-label="Operaciones de mayor importe">${events.map(event=>`<li><span class="market-rank" aria-label="Puesto ${event.rank}">${event.rank}</span><div class="market-expensive-main"><div class="market-expensive-heading"><div class="market-event-player">${photo(players.get(event.playerId))}<div><strong>${escape(players.get(event.playerId).name)}</strong>${event.date?`<time datetime="${event.date}">${event.date.split('-').reverse().join('/')}</time>`:pendingDate(event)}</div></div><div class="market-expensive-amount">${price(event.amount)}</div></div><div class="market-expensive-parties">${party('Pagó',managers.get(event.to))}${party('Cobró',managers.get(event.from))}</div></div></li>`).join('')}</ol>`:'<p class="market-empty">Todavía no hay clausulazos registrados.</p>'}`;
 }
 let performanceCache=null;
 const incomeSources=new WeakMap();
 function incomeSource(model){
  if(!model)return null;
  if(!incomeSources.has(model))incomeSources.set(model,{days:new Map(),revision:0,started:false,loading:false,failed:0});
  return incomeSources.get(model);
 }
 async function loadIncomeSources(){
  const model=pointStore?.snapshot().model,source=incomeSource(model),c=window.CUBAN_LEAGUE_SUPABASE;
  if(!source||source.started||!c?.url||!c?.publishableKey)return;
  source.started=true;source.loading=true;
  const days=[...(model.matchdays||[])];let cursor=0;
  // One request per published round, shared by every participant and operation.
  // Bounded concurrency; a failed XI never removes points or goals already known.
  await Promise.all([0,1,2].map(async()=>{
   while(cursor<days.length){
    const day=days[cursor++],controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    try{
     const response=await fetch(c.url.replace(/\/$/,'')+'/rest/v1/rpc/get_published_official_xi',{
      method:'POST',cache:'no-store',signal:controller.signal,
      headers:{apikey:c.publishableKey,'Content-Type':'application/json'},
      body:JSON.stringify({p_season:model.season,p_matchday:day})});
     if(!response.ok)throw Error('xi_unavailable');
     const players=await response.json(),ids=core.officialXiIds(players);
     if(players!==null&&!ids)throw Error('xi_invalid');
     source.days.set(day,ids);
    }catch{source.failed++;}finally{clearTimeout(timer);}
   }
  }));
  source.loading=false;source.revision++;
  if(pointStore?.snapshot().model===model)refreshPerformance();
 }
 function performanceRows(p){
  const model=pointStore?.snapshot().model,source=incomeSource(model),revision=source?.revision||0;
  if(performanceCache?.capture!==p||performanceCache.model!==model||performanceCache.revision!==revision)performanceCache={capture:p,model,revision,rows:core.performance(p,model,source?.days)};
  return performanceCache.rows;
 }
 const performanceReasons={no_lineups:'Sin XI publicados para este futbolista.',no_appearances:'No hay apariciones con este participante en los XI disponibles.',shared_round:'El jugador aparece en más de un equipo en una misma jornada; falta separar esas etapas.',stage_count:'Las etapas observadas no coinciden con las compras registradas.',purchase_order:'Falta distinguir el orden de las recompras.',seller_mismatch:'El cambio de equipo observado no coincide con el vendedor; puede faltar un movimiento.',movement_order:'El orden de las compras no coincide con las etapas observadas.'};
 const fullDate=value=>value?value.split('-').reverse().join('/'):'Fecha pendiente';
 const incomeLabel=income=>income?.complete?'Generado jugando':'Generado conocido';
 function incomeList(event){return event.income?`<span class="market-performance-income-label">${incomeLabel(event.income)}</span><strong class="market-performance-income-value">${escape(money(event.income.knownTotal))}</strong>`:'';}
 function performanceList(p){
  const managers=performanceRows(p),selected=managers.find(m=>m.id===performanceParticipant);
  if(!selected)return `<div class="market-performance-intro"><h3>Rendimiento</h3><p>Elige un participante para consultar sus compras por clausulazo.</p></div><ul class="market-performance-people">${managers.map(m=>`<li><button type="button" data-performance-person="${m.id}">${participantPhoto(m)}<span><strong>${escape(m.name)}</strong><small>${m.events.length} ${m.events.length===1?'clausulazo':'clausulazos'}</small></span><span class="market-performance-spent"><small>Invertido</small>${escape(money(m.spent))}</span></button></li>`).join('')}</ul>`;
  const names=new Map(p.managers.map(m=>[m.id,m.name]));
  const snapshot=pointStore?.snapshot(),attributed=selected.events.filter(e=>e.operationPoints!==null).length;
  return `<button type="button" class="market-performance-back" data-performance-back>Todos los participantes</button><div class="market-performance-title">${participantPhoto(selected)}<div><h3 tabindex="-1" id="performanceHeading">${escape(selected.name)}</h3><p>${selected.events.length} clausulazos · ${escape(money(selected.spent))} invertidos</p></div></div><p class="market-performance-note" role="status">${snapshot?.model?`Mayor aporte en los XI primero, incluido capitán. ${attributed} de ${selected.events.length} compras atribuidas según las etapas observadas. Las pendientes aparecen al final.`:snapshot?.status==='error'?'No se pudieron cargar los puntos. Pulsa Actualizar para reintentar.':'Consultando puntos de los XI publicados…'}</p>${selected.events.length?`<ul class="market-performance-events">${selected.events.map(event=>`<li><button type="button" data-performance-operation="${escape(event.reference)}" aria-haspopup="dialog"><span class="market-event-player">${photo(event.player)}<span><strong>${escape(event.player.name)}</strong><small>De ${escape(names.get(event.from))} · ${(detectionLabel(event)||fullDate(event.date))}</small>${event.purchases>1?`<small>${event.purchases} compras · etapas separadas</small>`:''}</span></span><span class="market-performance-spent"><strong class="market-performance-points">${event.operationPoints===null?'—':averageFormat.format(event.operationPoints)+' pts'}</strong><small>${event.operationPoints===null?(snapshot?.model?'Etapa pendiente':'Puntos pendientes'):event.operationAppearances.length+(event.operationAppearances.length===1?' jornada':' jornadas')+(event.operationProvisional?' · Provisional':'')}</small><small>Compra ${escape(money(event.amount))}</small>${incomeList(event)}</span></button></li>`).join('')}</ul>`:'<p class="market-empty">Este participante no tiene compras por clausulazo en el historial registrado.</p>'}`;
 }
 function performanceScores(base,bonus,total,appearances){
  const score=n=>n===null?'—':averageFormat.format(n);
  return `<dl class="market-performance-scores"><div><dt>Base</dt><dd>${score(base)}</dd></div><div><dt>Extra capitán</dt><dd>${score(bonus)}</dd></div><div><dt>Total aportado</dt><dd>${score(total)}</dd></div></dl>${appearances.length?`<details data-performance-rounds><summary>Ver ${appearances.length} ${appearances.length===1?'jornada':'jornadas'} en su XI</summary><div class="market-performance-rounds"><span>Jornada</span><span>Base</span><span>Capitán</span><span>Total</span>${appearances.map(a=>`<span>J${a.matchday}${a.provisional?' *':''}</span><span>${score(a.points)}</span><span>${score(a.captainBonus)}</span><strong>${score(a.contributionPoints)}</strong>`).join('')}</div></details>`:''}`;
 }
 function incomeContent(event,p){
  const income=event.income,source=incomeSource(pointStore?.snapshot().model);
  const incomplete=missing=>missing.length?` · Falta ${missing.map(d=>'J'+d).join(', ')}`:'';
  const row=(label,quantity,rate,amount,missing=[])=>`<div><dt>${label}<small>${quantity} × ${escape(money(rate))}${incomplete(missing)}</small></dt><dd>${escape(money(amount))}</dd></div>`;
  let detail='<p>El importe se calculará cuando se pueda atribuir esta etapa.</p>';
  if(income){
   detail=`<dl class="market-income-breakdown">${row('Por puntos (incluido capitán)',averageFormat.format(income.points),core.incomeRates.point,income.pointIncome)}${row('Por goles',income.goals,core.incomeRates.goal,income.goalIncome,income.missingGoals)}${row('Por once ideal oficial',income.ideal,core.incomeRates.idealXi,income.idealIncome,income.missingIdeal)}</dl><div class="market-income-total"><span>${income.complete?'Total generado jugando':'Subtotal conocido'}</span><strong>${escape(money(income.knownTotal))}</strong></div>`;
   if(!income.complete)detail+=`<p role="status">${source?.loading?'Consultando los onces ideales oficiales…':source?.failed?'Falta cargar algún once ideal. Pulsa Actualizar mercado para reintentar.':'Faltan los datos indicados para completar el total.'} El subtotal incluye solo los conceptos disponibles.</p>`;
  }
  if(event.exit){
   const buyer=p.managers.find(m=>m.id===event.exit.to),balance=income?.complete?income.knownTotal+event.exit.amount-event.amount:null;
   detail+=`<dl class="market-income-breakdown"><div><dt>Cobrado por clausulazo de salida<small>${fullDate(event.exit.date)} · ${escape(buyer?.name||'')}</small></dt><dd>${escape(money(event.exit.amount))}</dd></div></dl>`;
   if(balance!==null)detail+=`<div class="market-income-total"><span>Balance${event.operationProvisional?' provisional':''}<small>Generado jugando + salida − compra</small></span><strong class="${balance<0?'is-negative':'is-positive'}">${balance>0?'+':''}${escape(money(balance))}</strong></div>`;
  }else detail+='<p>Salida sin vincular: el balance de compra y venta queda pendiente.</p>';
  return `<section class="market-performance-context market-performance-economics" aria-label="Rendimiento económico"><h4>Dinero generado</h4>${detail}<p>Calculado con las bonificaciones de la liga y las jornadas de esta etapa. El millón fijo por jornada corresponde al participante y queda fuera de este cálculo.</p></section>`;
 }
 function operationContent(p){
  const manager=performanceRows(p).find(m=>m.id===performanceParticipant),event=manager?.events.find(e=>e.reference===performanceOperation);
  if(!event)return '<h3 id="performanceDialogTitle">Operación no disponible</h3><p>Esta operación ya no está en la captura actual.</p>';
  const seller=p.managers.find(m=>m.id===event.from),snapshot=pointStore?.snapshot(),attributed=event.operationPoints!==null;
  const heading=`<header class="market-performance-title">${photo(event.player)}<div><small>Detalle del clausulazo</small><h3 id="performanceDialogTitle">${escape(event.player.name)}</h3><p>${escape(manager.name)} · ${(detectionLabel(event)||fullDate(event.date))}</p></div></header><dl class="market-performance-facts"><div><dt>Comprador</dt><dd>${escape(manager.name)}</dd></div><div><dt>Vendedor</dt><dd>${escape(seller?.name)}</dd></div><div><dt>Precio pagado</dt><dd>${escape(money(event.amount))}</dd></div><div><dt>Fecha</dt><dd>${(detectionLabel(event)||fullDate(event.date))}</dd></div></dl>`;
  const loading=`<p role="status">${snapshot?.status==='error'?'No se pudieron cargar los puntos. Cierra el detalle y pulsa Actualizar para reintentar.':'Consultando puntos publicados…'}</p>`;
  const detail=attributed?`<section class="market-performance-context" aria-label="Puntos atribuidos según los XI"><h4>Aporte en esta etapa</h4><p>Según los XI publicados con ${escape(manager.name)}: ${event.operationAppearances.map(a=>'J'+a.matchday).join(', ')}.</p>${performanceScores(event.operationBase,event.operationBonus,event.operationPoints,event.operationAppearances)}<p>La secuencia de equipos y las compras registradas vinculan esta etapa con el clausulazo. Solo se cuentan las jornadas alineado; el historial incompleto puede cambiar la atribución.</p></section>`:`<div class="market-performance-pending"><strong>Puntos de esta operación: pendientes de atribuir</strong><p>${performanceReasons[event.reason]||'Falta distinguir esta etapa.'}</p></div><section class="market-performance-context" aria-label="Referencia de puntos con el participante"><h4>Puntos con ${escape(manager.name)}</h4><p>Todas sus etapas con este participante. Estos puntos no se atribuyen a la compra seleccionada.</p>${performanceScores(event.ownerBase,event.ownerBonus,event.ownerPoints,event.appearances)}${event.appearances.length?'':'<p>Sin apariciones verificadas en los XI publicados.</p>'}</section>`;
  return heading+(snapshot?.model?detail+incomeContent(event,p):loading)+`${event.partial||(attributed?event.operationProvisional:event.provisional)?'<p class="market-performance-note">Datos parciales o provisionales; pueden cambiar al actualizar las jornadas. * Jornada con partidos aplazados.</p>':''}`;
 }
 function performanceView(p){return `<div id="marketPerformance">${performanceList(p)}</div><p class="market-performance-note">Solo compras por cláusula registradas. Las compras repetidas se conservan por separado.</p><dialog id="performanceDialog" class="market-performance-dialog" aria-labelledby="performanceDialogTitle"><button type="button" class="market-performance-close" data-performance-close aria-label="Cerrar detalle">Cerrar</button><div id="performanceDialogBody"></div></dialog>`;}
 function refreshPerformance(){
  const target=document.getElementById('marketPerformance');if(!target||!cached)return;
  void loadIncomeSources();
  const focus=document.activeElement,reference=focus?.dataset.performanceOperation;
  target.innerHTML=performanceList(cached);
  if(reference)[...target.querySelectorAll('[data-performance-operation]')].find(b=>b.dataset.performanceOperation===reference)?.focus({preventScroll:true});
  const dialog=document.getElementById('performanceDialog');
  if(dialog?.open){
   const body=document.getElementById('performanceDialogBody'),details=body.querySelector('[data-performance-rounds]'),open=details?.open,focused=details?.contains(focus);
   body.innerHTML=operationContent(cached);
   const next=body.querySelector('[data-performance-rounds]');if(next){next.open=!!open;if(focused)next.querySelector('summary').focus({preventScroll:true});}
  }
 }
 function activityModel(p){
  if(!activityCaptures.has(p))activityCaptures.set(p,new Map());
  const cache=activityCaptures.get(p),key=activityState.participant+':'+activityState.direction;
  if(!cache.has(key))cache.set(key,core.clauseActivity(p,activityState));
  return cache.get(key);
 }
 function activityPeriod(model){
  const a=activityState;
  if(!a.anchor||a.anchor>model.end)a.anchor=model.end;
  if(model.start&&a.anchor<model.start)a.anchor=model.start;
  if(a.view==='calendar'){
   const start=a.anchor.slice(0,7)+'-01',next=new Date(start+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);
   const end=core.activityShift(next.toISOString().slice(0,10),-1),gridStart=core.activityWeek(start);
   const count=Math.ceil(((Date.parse(start)-Date.parse(gridStart))/86400000+Number(end.slice(8)))/7)*7;
   return {start,end,dates:Array.from({length:count},(_,i)=>core.activityShift(gridStart,i)),label:activityLabel(start,{month:'long',year:'numeric'})};
  }
  const start=core.activityWeek(a.anchor),end=core.activityShift(start,6);
  return {start,end,dates:Array.from({length:7},(_,i)=>core.activityShift(start,i)),label:`${activityLabel(start,{day:'numeric',month:'short'})} – ${activityLabel(end,{day:'numeric',month:'short',year:'numeric'})}`};
 }
 function activityRow(model,day){return model.byDay.get(day)||{date:day,count:0,amount:0,events:[]};}
 function activityEvents(p,events){
  const players=new Map(p.players.map(x=>[x.id,x])),owners=new Map(p.managers.map(x=>[x.id,x]));
  return `<ul class="market-events market-activity-events">${events.slice(0,activityState.limit).map(event=>`<li><div class="market-event-player">${photo(players.get(event.playerId))}<div><strong>${escape(players.get(event.playerId).name)}</strong><span class="market-activity-party">${participantPhoto(owners.get(event.to))}<span>Pagó ${escape(owners.get(event.to).name)}</span></span><span class="market-activity-party">${participantPhoto(owners.get(event.from))}<span>Cobró ${escape(owners.get(event.from).name)}</span></span>${event.detectedOn?pendingDate(event):''}</div></div><div class="market-event-amount">${price(event.amount)}</div></li>`).join('')}</ul>${events.length>activityState.limit?`<button type="button" class="market-more" data-activity-more>Ver más operaciones <small>${Math.min(activityState.limit,events.length)} de ${events.length}</small></button>`:''}`;
 }
 function activityContent(p){
  const a=activityState,model=activityModel(p),period=activityPeriod(model),metric=a.metric;
  const available=day=>!!model.start&&day>=model.start&&day<=model.end;
  const periodDays=period.dates.filter(day=>day>=period.start&&day<=period.end&&available(day));
  if(a.selected!=='undated'&&(!a.selected||!periodDays.includes(a.selected)))a.selected=periodDays.filter(day=>model.byDay.has(day)).at(-1)||periodDays.at(-1)||null;
  const values=periodDays.map(day=>activityRow(model,day)),maximum=Math.max(0,...values.map(row=>row[metric]));
  const scale=metric==='count'?Math.max(4,Math.ceil(maximum/4)*4):Math.max(1,maximum);
  const count=values.reduce((n,row)=>n+row.count,0),amount=values.reduce((n,row)=>n+row.amount,0);
  const selected=a.selected==='undated'?{events:model.undated,count:model.undated.length,amount:model.undated.reduce((n,e)=>n+e.amount,0)}:a.selected?activityRow(model,a.selected):null;
  const format=n=>metric==='count'?moneyFormat.format(n):activityShortMoney(n);
  const dayLabel=day=>activityLabel(day,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const selectLabel=(day,row)=>`${dayLabel(day)}: ${row.count} clausulazos registrados, ${money(row.amount)}. Ver operaciones`;
  const viewButtons=`<div class="market-activity-switch" role="group" aria-label="Vista de actividad">${[['bars','Barras'],['calendar','Calendario']].map(([id,label])=>`<button type="button" data-activity-view="${id}" aria-pressed="${a.view===id}">${label}</button>`).join('')}</div>`;
  const filters=`<div class="market-activity-filters"><label><span class="market-sr-only">Participante de actividad</span><select id="marketActivityParticipant"><option value="all">Todos los participantes</option>${p.managers.slice().sort((x,y)=>x.name.localeCompare(y.name,'es')).map(m=>`<option value="${m.id}"${a.participant===m.id?' selected':''}>${escape(m.name)}</option>`).join('')}</select></label>${a.participant==='all'?'':`<label><span class="market-sr-only">Dirección de clausulazos</span><select id="marketActivityDirection">${[['all','Dados y recibidos'],['made','Dados'],['received','Recibidos']].map(([id,label])=>`<option value="${id}"${a.direction===id?' selected':''}>${label}</option>`).join('')}</select></label>`}</div>`;
  const periodControl=`<div class="market-activity-period"><button type="button" data-activity-period="-1" aria-label="${a.view==='calendar'?'Mes':'Semana'} anterior"${!model.start||period.start<=model.start?' disabled':''}>‹</button><h4>${escape(period.label)}</h4><button type="button" data-activity-period="1" aria-label="${a.view==='calendar'?'Mes':'Semana'} siguiente"${period.end>=model.end?' disabled':''}>›</button></div>`;
  const metricControl=`<div class="market-activity-switch market-activity-metric" role="group" aria-label="Medida de actividad">${[['count','Operaciones'],['amount','Dinero']].map(([id,label])=>`<button type="button" data-activity-metric="${id}" aria-pressed="${metric===id}">${label}</button>`).join('')}</div>`;
  let chart;
  if(a.view==='calendar'){
   chart=`<div class="market-activity-calendar" aria-label="Calendario de clausulazos"><div class="market-activity-weekdays" aria-hidden="true">${['L','M','X','J','V','S','D'].map(label=>`<span>${label}</span>`).join('')}</div><div class="market-activity-days">${period.dates.map(day=>{
    if(day<period.start||day>period.end)return '<span class="market-activity-blank" aria-hidden="true"></span>';
    const row=activityRow(model,day),level=row[metric]&&maximum?Math.ceil(row[metric]/maximum*4):0;
    return `<button type="button" class="market-activity-day" data-level="${level}" data-activity-date="${day}" aria-pressed="${a.selected===day}" aria-controls="marketActivityDetail" aria-label="${escape(available(day)?selectLabel(day,row):dayLabel(day)+': fuera del período registrado')}"${available(day)?'':' disabled'}><time datetime="${day}">${Number(day.slice(8))}</time><strong>${available(day)?format(row[metric]):'—'}</strong></button>`;
   }).join('')}</div></div><div class="market-activity-legend"><span>Menos</span><i></i><i></i><i></i><i></i><span>Más ${metric==='count'?'operaciones':'dinero'}</span></div>`;
  }else{
   chart=`<div class="market-activity-chart" aria-label="${metric==='count'?'Clausulazos':'Dinero movido'} por día"><div class="market-activity-axis" aria-hidden="true"><span>${format(scale)}</span><span>0</span></div><div class="market-activity-bars">${period.dates.map((day,i)=>{
    const row=activityRow(model,day),enabled=available(day);
    return `<button type="button" class="market-activity-bar" data-activity-date="${day}" aria-pressed="${a.selected===day}" aria-controls="marketActivityDetail" aria-label="${escape(enabled?selectLabel(day,row):dayLabel(day)+': fuera del período registrado')}"${enabled?'':' disabled'}><span class="market-activity-track"><strong>${enabled?format(row[metric]):'—'}</strong><span class="market-activity-fill" style="height:${row[metric]/scale*160}px" aria-hidden="true"></span></span><span class="market-activity-bar-label"><span>${['L','M','X','J','V','S','D'][i]}</span><time datetime="${day}">${Number(day.slice(8))}</time></span></button>`;
   }).join('')}</div></div>`;
  }
  const record=model.records[metric],recordDay=record.at(-1);
  const recordContent=recordDay?`<button type="button" class="market-activity-record" data-activity-record="${recordDay.date}" aria-label="Ver día récord registrado"><span>Récord registrado${record.length>1?` · ${record.length} días empatados`:''}</span><strong>${clauseDate(recordDay.date)} · ${format(recordDay[metric])}${metric==='count'?' clausulazos':''}</strong></button>`:'';
  const weekMetric=metric==='count'?'average':'averageAmount';
  const weekdays=model.weekdays.filter(row=>row.days).slice().sort((x,y)=>y[weekMetric]-x[weekMetric]||x.weekday-y.weekday),top=weekdays[0]?.[weekMetric]||0;
  const patterns=`<section class="market-activity-patterns" aria-labelledby="marketActivityPatternTitle"><h4 id="marketActivityPatternTitle">¿Qué día se mueve más?</h4><p>Promedio de ${metric==='count'?'clausulazos':'dinero'} por día de la semana</p>${top?`<ol>${weekdays.map(row=>`<li><span>${activityWeekdays[row.weekday]}</span><span class="market-activity-average-track" aria-hidden="true"><i style="width:${row[weekMetric]/top*100}%"></i></span><strong>${metric==='count'?averageFormat.format(row[weekMetric]):activityShortMoney(row[weekMetric])}</strong><span class="market-sr-only"> en ${row.days} ${activityWeekdays[row.weekday].toLowerCase()} del período</span></li>`).join('')}</ol>`:'<p>Aún no hay actividad con fecha en días completos para comparar.</p>'}<small>Incluye días con 0 operaciones registradas. Excluye el día de la última lectura, todavía incompleto.</small></section>`;
  const details=`<section id="marketActivityDetail" class="market-activity-detail" aria-labelledby="marketActivityDetailTitle"><h4 id="marketActivityDetailTitle">${a.selected==='undated'?'Operaciones sin fecha utilizable':a.selected?escape(dayLabel(a.selected)):'Sin operaciones con fecha'}</h4>${selected?`<p class="market-activity-day-total" role="status">${selected.count} clausulazos registrados · ${price(selected.amount)} movidos</p>${a.selected==='undated'?'<p class="market-activity-note">Estas operaciones se conservan en el historial, pero no se asignan al calendario ni a los promedios.</p>':''}${selected.events.length?activityEvents(p,selected.events):'<p class="market-activity-note">No hay clausulazos registrados para este día y estos filtros.</p>'}`:''}</section>`;
  return `<div class="market-activity-heading"><h3>Actividad del mercado</h3>${viewButtons}</div>${filters}${periodControl}${metricControl}${chart}<div class="market-activity-total" role="status"><strong>${count} clausulazos</strong><span>${price(amount)} movidos</span></div><p class="market-activity-help">Toca un día para ver sus operaciones.${p.history.events.some(e=>e.detectedOn&&!e.initialImport)?' Las fechas provisionales corresponden a la primera detección en Miami.':''}</p>${recordContent}${details}${patterns}<div class="market-activity-coverage"><p>Cobertura parcial: ${model.datedCount} de ${model.totalCount} operaciones del filtro tienen fecha utilizable.${model.start?` Período: ${escape(activityLabel(model.start,{day:'numeric',month:'short',year:'numeric'}))} – ${escape(activityLabel(model.end,{day:'numeric',month:'short',year:'numeric'}))}.`:''}</p><p>Última lectura: ${escape(date(p.history.observedAt))} · Miami. Los ceros indican que no hay operaciones registradas, no que el historial esté completo.</p>${model.undated.length?`<button type="button" data-activity-undated aria-pressed="${a.selected==='undated'}">Ver ${model.undated.length} sin fecha utilizable</button>`:''}</div>`;
 }
 function activityView(p){return `<div id="marketActivity">${activityContent(p)}</div>`;}
 function refreshActivity(focus){
  const target=document.getElementById('marketActivity');if(!target||!cached)return;
  target.innerHTML=activityContent(cached);
  if(focus)(target.querySelector(focus)||target.querySelector('[data-activity-view][aria-pressed="true"]'))?.focus({preventScroll:true});
 }
 function rankingAside(p){
  if(!p.history.events.length)return '';
  const {days}=core.clauseActivity(p);
  if(!days.length)return '';
  const recent=days.slice(-14),peak=Math.max(1,...recent.map(d=>d.count));
  const players=new Map(p.players.map(x=>[x.id,x])),owners=new Map(p.managers.map(m=>[m.id,m.name]));
  const moves=p.history.events.filter(core.activityDay).sort(core.historyOrder).slice(0,3);
  if(!moves.length)return '';
  return `<aside class="st-market-summary">
    <section><h3>Actividad <button type="button" data-market-history="activity">Ver calendario ›</button></h3>
     <p>${clauseDate(recent[0].date)} – ${clauseDate(recent.at(-1).date)} · ${recent.reduce((n,d)=>n+d.count,0)} clausulazos</p>
     <div class="st-bars">${recent.map(d=>`<div title="${d.date} · ${escape(money(d.amount))}"><b>${d.count}</b><i style="height:${Math.round(d.count/peak*86)}px"></i>${Number(d.date.slice(-2))}</div>`).join('')}</div>
    </section>
    <section><h3>Últimos movimientos <button type="button" data-market-history="events">Historial ›</button></h3>
    ${moves.map(e=>`<div class="st-move">${photo(players.get(e.playerId))}<div><b>${escape(players.get(e.playerId).name)}</b><small>${escape(owners.get(e.from))} → ${escape(owners.get(e.to))}</small></div><div>${price(e.amount)}<small>${clauseDate(core.activityDay(e))}${e.detectedOn?' · provisional':''}</small></div></div>`).join('')}</section>
  </aside>`;
 }
 function rankingRow(p,m){
  const open=state.participant===m.id;
  const metric=key=>state.metric===key?'market-ranking-value':'';
  return `<li class="market-ranking-item${open?' is-expanded':''}" data-market-row="${m.id}">
   <span class="market-rank">${m.rank}</span>
   <button type="button" class="market-participant-toggle" data-market-participant="${m.id}" aria-expanded="${open}" aria-controls="marketParticipant${m.id}">${participantPhoto(m)}<strong>${escape(m.name)}</strong><span class="market-participant-chevron" aria-hidden="true">›</span></button>
   <b class="${metric('made')}" aria-label="${m.made} dados">${m.made}</b><b class="${metric('received')}" aria-label="${m.received} recibidos">${m.received}</b>
   <div class="market-ranking-money">
    <div class="${metric('spent')}"><span>Gastado</span>${price(m.spent,1)}</div>
    <div class="${metric('collected')}"><span>Recaudado</span>${price(m.collected,1)}</div>
    <div class="market-balance ${m.net>0?'is-positive':m.net<0?'is-negative':'is-zero'}"><span title="Cobrado menos gastado">Balance</span>${price(Math.abs(m.net),1,m.net>0?'+':m.net<0?'−':'')}</div>
   </div>
   <div id="marketParticipant${m.id}" class="market-ranking-detail" role="region" aria-label="Clausulazos recibidos por ${escape(m.name)}"${open?'':' hidden'}>${open?participantDetails(p,m.id):''}</div>
  </li>`;
 }
 function historyView(p){
  const metricLabels={made:'Dados',received:'Recibidos',spent:'Gastado',collected:'Recaudado'};
  const history=state.historyView==='events';
  const info=`<div id="marketHistoryInfo" class="market-notice"${state.info?'':' hidden'}><strong>Sobre estos datos</strong><p>Cobertura parcial: ${p.history.events.length} clausulazos registrados${p.schemaVersion===2?' como mínimo':''}. El historial puede no incluir toda la temporada. Solo se cuentan operaciones identificadas como «Cláusula», sin duplicar coincidencias entre fuentes.</p><small>Revisado el ${escape(date(p.history.observedAt))}, hora de Miami. Hasta que Mister confirme la fecha, usamos el día de la primera detección en Miami. En movimientos antiguos, la fecha de importación solo sirve para ordenar el historial.</small></div>`;
  const tabs=`<div class="market-clause-tabs" role="group" aria-label="Análisis de clausulazos"><button type="button" data-market-history="ranking" aria-pressed="${state.historyView==='ranking'}">Ranking</button><button type="button" data-market-history="expensive" aria-pressed="${state.historyView==='expensive'}">Más caras</button></div>`;
  const toolbar=`<div class="market-history-toolbar">${history?'<h3>Historial</h3>':tabs}<div class="market-history-actions"><button type="button" class="market-info-button" data-market-action="info" aria-label="Información sobre el historial" aria-expanded="${state.info}" aria-controls="marketHistoryInfo">${icon('info')}</button><button type="button" class="market-history-toggle" data-market-history="${history?'ranking':'events'}" aria-label="${history?'Volver al ranking':'Ver historial de operaciones'}">${icon('clock')}${history?'Ranking':'Historial'}</button></div></div>${info}`;
  const performanceTab=`<button type="button" data-market-history="performance" aria-pressed="${state.historyView==='performance'}">Rendimiento</button><button type="button" data-market-history="activity" aria-pressed="${state.historyView==='activity'}">Actividad</button>`;
  const withPerformance=toolbar.replace(tabs,tabs.replace('</div>',performanceTab+'</div>'));
  if(history){
   const owners=new Map(p.managers.map(m=>[m.id,m.name])),players=new Map(p.players.map(x=>[x.id,x]));
   const all=p.history.events.slice().sort(core.historyOrder),pending=all.filter(e=>!e.date);
   if(!pending.length)state.pendingOnly=false;
   const events=state.pendingOnly?pending:all;
   const toggle=pending.length?`<button type="button" data-market-action="pending" aria-pressed="${state.pendingOnly}">${state.pendingOnly?'Ver todas':'Fecha pendiente ('+pending.length+')'}</button>`:'';
   return toolbar+`<div class="market-history-count"><p class="market-result-count">${state.pendingOnly?events.length+' de ':''}${all.length} operaciones registradas</p>${toggle}</div><ul class="market-events">${events.slice(0,state.eventLimit).map(e=>`<li><div class="market-event-player">${photo(players.get(e.playerId))}<div><strong>${escape(players.get(e.playerId).name)}</strong><span>${escape(owners.get(e.from))} → ${escape(owners.get(e.to))}</span>${e.date?`<time datetime="${e.date}">${e.date.split('-').reverse().join('/')}</time>`:pendingDate(e)}</div></div><div class="market-event-amount">${price(e.amount)}</div></li>`).join('')}</ul>${events.length>state.eventLimit?`<button type="button" class="market-more" data-market-action="events">Ver más operaciones <small>${Math.min(state.eventLimit,events.length)} de ${events.length}</small></button>`:''}${events.length?'':'<p class="market-empty">Todavía no hay clausulazos registrados.</p>'}`;
  }

  if(state.historyView==='performance')return withPerformance+performanceView(p);
  if(state.historyView==='activity')return withPerformance+activityView(p);
  if(state.historyView==='expensive')return withPerformance+expensiveHistory(p);
  return withPerformance+`<div class="market-positions market-metrics" role="group" aria-label="Ordenar ranking de clausulazos">${Object.entries(metricLabels).map(([key,label])=>`<button type="button" data-market-metric="${key}" aria-pressed="${state.metric===key}">${label}</button>`).join('')}</div><div class="st-market-grid"><div class="st-ranks">
    <div class="st-rank-head"><span>#</span><span>Participante</span><span>Dados</span><span>Recib.</span><span>Gastado</span><span>Recaudado</span><span>Balance €</span></div>
    <ol class="market-ranking" aria-label="Ranking por ${metricLabels[state.metric].toLowerCase()}">${core.rank(p,state.metric).map(m=>rankingRow(p,m)).join('')}</ol>
   </div>${rankingAside(p)}</div>`;
 }
 function render(){
  const history=state.view==='history';
  const title=document.getElementById('marketTitle'),stamp=document.getElementById('stadiumMarketDate');
  if(title)title.textContent=history?'Clausulazos':'Mercado';
  if(stamp)stamp.textContent=!cached?'':history?`${cached.history.events.length} operaciones registradas · Historial parcial`:date(cached.capturedAt)+' Miami';
  section.classList.toggle('st-history',history);
  if(!cached){host.innerHTML='<p class="market-empty">El mercado todavía no tiene una captura publicada.</p>';return;}
  section.querySelectorAll('[data-market-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.marketView===state.view)));
  host.innerHTML=(state.view==='players'?playerView(cached):historyView(cached))+(state.view==='players'&&Date.now()-Date.parse(cached.capturedAt)>86400000?'<p class="market-stale">Datos de hace más de 24 horas. Los valores pueden haber cambiado.</p>':'');
  if(state.view==='history'&&state.historyView==='performance')void loadIncomeSources();
  if(state.view==='players'){document.getElementById('marketOwner').value=state.owner;document.getElementById('marketSort').value=state.sort;playerResults();}
 }
 async function load(force=false){
  if(state.view==='players'||state.historyView==='performance')loadPoints(force);
  const current=++sequence;host.innerHTML='<p class="market-empty" role="status">Consultando el mercado…</p>';section.setAttribute('aria-busy','true');
  const stamp=document.getElementById('stadiumMarketDate');
  if(stamp)stamp.textContent='';
  try{await read(force);if(current===sequence&&active)render();}
  catch{if(current===sequence&&active)host.innerHTML='<p class="market-empty" role="alert">No se pudo cargar el mercado. Pulsa Actualizar para reintentar.</p>';}
  finally{if(current===sequence)section.setAttribute('aria-busy','false');}
 }
 async function showTeam(target,participantId,force=false){
  if(!target)return;
  loadPoints(force);
  const token={};teamRequests.set(target,token);target.innerHTML='<p class="market-empty" role="status">Consultando equipo actual…</p>';target.setAttribute('aria-busy','true');
  try{
   const p=await read(force);if(teamRequests.get(target)!==token||!target.isConnected)return;
   const manager=p?.managers.find(m=>m.participantId===Number(participantId));
   if(!manager){target.innerHTML='<p class="market-empty">Todavía no hay una plantilla actual publicada para este participante.</p>';return;}
   const players=p.players.filter(x=>x.ownerId===manager.id),value=players.reduce((total,x)=>total+x.value,0);
   target.innerHTML=`<div class="market-team-summary"><div><strong>${players.length}</strong><span>Futbolistas</span></div><div><strong>${escape(money(value))}</strong><span>Valor de plantilla</span></div></div>
     ${core.positions.map(pos=>{
       const group=players.filter(x=>x.position===pos).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'es'));
       return group.length?`<details class="pf-roster" ${pos==='MC'?'open':''}>
         <summary>${names[pos]} <span>${group.length}</span></summary>${rows(p,group,false)}
       </details>`:'';
     }).join('')}
     ${players.length?'':'<p class="market-empty">Este participante no tenía futbolistas en esta captura.</p>'}
     ${stamp(p)}${pointsNote()}`;

   refreshPoints();
  }catch{if(teamRequests.get(target)===token&&target.isConnected){target.innerHTML='<p class="market-empty" role="alert">No se pudo cargar la plantilla.</p>';const b=document.createElement('button');b.type='button';b.className='market-more';b.textContent='Reintentar';b.onclick=()=>showTeam(target,participantId,true);target.append(b);}}
  finally{if(teamRequests.get(target)===token)target.setAttribute('aria-busy','false');}
 }
 document.addEventListener('click',e=>{if(e.target.closest('[data-go="market"],.navtab[data-section="market"]')){
  state.view=e.target.closest('[data-market-view="history"]')?'history':'players';
  state.historyView='ranking';
  if(active){if(state.view==='players')loadPoints();render();}
 }},true);
 section.addEventListener('input',e=>{if(e.target.id==='marketSearch'){state.search=e.target.value;state.limit=40;playerResults();}});
 section.addEventListener('close',e=>{if(e.target.id==='performanceDialog')[...section.querySelectorAll('[data-performance-operation]')].find(b=>b.dataset.performanceOperation===performanceOperation)?.focus({preventScroll:true});},true);
 section.addEventListener('change',e=>{
  if(['marketActivityParticipant','marketActivityDirection'].includes(e.target.id)){
   if(e.target.id==='marketActivityParticipant'){activityState.participant=e.target.value;if(e.target.value==='all')activityState.direction='all';}
   else activityState.direction=e.target.value;
   activityState.limit=10;refreshActivity('#'+e.target.id);return;
  }
  if(e.target.id==='marketOwner')state.owner=e.target.value;else if(e.target.id==='marketSort')state.sort=e.target.value;else return;state.limit=40;playerResults();
 });
 section.addEventListener('click',e=>{
  const close=e.target.closest('[data-market-close]');
  if(close){togglePlayer(close.dataset.marketClose);section.querySelector(`[data-market-player="${close.dataset.marketClose}"]`)?.focus();return;}
  const playerRow=e.target.closest('[data-market-player-row]');
  if(playerRow&&!e.target.closest('details.market-price')){togglePlayer(playerRow.dataset.marketPlayerRow);return;}
  const row=e.target.closest('[data-market-row]');
  if(row&&!e.target.closest('.market-ranking-detail,details.market-price')){toggleParticipant(row.dataset.marketRow);return;}
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.activityView){activityState.view=b.dataset.activityView;activityState.limit=10;refreshActivity(`[data-activity-view="${activityState.view}"]`);return;}
  if(b.dataset.activityMetric){activityState.metric=b.dataset.activityMetric;refreshActivity(`[data-activity-metric="${activityState.metric}"]`);return;}
  if(b.dataset.activityDate){activityState.selected=b.dataset.activityDate;activityState.anchor=b.dataset.activityDate;activityState.limit=10;refreshActivity(`[data-activity-date="${activityState.selected}"]`);return;}
  if(b.dataset.activityPeriod){
   const period=activityPeriod(activityModel(cached)),direction=Number(b.dataset.activityPeriod);
   activityState.anchor=direction<0?core.activityShift(period.start,-1):core.activityShift(period.end,1);activityState.selected=null;activityState.limit=10;
   refreshActivity(`[data-activity-period="${direction}"]:not([disabled])`);return;
  }
  if(b.dataset.activityRecord){activityState.anchor=b.dataset.activityRecord;activityState.selected=b.dataset.activityRecord;activityState.limit=10;refreshActivity('[data-activity-record]');return;}
  if(b.hasAttribute('data-activity-undated')){activityState.selected='undated';activityState.limit=10;refreshActivity('[data-activity-undated]');document.getElementById('marketActivityDetail')?.scrollIntoView?.({block:'nearest'});return;}
  if(b.hasAttribute('data-activity-more')){activityState.limit+=10;refreshActivity('[data-activity-more]');return;}
  if(b.hasAttribute('data-performance-person')){
   performanceParticipant=b.dataset.performancePerson;
   document.getElementById('marketPerformance').innerHTML=performanceList(cached);
   document.getElementById('performanceHeading')?.focus();return;
  }
  if(b.hasAttribute('data-performance-back')){
   const id=performanceParticipant;performanceParticipant=null;
   document.getElementById('marketPerformance').innerHTML=performanceList(cached);
   section.querySelector(`[data-performance-person="${id}"]`)?.focus();return;
  }
  if(b.hasAttribute('data-performance-operation')){
   performanceOperation=b.dataset.performanceOperation;
   document.getElementById('performanceDialogBody').innerHTML=operationContent(cached);
   document.getElementById('performanceDialog').showModal();return;
  }
  if(b.hasAttribute('data-performance-close')){document.getElementById('performanceDialog').close();return;}
  if(b.dataset.marketAction==='reload'){load(true);return;}
  if(b.dataset.marketView){state.view=b.dataset.marketView;if(state.view==='players')loadPoints();else state.historyView='ranking';render();return;}
  if(b.dataset.marketAction==='pending'){state.pendingOnly=!state.pendingOnly;state.eventLimit=20;render();section.querySelector('[data-market-action="pending"]')?.focus({preventScroll:true});return;}
  if(b.dataset.marketHistory){state.pendingOnly=false;state.view='history';state.historyView=b.dataset.marketHistory;state.info=false;if(state.historyView==='performance'){loadPoints();void loadIncomeSources();}render();(section.querySelector(`[data-market-history="${state.historyView}"]`)||section.querySelector('[data-market-history]'))?.focus();return;}
  if(b.dataset.marketAction==='info'){state.info=!state.info;document.getElementById('marketHistoryInfo').hidden=!state.info;b.setAttribute('aria-expanded',String(state.info));return;}
  if(b.dataset.marketPosition){state.position=b.dataset.marketPosition;state.limit=40;section.querySelectorAll('[data-market-position]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.marketPosition===state.position)));playerResults();return;}
  if(b.dataset.marketMetric){state.metric=b.dataset.marketMetric;render();section.querySelector(`[data-market-metric="${state.metric}"]`)?.focus();return;}
  if(b.dataset.marketAction==='more'){state.limit+=40;playerResults();section.querySelector('[data-market-action="more"]')?.focus();}
  if(b.dataset.marketAction==='events'){state.eventLimit+=20;render();section.querySelector('[data-market-action="events"]')?.focus();}
 });
 function observe(){const next=document.body.dataset.section==='market';if(next&&!active){active=true;load();}else if(!next&&active){active=false;sequence++;section.setAttribute('aria-busy','false');}}
 new MutationObserver(observe).observe(document.body,{attributes:true,attributeFilter:['data-section']});
 document.addEventListener('visibilitychange',()=>{if(active&&!document.hidden)load();});
 section.addEventListener('toggle',e=>{if(e.target.matches('details.market-price')&&e.target.open)section.querySelectorAll('details.market-price[open]').forEach(other=>{if(other!==e.target)other.open=false;});},true);
 section.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.player){const id=state.player;togglePlayer(id);section.querySelector(`[data-market-player="${id}"]`)?.focus();}if(e.key==='Escape')section.querySelectorAll('details.market-price[open]').forEach(detail=>{detail.open=false;detail.querySelector('summary').focus();});});
 window.CubanLeagueMarket={showTeam,read};observe();
})();
