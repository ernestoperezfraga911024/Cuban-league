/* Public history is loaded only when opened; club and metric changes use local data. */
(() => {
 'use strict';
 const section=document.getElementById('forecasts'),panel=document.getElementById('forecastHistoryPanel');if(!section||!panel)return;
 const $=id=>document.getElementById(id),core=window.CubanForecastHistoryCore,round=window.CubanForecastRoundCore,teams=round.config.teams;
 const view=window.CubanForecastPitch,list=el('div',null,'forecast-club-list fh-clubs');
 const summaryColumns='team,fixture_key,season,matchday,home,away,kickoff_at,status,hits,verification_stage,prediction_published_at,published_at';
 const detailColumns=summaryColumns+',prediction,cutoff_at,official_starters,correct_ids,missed_ids,unexpected_starters,verified_at,source_url';
 let selected='real-madrid',matchday=null,followLatest=true,metric='round',active=false,sequence=0,controller,catalog=null,summaries=null,details=[];
 const requested=new URL(location.href).searchParams.get('forecast_team');if(teams.some(t=>t.id===requested))selected=requested;
 const club=id=>teams.find(t=>t.id===id),date=value=>value?new Intl.DateTimeFormat('es',{dateStyle:'short',timeStyle:'short',timeZone:'America/New_York'}).format(new Date(value))+' Miami':'Pendiente';
 function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
 function crest(team,button){const img=el('img');img.src=team.crest;img.alt='';img.width=28;img.height=32;img.decoding='async';img.addEventListener('error',()=>{img.remove();button.classList.add('fp-no-crest');},{once:true});return img;}
 function clubScores(){
  for(const button of $('forecastHistoryClubs').querySelectorAll('[data-history-team]')){
   const stats=core.aggregate(summaries||[],button.dataset.historyTeam,metric==='round'?matchday:null),score=button.querySelector('.fh-club-score');score.textContent=core.percentage(stats.percentage);
   button.setAttribute('aria-pressed',String(button.dataset.historyTeam===selected));
   button.setAttribute('aria-label',club(button.dataset.historyTeam).name+', '+(stats.matches?score.textContent+' de acierto, '+stats.matches+' partidos evaluados':'sin partidos evaluados'));
   button.title=stats.matches?stats.hits+'/'+stats.total+' titulares · '+stats.matches+' partidos':'Pendiente de comparación';
  }
  reveal();
  $('forecastHistoryMetricNote').textContent=metric==='round'?'Acierto por partido'+(matchday?' · Jornada '+matchday:''):'Por partido · Acumulado desde la J13 · Solo partidos evaluados';
 }
 function note(text){$('forecastHistoryStatus').textContent=text;}
 function historicalPitch(row){
  const {prediction}=row;
  const {pitch,field}=view.pitchFrame(club(row.team).name,prediction.formation,'Pronóstico guardado de '+club(row.team).name);
  field.classList.add('fh-field');
  const evaluated=row.status==='evaluated';
  for(const slots of round.lines(prediction.formation).reverse()){
   const line=el('div',null,'fp-line');line.dataset.size=slots.length;
   for(const slot of slots){
    const player=prediction.players.find(x=>x.slot===slot);
    const state=evaluated?(row.correct_ids.includes(player.id)?'hit':'miss'):'pending';
    const node=el('div',null,'fp-player fh-player fh-'+state);
    const photo=view.portrait(player,catalog);photo.classList.add('fh-portrait');
    photo.querySelector('.fp-initials').classList.add('fh-initials');
    node.append(photo);
    if(evaluated){
     const badge=el('span',state==='hit'?'✓':'×','fh-result');
     badge.setAttribute('aria-hidden','true');node.append(badge);
    }
    const prob=el('b',player.probability+'%','fp-prob fh-original-prob');
    prob.append(el('span',' previsto','fh-sr'));
    node.append(prob,el('span',player.name,'fp-name'),el('span',state==='hit'?'Acierto: fue titular':state==='miss'?'Fallo: no fue titular':'Pendiente de verificar','fh-sr'));
    line.append(node);
   }
   field.append(line);
  }
  const legend=el('p',null,'fh-legend');
  legend.append(el('span','% de titularidad previsto'));
  if(evaluated)legend.append(el('span','✓ Acierto','fh-positive'),el('span','× No fue titular','fh-negative'));
  pitch.append(legend);
  return pitch;
 }
 function differences(row){
  const block=el('div',null,'fh-differences');
  const missed=row.missed_ids.map(id=>row.prediction.players.find(p=>p.id===id));
  for(const [label,players,cls] of [['No fueron titulares',missed,'fh-negative'],['Titulares no previstos',row.unexpected_starters,'fh-positive']]){
   const group=el('section');group.append(el('h4',label,cls));
   for(const player of players){
    const line=el('div',null,'fh-difference');
    line.append(view.portrait(player,catalog),el('span',player.name));group.append(line);
   }
   block.append(group);
  }
  return block;
 }
 function results(row){
  const side=el('section',null,'fh-result-panel'),evaluated=row.status==='evaluated';
  side.append(el('span','ACIERTOS DEL PRONÓSTICO','fp-eyebrow'),el('strong',evaluated?core.percentage(100*row.hits/11):'—','fh-accuracy'));
  if(evaluated){
   side.append(el('p',row.hits+' de 11 titulares','fh-count'));
   const bar=el('div',null,'fh-score-bar');bar.setAttribute('aria-hidden','true');
   for(let n=0;n<11;n++)bar.append(el('i',null,n<row.hits?'fh-hit':'fh-miss'));
   const counts=el('div',null,'fh-counts');
   counts.append(el('span','✓ '+row.hits+(row.hits===1?' acierto':' aciertos'),'fh-positive'),el('span','× '+(11-row.hits)+(row.hits===10?' fallo':' fallos'),'fh-negative'));
   side.append(bar,counts);
   if(row.missed_ids.length)side.append(el('h3','Diferencias con el once oficial'),differences(row));
   else side.append(el('p','Los once jugadores previstos fueron titulares.','fh-positive'));
   const link=el('a','Ver once confirmado en FutbolFantasy','fp-link');link.href=core.sourceUrl(row.source_url);link.target='_blank';link.rel='noopener noreferrer';side.append(link);
  }else{
   side.append(el('p',row.status==='no_prediction'?'No se conserva un pronóstico válido anterior al cierre preventivo. Se excluye del porcentaje de acierto.':'Se comparará cuando se verifiquen los once titulares. La ausencia de datos no cuenta como fallo.','fp-meta'));
  }
  const cumulative=core.aggregate(summaries||[],selected),total=el('div',null,'fh-total');
  total.append(el('span','Acumulado desde la J13'),el('strong',core.percentage(cumulative.percentage)),el('small',cumulative.matches+' partidos evaluados'+(cumulative.initial?' · '+cumulative.initial+' con revisión final pendiente':'')));
  side.append(total);return side;
 }
 function render(){
  clubScores();const host=$('forecastHistoryBody');host.replaceChildren();const row=details.find(r=>r.team===selected);
  if(panel.getAttribute('aria-busy')==='true'&&!summaries)return;
  window.CubanComparison?.show($('forecastComparison'),matchday,selected,club(selected).name,sequence,controller.signal);
  if(!row){
   const message=matchday===null?'Todavía no hay historial público para esta temporada.':'Todavía no hay historial público de '+club(selected).name+' para esta jornada.';
   host.append(el('p',message,'fh-empty'));return;
  }
  core.detail(row);
  const card=el('article',null,'fp-card fp-live fh-card');
  const header=view.matchHeader(row,[club(row.home),club(row.away)]);
  const label=row.status==='pending'?'Pendiente de once confirmado':row.status==='no_prediction'?'Sin pronóstico comparable':row.verification_stage==='final'?'Comparación final verificada':'Comparación inicial · pendiente de revisión final';
  header.append(el('p',label,'fh-state'));card.append(header);
  const layout=el('div',null,'fh-layout');
  if(row.prediction)layout.append(historicalPitch(row));else layout.classList.add('fh-no-pitch');
  layout.append(results(row));card.append(layout);
  if(row.matchday>=17&&window.CubanDiscipline){
   const section=el('details',null,'cl-past'),content=el('section',null,'cl-discipline');
   section.append(el('summary','Disciplina · J'+row.matchday),content);card.append(section);
   section.addEventListener('toggle',()=>{if(section.open&&!content.children.length)window.CubanDiscipline.mount(content,card,row,catalog,true);});
  }
  const foot=el('div',null,'fp-evidence fh-evidence'),dates=el('details');
  dates.append(el('summary','Fechas de publicación y verificación'),el('p','Publicación del pronóstico · '+date(row.prediction_published_at)),el('p','Cierre preventivo · '+date(row.cutoff_at)+' · Como máximo, dos horas antes del partido.'),el('p','Inicio del partido · '+date(row.kickoff_at)),el('p','Consulta del once oficial · '+date(row.verified_at)));
  const explanation=el('details');
  explanation.append(el('summary','Cómo se mide el acierto'),el('p','Se conserva el último pronóstico publicado antes del cierre preventivo. Cada titular acertado suma uno de los once aciertos posibles. Entrar desde el banquillo no cuenta. El acumulado incluye todos los partidos evaluados. Los porcentajes del campo indican la probabilidad de titularidad que tenía cada jugador al publicar el pronóstico.'));
  foot.append(dates,explanation);card.append(foot);host.append(card);
 }
 async function request(columns,signal,day){const config=window.CUBAN_LEAGUE_SUPABASE;if(!config?.url||!config.publishableKey)throw Error('Conexión no disponible');const url=new URL(config.url+'/rest/v1/forecast_history_public');const params={select:columns,season:'eq.2026-27',order:'matchday.asc,team.asc',limit:day===undefined?'521':'21'};if(day!==undefined)params.matchday='eq.'+day;url.search=new URLSearchParams(params);const r=await fetch(url,{headers:{apikey:config.publishableKey},cache:'no-store',signal});if(!r.ok)throw Error('No se pudo leer el historial');return r.json();}
 // Advanced fixtures can belong to a later numbered round. A later verification
 // also must not displace a more recent forecast.
 function latestRound(rows){
  let newest=null;
  for(const field of ['prediction_published_at','published_at','kickoff_at']){
   for(const row of rows){
    const time=Date.parse(row[field]);
    if(Number.isFinite(time)&&(!newest||time>newest.time||(time===newest.time&&row.matchday>newest.day)))newest={day:row.matchday,time};
   }
   if(newest)return newest.day;
  }
  return null;
 }
 async function load(){
  controller?.abort();controller=new AbortController();
  const current=++sequence,abort=controller,timeout=setTimeout(()=>abort.abort(),15000);
  details=[];summaries=null;$('forecastComparison')?.replaceChildren();$('forecastHistoryBody').replaceChildren();clubScores();note('Consultando el historial publicado.');$('forecastPublicReload').disabled=true;panel.setAttribute('aria-busy','true');
  try{
   const summary=await request(summaryColumns,abort.signal);
   if(current!==sequence||!active)return;
   core.rows(summary);
   if(followLatest)matchday=latestRound(summary);
   $('forecastHistoryRound').value=matchday===null?'':String(matchday);
   const day=matchday;
   const full=day===null?[]:await request(detailColumns,abort.signal,day);
   if(current!==sequence||!active)return;
   core.rows(full,true);if(full.length>20||full.some(r=>r.matchday!==day))throw Error('Jornada incorrecta');
   if(!catalog&&full.length)try{catalog=await window.CubanLeaguePlayerCatalog.load();}catch{/* Initials preserve player identity. */}
   if(current!==sequence||!active)return;
   summaries=summary;details=full;render();
   note(day===null?'Aún no hay jornadas publicadas.':'Jornada '+day+' · '+full.filter(r=>r.status==='evaluated').length+' equipos evaluados · '+full.filter(r=>r.status==='pending').length+' pendientes'+(full.some(r=>r.status==='no_prediction')?' · '+full.filter(r=>r.status==='no_prediction').length+' sin pronóstico comparable':''));
  }catch{if(current===sequence&&active){summaries=null;details=[];clubScores();$('forecastHistoryBody').replaceChildren();note('No se pudo verificar el historial. Pulsa Actualizar para reintentar.');}}
  finally{clearTimeout(timeout);if(current===sequence){$('forecastPublicReload').disabled=false;panel.setAttribute('aria-busy','false');}}
 }
 function chooseView(name){document.body.dataset.forecastView=name;const history=name==='history';$('forecastCurrentPanel').hidden=history;panel.hidden=!history;$('forecastViewCurrent').setAttribute('aria-pressed',String(!history));$('forecastViewHistory').setAttribute('aria-pressed',String(history));$('forecastPublicTitle').textContent=history?'Historial de alineaciones':'Alineaciones probables';$('forecastPublicSubtitle').textContent=history?'LaLiga 2026/27 · Desde la jornada 13':'El once previsto, jugador a jugador.';}
 function observe(){const next=document.body.dataset.section==='forecasts'&&document.body.dataset.forecastView==='history';if(next&&!active){active=true;followLatest=true;matchday=null;$('forecastHistoryRound').value='';load();}else if(!next&&active){active=false;sequence++;controller?.abort();summaries=null;details=[];$('forecastHistoryBody').replaceChildren();clubScores();$('forecastPublicReload').disabled=false;panel.setAttribute('aria-busy','false');}}
 const latest=el('option','Última jornada');latest.value='';$('forecastHistoryRound').append(latest);
 for(let n=13;n<=38;n++){const option=el('option','Jornada '+n);option.value=String(n);$('forecastHistoryRound').append(option);}
 for(const team of [...teams].sort((a,b)=>a.name.localeCompare(b.name,'es'))){const button=el('button');button.type='button';button.dataset.historyTeam=team.id;button.setAttribute('aria-controls','forecastHistoryBody');button.append(el('strong','—','fh-club-score'),crest(team,button),el('span',team.name,'fh-club-name'));button.addEventListener('click',()=>document.dispatchEvent(new CustomEvent('forecast:team-selected',{detail:{team:team.id}})));list.append(button);}
 const reveal=view.clubRail($('forecastHistoryClubs'),list);
 $('forecastHistoryRound').addEventListener('change',()=>{const value=$('forecastHistoryRound').value;followLatest=!value;matchday=value?Number(value):null;if(active)load();});
 for(const [id,value] of [['forecastHistoryThisRound','round'],['forecastHistoryAccumulated','all']])$(id).addEventListener('click',()=>{metric=value;$('forecastHistoryThisRound').setAttribute('aria-pressed',String(value==='round'));$('forecastHistoryAccumulated').setAttribute('aria-pressed',String(value==='all'));clubScores();});
 $('forecastViewCurrent').addEventListener('click',()=>chooseView('current'));$('forecastViewHistory').addEventListener('click',()=>chooseView('history'));
 $('forecastPublicReload').addEventListener('click',()=>{if(active)load();});document.addEventListener('visibilitychange',()=>{if(active&&!document.hidden)load();});
 document.addEventListener('forecast:team-selected',e=>{if(teams.some(t=>t.id===e.detail?.team)){selected=e.detail.team;if(active)render();}});
 new MutationObserver(observe).observe(document.body,{attributes:true,attributeFilter:['data-section','data-forecast-view']});chooseView('current');clubScores();observe();
})();
