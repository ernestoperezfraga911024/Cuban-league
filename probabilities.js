/* Loaded only inside Clasificación → Probabilidades. Reads aggregates, never simulates. */
(()=>{
 'use strict';
 if(window.CubanProbabilities)return;
 const feed='https://raw.githubusercontent.com/ernestoperezfraga911024/Cuban-league/probabilities-feed/probabilities.json';
 const keys=['title','podium','down'],labels=['Campeón','Podio','Descenso'],captions=['de ser campeón','de subir al podio','de descender'];
 const escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const num=x=>x.toLocaleString('es-ES',{maximumFractionDigits:1});
 const pct=(v,exact=false)=>v===0&&exact?'0%':v===100000&&exact?'100%':v<100?'&lt;0,1%':v>99900?'&gt;99,9%':num(v/1000)+'%';
 const date=x=>new Intl.DateTimeFormat('es',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'America/New_York'}).format(new Date(x));
 const day=d=>Number.isInteger(d)&&d>=1&&d<=38;
 const count=n=>Number.isInteger(n)&&n>=0&&n<=100000;
 const schedule='Actualización semanal los martes a las 3:00 p. m. de Miami.';
 let metric=0,direction=1,expanded=false,detail=null,help=false,host,people,rows,status;
 let sequence=0,inflight=null,cache=null,model=null,readAt=0,local=false;
 function valid(p){
  return p?.model==='2026-27.1'&&p.season==='2026/27'&&p.runs===100000&&people.length===19&&p.teams?.length===19&&
   /^[a-f0-9]{64}$/.test(p.revision)&&Number.isFinite(Date.parse(p.generated))&&(!p.market||Number.isFinite(Date.parse(p.market)))&&
   Array.isArray(p.closed)&&p.closed.length>=4&&Array.isArray(p.partial)&&p.partial.every(day)&&
   p.closed.every((d,i)=>day(d)&&(i===0||d>p.closed[i-1]))&&new Set([...p.closed,...p.partial]).size===p.closed.length+p.partial.length&&
   p.history?.length===p.closed.length-3&&p.history.every((h,i)=>h.day===p.closed[i+3]&&h.values?.length===19&&
    h.values.every(v=>v.length===3&&v.every(count)&&v[0]<=v[1]&&v[1]+v[2]<=100000)&&
    [1,3,4].every((k,j)=>h.values.reduce((s,v)=>s+v[j],0)===k*100000))&&
   p.teams.every((r,i)=>r.id===people[i].id&&Number.isInteger(r.mode)&&r.mode>=1&&r.mode<=19&&count(r.saved)&&
    Number.isInteger(r.current)&&Number.isFinite(r.avg)&&Number.isFinite(r.next)&&r.range?.length===3&&r.range.every(Number.isInteger)&&
    r.range[0]<=r.range[1]&&r.range[1]<=r.range[2]&&keys.every((key,j)=>r[key]===p.history.at(-1).values[i][j]));
 }
 async function read(url,verify=valid){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6500);
  try{
   const res=await fetch(url,{cache:'no-store',credentials:'omit',signal:controller.signal});
   if(!res.ok)throw Error();
   const text=await res.text();
   if(text.length>60000)throw Error();
   const p=JSON.parse(text);
   if(!verify(p))throw Error();
   return p;
  }finally{clearTimeout(timer);}
 }
 async function load(force){
  if(inflight)return inflight;
  if(!force&&cache&&Date.now()-readAt<180000)return cache;
  inflight=(async()=>{
   try{cache=await read(feed);local=false;}
   catch{local=true;if(!cache)cache=await read('data/probabilities.json');}
   readAt=Date.now();return cache;
  })().finally(()=>{inflight=null;});
  return inflight;
 }
 async function revision(){
  const days=[...new Set(rows.map(r=>r.matchday))].sort((a,b)=>a-b);
  const map=new Map(rows.map(r=>[r.matchday+'|'+r.participantName,r]));
  if(rows.length!==days.length*people.length||map.size!==rows.length)return '';
  const input=days.map(d=>[d,...people.map(p=>{
   const r=map.get(d+'|'+p.name);
   return r&&[r.points,r.goals,r.cleanSheets,+r.negativeBalanceNoScore,+r.hasPostponedMatches,r.updatedAt];
  })]);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(input)));
  return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
 }
 function state(message,retry=true){
  model=null;
  const note=document.createElement('p');note.setAttribute('role','status');note.textContent=message;
  host.replaceChildren(note);
  if(retry){
   const button=document.createElement('button');button.type='button';button.textContent='Consultar de nuevo';
   button.dataset.prob='retry';host.append(button);
  }
 }
 const portrait=p=>'<img width="32" height="32" alt="" src="'+escape(p.shield)+'">';
 const icon=idx=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+[
  '<path d="M6 3h12v5a6 6 0 0 1-12 0zM6 5H2c0 5 2 7 5 7m11-7h4q0 7-5 7M12 14v6m-5 1h10"/>',
  '<path d="M9 21V4h6v17M2 21V10h7m6 4h7v7H2"/>',
  '<path d="M12 2v15m-6-6 6 6 6-6M4 22h16"/>'
 ][idx]+'</svg>';
 function evolution(i){
  const points=model.history.map(h=>[h.day,h.values[i][metric]]);
  if(points.length<2)return '';
  const max=Math.max(1,...points.map(a=>a[1]/1000)),scale=Math.min(100,Math.ceil(max/5)*5);
  const pos=points.map(([d,n],k)=>[6+k*288/(points.length-1),71-65*n/1000/scale]);
  const dots=pos.map(([x,y],k)=>'<circle cx="'+x+'" cy="'+y+'" r="'+(k===pos.length-1?3.6:2.1)+'"><title>J'+points[k][0]+' · '+pct(points[k][1])+'</title></circle>').join('');
  const line=pos.map(a=>a.join(',')).join(' ');
  return `<div class="pb-evolution"><b>${labels[metric]} · Evolución</b><svg viewBox="0 0 300 78" role="img" aria-label="${points.map(([d,v])=>'J'+d+' '+pct(v)).join(', ')}">
   <path d="M6 6H294M6 38H294M6 71H294" stroke="currentColor" opacity=".18"/>
   <polygon points="6,71 ${line} 294,71" opacity=".09"/><polyline points="${line}" stroke="currentColor" fill="none" stroke-width="2" stroke-linejoin="round"/>${dots}</svg>
   <div><span>J${points[0][0]} · ${pct(points[0][1])}</span><span>J${points.at(-1)[0]} · ${pct(points.at(-1)[1])}</span></div></div>`;
 }
 function breakdown(i){
  const r=model.teams[i];
  const diff=r.next-r.avg;
  return `<section class="pb-detail" id="pbDetail${i}" aria-label="Proyección de ${escape(people[i].name)}">
   <div class="pb-pair"><div>Puesto más probable<b>${r.mode}.º</b></div><div>Rango de puntos (80 %)<b>${r.range[0]} – ${r.range[2]}</b></div></div>
   <p>${r.current} puntos acumulados. Mediana final de ${r.range[1]} puntos.${model.closed.length<38?' Para la próxima jornada completa se estiman '+num(r.next)+' puntos, '+(Math.abs(diff)<0.1?'en línea con su media.':num(Math.abs(diff))+(diff>0?' por encima':' por debajo')+' de su media de '+num(r.avg)+'.'):''}</p>
   ${evolution(i)}
   ${r.saved?'<p>La protección de Champions le salva en el '+pct(r.saved)+' de las simulaciones.</p>':''}
   ${model.history.some(h=>h.rebuilt)?'<small>La serie incluye fechas reconstruidas con las jornadas cerradas hasta cada corte, sin la plantilla actual.</small>':''}
  </section>`;
 }
 function render(focus){
  if(!model||!host)return;
  const sorted=people.map((_,i)=>i).sort((a,b)=>direction*(model.teams[b][keys[metric]]-model.teams[a][keys[metric]])||model.teams[b].current-model.teams[a].current||a-b);
  const viewer=window.CubanLeagueViewer?.getChoice()?.participantId;
  const chosen=people.findIndex(p=>p.id===viewer);
  const i=detail??(chosen>=0?chosen:sorted[0]),person=people[i],current=model.teams[i][keys[metric]];
  const prior=model.history.at(-2),diff=prior?(current-prior.values[i][metric])/1000:0;
  const line=prior?(Math.abs(diff)<0.05?'Sin cambio':(diff>0?'↗ ':'↘ ')+num(Math.abs(diff))+' pp')+' desde la J'+prior.day:'Primera proyección';
  const exact=model.closed.length===38&&(metric!==2||model.draw);
  const list=expanded?sorted:sorted.slice(0,7);
  const dated=Date.now()-Date.parse(model.checkedAt||model.generated)>(7*24+1)*3600000;
  host.dataset.metric=keys[metric];
  host.innerHTML=`<div class="pb-head"><span>PRIMERA DIVISIÓN · ${model.closed.length} DE 38 CERRADAS</span>
   <h2>Probabilidades</h2><button type="button" data-prob="info" aria-expanded="${help}" aria-controls="pbInfo" aria-label="Cómo se calcula"><span>i</span></button></div>
   <div id="pbInfo" ${help?'':'hidden'}>
    <b>100.000 temporadas simuladas</b>
    <p>Se mantienen tus puntos y los desempates por goles y porterías a cero. Se estiman las fechas restantes según el rendimiento de la temporada, las últimas 5 y 10 jornadas, la regularidad, el capitán y los resultados históricos.</p>
    <p>${model.market?'Plantillas del '+date(model.market)+' (Miami). Su peso disminuye cada jornada. Se usan las previsiones de titularidad y bajas disponibles para el corto plazo.':'Sin plantilla reciente. Se usa el rendimiento publicado.'}</p>
    <p>El podio incluye al campeón. Bajan cuatro. Si el campeón de Champions acaba del 16.º al 19.º, baja el 15.º en su lugar. ${model.draw?'':'Los cruces de Champions se simulan hasta conocer el cuadro.'}</p>
    <p>Las variaciones son puntos porcentuales (pp). Los porcentajes son estimaciones experimentales. Toca un nombre para ver su evolución.</p>
    <small>Calculado el ${date(model.generated)} (Miami). ${schedule}</small>
   </div>
   ${local||dated?'<div class="pb-notice">Última proyección verificada · '+date(model.generated)+' Miami <button data-prob="retry" type="button">Actualizar</button></div>':''}
   <div class="pb-hero"><div class="pb-person">${portrait(person)}<b>${escape(person.name)}</b></div>
    <strong>${pct(current,exact)}</strong><span>${captions[metric]}</span>
    <small>${line}</small></div>
   <div class="pb-heading"><h3>Proyección final</h3><small>${model.partial.length?model.partial.map(d=>'J'+d+' parcial').join(' · '):'100.000 simulaciones'}</small></div>
   <div class="pb-grid pb-labels"><span>Participante</span>${labels.map((l,k)=>`<button type="button" data-prob="sort${k}" aria-pressed="${metric===k}" aria-label="Ordenar por ${l}${metric===k?(direction===1?', de mayor a menor':', de menor a mayor'):''}">${icon(k)}<span>${l}${metric===k?(direction===1?' ↓':' ↑'):''}</span></button>`).join('')}</div>
   ${list.map(j=>`<button type="button" data-prob="person${j}" class="pb-grid pb-player${i===j?' pb-chosen':''}" aria-expanded="${detail===j}" ${detail===j?'aria-controls="pbDetail'+j+'"':''}>
    <span class="pb-person">${portrait(people[j])}<b>${escape(people[j].name)}</b></span>${keys.map((key,k)=>'<span aria-label="'+labels[k]+' '+pct(model.teams[j][key],model.closed.length===38&&(k!==2||model.draw))+'">'+pct(model.teams[j][key],model.closed.length===38&&(k!==2||model.draw))+'</span>').join('')}</button>${detail===j?breakdown(j):''}`).join('')}
   <button type="button" data-prob="all" aria-expanded="${expanded}" class="pb-all">${expanded?'Ver menos ⌃':'Ver los 19 participantes ﹀'}</button>
   <p class="pb-footer">Estimación experimental · 100.000 simulaciones${model.partial.length?'<br>Se conservan los puntos parciales y se estima solo lo pendiente.':''}</p>`;
  if(focus)host.querySelector('[data-prob="'+focus+'"]')?.focus({preventScroll:true});
 }
 // Matchday snapshots are independent of the season revision. Live results
 // may change after kickoff, but the saved ordering never changes with them.
 const roundFeed=feed.replace('/probabilities.json','/matchdays-calibrated.json');
 const query=new URLSearchParams(window.location.search);
 let scope=query.get('section')==='current'&&query.get('view')==='pronosticos'?'round':'season';
 let weekly,archive,archiveAt=0,archiveLocal=false,roundRequest,selectedDay=null,original=false;
 const points=x=>x.toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2});
 function validTeams(teams,withSlots){
  return Array.isArray(teams)&&teams.length===19&&teams.every((r,i)=>r.id===people[i].id&&
   (!withSlots||Number.isInteger(r.slots)&&r.slots>=1&&r.slots<=11)&&
   Number.isFinite(r.points)&&Math.abs(r.points)<1000&&count(r.win)&&count(r.podium)&&r.win<=r.podium)&&
   teams.reduce((s,r)=>s+r.win,0)===100000&&teams.reduce((s,r)=>s+r.podium,0)===300000;
 }
 function validArchive(p){
  const ids=new Set();
  return p?.season==='2026/27'&&p.runs===100000&&people.length===19&&
   Array.isArray(p.rounds)&&p.rounds.length>0&&p.rounds.length<=22&&p.rounds.every(d=>
    day(d.day)&&d.day>=17&&!ids.has(d.day)&&ids.add(d.day)&&d.method==='xi-calibrated'&&
    Date.parse(d.saved)<Date.parse(d.kickoff)&&Date.parse(d.kickoff)-Date.parse(d.saved)<=30*3600000&&
    validTeams(d.teams,true)&&(!d.previous||d.day===17&&Date.parse(d.previous.saved)<Date.parse(d.saved)&&
     validTeams(d.previous.teams,true))&&(!d.control||d.day===17&&Date.parse(d.control.saved)<Date.parse(d.saved)&&
     validTeams(d.control.teams,false)));
 }
 function rankTeams(teams){
  return teams.map((t,i)=>({...t,person:people[i]}))
   .sort((a,b)=>b.points-a.points||b.win-a.win||a.id-b.id)
   .map((t,i)=>({...t,rank:i+1}));
 }
 function compareMethods(item,result){
  if(!item.control)return '';
  function errors(label,picks){
   let ranks=0,pts=0;
   result.forEach((t,i)=>{
    const pick=picks.find(p=>p.id===t.id);
    ranks+=Math.abs(pick.rank-i-1);
    pts+=Math.abs(pick.points-t.actual);
   });
   return '<p><b>'+label+'</b> · '+points(ranks/result.length)+' puestos · '+points(pts/result.length)+' pts</p>';
  }
  return '<details class="pr-method pr-comparison"><summary>Comparar las fórmulas de la J17</summary>'+
   '<p>Error medio por participante, sin compensar los fallos por encima y por debajo. Cuanto menor, mejor.</p>'+
   errors('Once ajustado',result)+(item.previous?errors('Once sin ajuste',rankTeams(item.previous.teams)):'')+
   errors('Anterior 60/40',rankTeams(item.control.teams))+
   '<p>Las previsiones se guardaron antes del primer partido.</p></details>';
 }
 async function loadArchive(force){
  if(!force&&archive&&Date.now()-archiveAt<180000)return;
  if(!roundRequest)roundRequest=(async()=>{
   try{
    const data=await read(roundFeed,validArchive);
    if(archive&&archive.rounds.some(prev=>!data.rounds.some(d=>d.day===prev.day)))throw Error();
    archive=data;archiveLocal=false;
   }catch{
    if(!archive)archive=await read('data/matchdays-calibrated.json',validArchive);
    archiveLocal=true;
   }
   archiveAt=Date.now();
  })().finally(()=>{roundRequest=null;});
  return roundRequest;
 }
 function roundTable(focus){
  if(!archive||scope!=='round'||status!=='ready')return;
  const rounds=archive.rounds.slice().sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff));
  const item=rounds.find(d=>d.day===selectedDay)||rounds[0];
  const {day:d,teams}=item;
  const viewer=window.CubanLeagueViewer?.getChoice()?.participantId;
  const projected=rankTeams(teams);
  const live=rows.filter(r=>r.matchday===d);
  const complete=live.length===19&&people.every(p=>live.some(r=>r.participantName===p.name))&&
   live.every(r=>Number.isInteger(r.points)&&Number.isInteger(r.goals)&&Number.isInteger(r.cleanSheets));
  const provisional=live.some(r=>r.hasPostponedMatches||r.matchdayPhase);
  const result=complete?weekly(d).map((row,i)=>{
   const t=projected.find(t=>t.id===row.id);
   return {...t,actual:row.points,move:t.rank-i-1};
  }):[];
  const comparing=complete&&!original;
  const final=comparing&&!provisional;
  const list=comparing?result:projected;
  const top=list[0],mode=comparing?(final?'Resultado final':'Provisional'):'Pronóstico';
  const exact=result.filter(t=>t.move===0).length;
  const hits=result.slice(0,3).filter(t=>t.rank<=3).length;
  const best=result.slice().sort((a,b)=>b.move-a.move)[0];
  const movement=n=>n===0?'<span class="pr-equal" aria-label="Puesto exacto">✓</span>':
    '<span class="'+(n>0?'pr-up':'pr-down')+'" aria-label="'+(n>0?'Subió ':'Bajó ')+Math.abs(n)+'">'+(n>0?'↑':'↓')+Math.abs(n)+'</span>';
  const badge=final?'Ganador de la jornada':comparing?'Líder provisional':'Primero en la previsión';
  const hint=!complete?(live.length?'Faltan resultados. La comparación espera a los 19 participantes.':
   '100 % del once estimado, con el capitán incluido. Al cierre verás la comparación con el resultado real.'):
   provisional?'La jornada sigue abierta. Los aciertos se calcularán al cierre.':
   comparing?'Las flechas indican los puestos ganados o perdidos respecto al pronóstico.':'Previsión original, guardada antes del primer partido.';
  host.dataset.metric='round';
  host.innerHTML=`<div class="pr-head">
   <div><small>PRIMERA DIVISIÓN · ${mode.toUpperCase()}</small><h2>Jornada ${d}</h2></div>
   ${rounds.length>1?`<select id="prDay" aria-label="Elegir jornada">${rounds.map(r=>'<option value="'+r.day+'" '+(r.day===d?'selected':'')+'>J'+r.day+'</option>').join('')}</select>`:''}
   </div>
   ${archiveLocal?'<div class="pb-notice">Última copia disponible <button type="button" data-prob="retry">Actualizar</button></div>':''}
   ${complete?`<div class="pr-toggle"><button type="button" data-prob="original" aria-pressed="${!comparing}">Pronóstico</button><button type="button" data-prob="actual" aria-pressed="${comparing}">${provisional?'Provisional':'Resultado final'}</button></div>`:''}
   <div class="pr-lead">${portrait(top.person)}<div><small>${badge}</small><b>${escape(top.person.name)}</b></div>
    <strong>${comparing?top.actual:points(top.points)} <small>pts</small></strong></div>
   ${final?`<div class="pr-score"><span><b>${exact}/19</b> puestos exactos</span><span><b>${hits}/3</b> en el podio</span></div>
    ${best.move>0?`<p class="pr-surprise">${escape(best.person.name)} superó el pronóstico por ${best.move} ${best.move===1?'puesto':'puestos'}.</p>`:''}`:''}
   ${final?compareMethods(item,result):''}
   <p class="pr-note">${hint}</p>
   <table class="pr-table" aria-label="${mode} de la jornada ${d}">
    <thead><tr><th scope="col">#</th><th scope="col">Participante</th>
     ${(comparing?(final?['Previsto','Pts','Cambio']:['Puesto prev.','Pts prev.','Pts']):['Pts','Ganar','Podio']).map(t=>'<th scope="col">'+t+'</th>').join('')}</tr></thead>
    <tbody>${list.map((t,i)=>`<tr class="${viewer===t.id?'pb-chosen':''}">
     <td>${i+1}</td><th scope="row"><span class="pb-person">${portrait(t.person)}<b>${escape(t.person.name)}${!comparing&&t.slots<11?'<small class="pr-slots">'+t.slots+' de 11 evaluados</small>':''}</b></span></th>
     ${final?`<td>${t.rank}.º<small>${points(t.points)}</small></td><td>${t.actual}</td><td>${movement(t.move)}</td>`:
      comparing?`<td>${t.rank}.º</td><td>${points(t.points)}</td><td>${t.actual}</td>`:
      `<td>${points(t.points)}</td><td>${pct(t.win)}</td><td>${pct(t.podium)}</td>`}
    </tr>`).join('')}</tbody>
   </table>
   <details class="pr-method"><summary>Cómo se calcula</summary>
    <p>El 100 % de los puntos sale del once estimado por el Director Deportivo, incluido el multiplicador del capitán. Cada plaza sin cubrir aporta cero. El historial del participante no suma ni resta puntos.</p>
    <p>Desde 12 puntos, cada actuación cuenta una sola vez. Para estimar con qué frecuencia se repite y cuántos puntos puede dar, se compara al futbolista con otros de su posición. Se conservan los ceros y los negativos. El multiplicador del capitán se aplica después del ajuste.</p>
    <p>Para calcular la probabilidad de ganar y de subir al podio se simulan 100.000 jornadas con los posibles puntos de cada futbolista. Los empates simulados se resuelven al azar. El podio incluye al ganador.</p>
    <p>La tabla se ordena por puntos previstos, luego por probabilidad de ganar y por identificador. La alineación real puede cambiar. El saldo es privado y solo se aplica el cero cuando Mister lo confirma.</p>
    <p>El resultado se ordena igual que en Jornada. Un puesto exacto coincide con el previsto. El acierto de podio cuenta a quienes terminaron entre los tres primeros, en cualquier orden.</p>
   </details>
   <p class="pb-footer">Pronóstico guardado el ${date(item.saved)} · Miami<br>Primer partido el ${date(item.kickoff)} · Miami</p>`;
  const select=host.querySelector('#prDay');
  if(select)select.onchange=()=>{selectedDay=Number(select.value);original=false;roundTable('day');};
  if(focus)(focus==='day'?select:host.querySelector('[data-prob="'+focus+'"]'))?.focus({preventScroll:true});
 }
 function setupModes(){
  const modes=document.getElementById('probModes');
  modes.hidden=false;
  for(const b of modes.querySelectorAll('button')){
   b.setAttribute('aria-pressed',String(b.dataset.scope===scope));
   b.onclick=()=>{
    if(b.dataset.scope===scope)return;
    scope=b.dataset.scope;original=false;model=null;
    open(host,people,rows,status);
   };
  }
 }
 function handle(event){
  const key=event.target.closest('[data-prob]')?.dataset.prob;
  if(!key)return;
  if(key==='retry'){open(host,people,rows,status,true);return;}
  if(scope==='round'){
   original=key==='original';roundTable(key);return;
  }
  if(key==='all'){expanded=!expanded;if(!expanded)detail=null;}
  else if(key==='info')help=!help;
  else if(key.startsWith('sort')){
   const k=Number(key.at(-1));direction=k===metric?-direction:1;metric=k;detail=null;
  }else if(key.startsWith('person')){
   const index=Number(key.slice(6));detail=detail===index?null:index;
  }
  render(key);
  if(key==='all'&&!expanded)host.querySelector('.pb-heading')?.scrollIntoView({block:'start'});
  if(detail!==null)host.querySelector('.pb-detail')?.scrollIntoView({block:'nearest'});
 }
 async function open(target,participants,live,liveStatus,force=false,standings=weekly){
  host=target;people=participants;rows=live;status=liveStatus;host.onclick=handle;
  weekly=standings;setupModes();
  const token=++sequence;
  if(status==='loading')return state('Consultando resultados publicados…',false);
  if(status!=='ready'||!rows.length)return state('Se necesitan resultados publicados y una conexión activa para verificar la proyección.',false);
  if(scope==='round'){
   if(!archive||force)state('Consultando los pronósticos…',false);
   try{
    await loadArchive(force);
    if(token===sequence)roundTable();
   }catch{if(token===sequence)state('No se pudo verificar el pronóstico de la jornada.');}
   return;
  }
  if(!model||force)state('Consultando la proyección…',false);
  try{
   const version=await revision();
   if(token===sequence&&model&&model.revision!==version)state('Comprobando cambios en la clasificación…',false);
   if(token!==sequence)return;
   const data=await load(force||Boolean(cache&&cache.revision!==version));
   if(token!==sequence)return;
   if(data.revision!==version){
    readAt=0;return state('Hay cambios en la clasificación. La nueva proyección está pendiente de cálculo. '+schedule);
   }
   if(model===data&&!force)return;
   model=data;render();
  }catch{if(token===sequence)state('No se pudo verificar la proyección.');}
 }
 window.addEventListener('cuban-viewer-change',()=>{detail=null;if(scope==='round')roundTable();else render();});
 window.CubanProbabilities={open};
})();
