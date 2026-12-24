// Additional views live alongside Clubes and use its one validated season feed.
(() => {
  'use strict';
  const nav=document.getElementById('fs-navigation'), panel=document.getElementById('fs-panel');
  const core=window.CubanForecastSquadCore, round=window.CubanForecastRoundCore;
  if (!nav || !panel || !core || !round) return;
  const section=document.getElementById('forecasts');
  const clubs=new Map(round.config.teams.map(t=>[t.id,t]));
  const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
  const pct=x=>Number.isInteger(x)?x+'%':'Sin estimación';
  const club=id=>esc(clubs.get(id)?.name);
  const when=x=>new Date(x).toLocaleString('es-ES',{timeZone:'America/New_York',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const viewer=()=>window.CubanLeagueViewer?.getChoice()?.participantId;
  const labels={GK:'Portería',DF:'Defensa',MF:'Mediocampo',FW:'Ataque'};
  const memoryKey='cuban.forecast.last.v1';
  let tab='clubs', managerId=null, alerts, alertController, catalog, model, loading=true;
  let visit=[], current=[], captured=false, sinceVisit=false, mine=false, limit=20;
  let market, managers=[], prior, generation=0, controller, matchday, rounds=[];
  const chosen=()=>managers.find(m=>m.participantId===(managerId??viewer()));
  const roundLabel=()=>rounds.length===1?'J'+matchday:'<select aria-label="Elegir jornada" data-fs-round>'+
    rounds.map(n=>option(n,'J'+n,n===matchday)).join('')+'</select>';
  const currentRound=()=>rounds.length===1?model:core.models([...model.clubs.values()].filter(x=>x.payload.matchday===matchday),round.validate);
  const option=(value,label,selected)=>'<option value="'+esc(value)+'"'+(selected?' selected':'')+'>'+esc(label)+'</option>';
  function selector() {
    const who=chosen();
    if (!managers.length) return '';
    return '<select data-fs-person aria-label="Ver plantilla de un participante">'+
      (!who?option('','Elegir participante',true):'')+
      managers.map(m=>option(m.participantId,m.name,m===who)).join('')+'</select>';
  }
  function picture(p,team,crest=true) {
    const photo=catalog?.playersById.get(p.id)?.photo || p.photo;
    const physical=alerts?.get?.(core.key(team,p.id));
    const initials=p.name.split(/\s+/).slice(0,2).map(s=>s[0]).join('');
    const valid=photo && (/^catalog\/faces\/[a-z0-9-]+\.webp$/.test(photo) ||
      /^https:\/\/cdn-mister\.mundodeportivo\.com\/file\/cdn-common\/players\/\d+\.png(?:\?version=\d+)?$/.test(photo));
    return '<span class="fs-face" aria-hidden="true"><span>'+esc(initials)+'</span>'+
      (valid?'<img class="fs-photo" decoding="async" referrerpolicy="no-referrer" alt="" src="'+esc(photo)+'">':'')+
      (crest && clubs.has(team)?'<img class="fs-crest" alt="" src="'+esc(clubs.get(team).crest)+'">':'')+
      (crest && physical?'<span class="fc-health '+physical.status+'"></span>':'')+'</span>';
  }
  panel.addEventListener('error',e=>{ if (e.target.tagName==='IMG') e.target.remove(); },true);
  const delta=n=>n===null?'—':'<span class="fs-diff '+(n<0?'fs-drop':n>0?'fs-rise':'')+'">'+(n>0?'+':'')+n+' pp</span>';
  const action=x=>x.duel?'data-fs-pair="'+esc(x.id)+'" data-fs-team="'+esc(x.team)+'" aria-haspopup="dialog"':'data-fs-club="'+esc(x.team)+'"';
  const tag=x=>(x.duel || clubs.has(x.team))?'button':'div';
  function pitchPlayer(p) {
    if (!p) return '<span class="fs-vacant" aria-label="Sin titular previsto">—</span>';
    return '<button type="button" class="fs-player'+(p.probability<70?' fs-alert':'')+'" '+action(p)+
      ' title="'+esc(p.name+' · '+p.club)+'">'+picture(p,p.team)+
      '<strong>'+pct(p.probability)+'</strong><span class="fs-name">'+esc(p.name.replace(/^\p{L}\. /u,''))+'</span></button>';
  }
  function risk(x) {
    const b=x.duel?.b;
    const view=b?'Comparar alternativas':'Ver el once de '+club(x.team);
    return '<button type="button" class="fs-risk" '+action(x)+'><span class="fs-pair">'+picture(x,x.team,false)+
      '</span><span><b>'+esc(x.name)+' '+pct(x.probability)+'</b>'+
      '<span class="fs-link">'+view+'</span></span><span class="fs-next" aria-hidden="true">›</span></button>';
  }
  function playerHealth(){
    if(alerts===false)return '<p class="fs-note">No se pudo verificar el estado físico. Pulsa Actualizar.</p>';
    if(!alerts)return '';
    return '<div data-fs-alerts></div>';
  }
  function roster(s) {
    const total=s.members.length, count=s.starters.length, high=s.starters.filter(x=>x.probability>70).length;
    const changes=new Map((prior?.changes||[]).map(x=>[core.key(x.team,x.id),x.delta]));
    const gaps=11-s.onField.length;
    const header='<div class="fs-row fs-head"><h2 class="fs-wide">Mi plantilla</h2>'+selector()+'<span class="fs-system">'+roundLabel()+' · '+s.shape+'</span></div>';
    const field='<div class="fs-pitch" aria-label="Titulares probables por posición de Mister"><i></i><i></i>'+
      [...s.pitch].reverse().filter(r=>r.length).map(row=>'<div class="fs-line" data-n="'+row.length+'">'+row.map(pitchPlayer).join('')+'</div>').join('')+'</div>';
    const stats='<div class="fs-stats">'+[[total,'En plantilla'],[count,'En el once'],[high,'Más del 70%']].map(([n,t])=>'<div><b>'+n+'</b>'+t+'</div>').join('')+'</div>';
    const doubts=s.doubts.length?'<div class="fs-watch"><div class="fs-label">'+
      (s.doubts.length===1?'Un puesto en duda':s.doubts.length+' puestos en duda')+'</div>'+
      s.doubts.map(risk).join('')+'</div>':'';
    function list(items,title) {
      return items.length?'<h3>'+title+'</h3>'+items.map(x=>'<'+tag(x)+' class="fs-bench" '+action(x)+'>'+
        picture(x,x.team)+'<span><b>'+esc(x.name)+'</b><small>'+esc(x.club+' · '+x.position)+'</small></span>'+
        (changes.get(core.key(x.team,x.id))!=null?delta(changes.get(core.key(x.team,x.id))):'')+
        '<strong>'+pct(x.probability)+'</strong></'+tag(x)+'>').join(''):'';
    }
    return '<div class="fs-grid"><div>'+header+'<p class="fs-compact">'+count+' de tus '+total+' jugadores figuran en los onces probables.</p>'+field+
      (gaps?'<p class="fs-note">'+gaps+' '+(gaps===1?'plaza sin titular previsto':'plazas sin titular previsto')+' en este esquema.</p>':'')+
      '</div><div><div class="fs-label fs-wide">Titularidad prevista</div>'+stats+playerHealth()+doubts+
      list(s.others.filter(x=>x.starter),'También titulares en su club')+
      list(s.others.filter(x=>!x.starter),'Fuera del once probable')+
      '<p class="fs-note">Posiciones de Mister. Las plazas vacías no cuentan como titulares. Mercado del '+esc(when(market.capturedAt))+' · Miami.</p></div></div>';
  }
  // Reuse the same player comparison on the club pitch and the participant's squad.
  // A shared substitute can be paired with several starters, so keep every matching pair.
  const popup=document.getElementById('fs-comparison');
  let opener=null, showSheet=null, healthFor=null, pendingRender=false;
  function pairMarkup(d){
    const {a,b,p}=d,{lines,title,detail}=core.explain(d);
    const face=(x,label)=>'<div>'+picture(x,d.team,false)+'<b>'+esc(x.name)+'</b><strong>'+pct(x.probability)+
      '</strong><span class="fs-label">'+label+'</span><span data-fs-status="'+esc(x.id)+'"></span></div>';
    const table='<table class="fs-table"><thead><tr><th>Fuente</th><th>'+esc(a.name)+'</th><th>'+esc(b.name)+'</th></tr></thead><tbody>'+
      lines.map(l=>'<tr><th scope="row">'+l.name+'<small>Peso del '+l.weight+'</small></th>'+
        l.cells.map(x=>'<td><b'+(x.inferred?' class="fs-est"':'')+'>'+esc(x.label)+'</b><small>'+esc(x.note)+'</small></td>').join('')+'</tr>').join('')+'</tbody></table>';
    return '<section><div class="fs-match"><img src="'+esc(clubs.get(p.team).crest)+'" alt="">'+club(p.team)+
      '<small>'+esc(labels[a.position])+' · J'+p.matchday+'</small></div><div class="fs-compare">'+face(a,'Once probable')+
      '<i>VS</i>'+face(b,b.slot?'Otro puesto':'Alternativa')+'</div>'+
      '<details><summary>Comparar las fuentes</summary>'+table+
      (lines.some(l=>l.cells.some(x=>x.inferred))?'<p class="fs-est fs-note">* Estimación de la liga cuando la fuente no publica un porcentaje.</p>':'')+
      '<div class="fs-key"><b>'+esc(title)+'</b><p>'+esc(detail)+'</p></div></details></section>';
  }
  function refreshPopup(){
    if(!popup.open || !healthFor)return;
    for(const slot of popup.querySelectorAll('[data-fs-status]')){
      const line=window.CubanForecastContext?.healthLine(healthFor(slot.dataset.fsStatus));
      slot.replaceChildren(...(line?[line]:[]));
    }
  }
  function finish(){
    if(popup.open)return;
    const button=opener;
    opener=showSheet=healthFor=null;popup.replaceChildren();
    if(button?.isConnected)button.focus({preventScroll:true});
    if(pendingRender){pendingRender=false;render();}
  }
  function closePair(){
    if(!popup.open)return;
    if(popup.close)popup.close();else popup.removeAttribute('open');
    finish();
  }
  function openPair(team,id,button,sheet,state,lead){
    const pairs=model?.duels.filter(d=>d.team===team && (lead?d.a.id===lead:d.a.id===id||d.b.id===id));
    if(!pairs?.length)return false;
    opener=button;showSheet=sheet;
    healthFor=state || (player=>alerts?.get?.(core.key(team,player)));
    popup.innerHTML='<div class="fs-bar"><h2 id="fs-pair-title">Alternativas de titularidad</h2>'+
      '<button type="button" data-fs-close aria-label="Cerrar comparación">×</button></div>'+
      pairs.sort((x,y)=>Number(y.a.id===id)-Number(x.a.id===id)).map(pairMarkup).join('')+
      (sheet?'<button type="button" data-fs-sheet>Ver ficha de '+esc(model.players.get(core.key(team,id))?.name)+'</button>':'');
    if(popup.showModal)popup.showModal();else popup.setAttribute('open','');
    refreshPopup();popup.scrollTop=0;popup.querySelector('[data-fs-close]').focus({preventScroll:true});
    return true;
  }
  popup.addEventListener('cancel',e=>{e.preventDefault();closePair();});
  popup.addEventListener('close',finish);
  popup.addEventListener('click',e=>{
    if(e.target.closest('[data-fs-sheet]')){const open=showSheet;closePair();open?.();return;}
    if(e.target.closest('[data-fs-close]'))closePair();
    if(e.target===popup){
      const r=popup.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closePair();
    }
  });
  window.CubanForecastMatchup={open:openPair,refresh:refreshPopup};
  function changes(s) {
    const visitCompare=visit.length?core.compare(model,visit):null;
    const canSwitch=!!visitCompare?.comparisons.some(x=>model.clubs.get(x.team)?.payload.matchday===matchday);
    const result=canSwitch && (sinceVisit || prior===false)?visitCompare:prior;
    const inRound=x=>model.clubs.get(x.team)?.payload.matchday===matchday;
    const owns=new Set(s?.members.map(x=>core.key(x.team,x.id)));
    const own=x=>owns.has(core.key(x.team,x.id));
    const toggle=canSwitch && prior?'<select data-fs-since aria-label="Periodo de comparación">'+
      option('turn','Último turno',!sinceVisit)+option('visit','Desde mi visita',sinceVisit)+'</select>':'';
    let html='<div class="fs-row fs-head"><h2>¿Qué cambió? · '+roundLabel()+'</h2>'+selector()+toggle+'</div>';
    if (!result) return html+'<p class="fs-note">'+(prior===false?'No se pudo cargar la publicación anterior. Pulsa Actualizar.':'Consultando la publicación anterior…')+'</p>';
    if (!result.comparisons.some(inRound)) return html+'<p class="fs-note">Aún no hay dos publicaciones del mismo partido para comparar.</p>';
    const items=result.changes.filter(x=>inRound(x) && (!mine || !s || own(x))).sort((a,b)=>Number(a.delta===null)-Number(b.delta===null) ||
      Number(own(b))-Number(own(a)) || Math.abs(b.delta)-Math.abs(a.delta) || a.name.localeCompare(b.name,'es'));
    const my=items.filter(x=>own(x) && x.delta!==null && x.delta!==0);
    const summary=my.slice(0,3).map(x=>esc(x.name)+(x.delta>0?' sube':' baja')+' del '+pct(x.prev)+' al '+pct(x.probability)+'.').join(' ');
    if (s) html+='<div class="fs-row fs-own">'+(my.length?'<span class="fs-wide">'+picture(my[0],my[0].team)+'</span>':'')+
      '<div><b>'+my.length+' '+(my.length===1?'variación':'variaciones')+' de porcentaje en tu plantilla</b>'+
      (summary?'<p class="fs-wide">'+summary+'</p>':'')+'</div>'+
      '<button type="button" data-fs-mine aria-pressed="'+mine+'">'+(mine?'Ver toda la liga':'Solo mi plantilla')+'</button></div>';
    html+='<p class="fs-note">'+(result===visitCompare?'Desde tu visita en este navegador':'Dos últimas publicaciones de cada club')+' · Hora de Miami · Diferencia en puntos porcentuales (pp).</p>';
    if (!items.length) return html+'<p>Sin cambios en las publicaciones comparables.</p>';
    html+='<div class="fs-change fs-heading fs-wide"><span>Jugador</span><span>Antes</span><span>Ahora</span><span>Cambio</span><span>Motivo</span></div>';
    for (const x of items.slice(0,limit)) {
      const cell=(date,v)=>'<span class="fs-value">'+(v===null?'—':pct(v))+'<small>'+esc(when(date))+'</small></span>';
      html+='<div class="fs-change'+(own(x)?' fs-my':'')+'"><button type="button" data-fs-club="'+esc(x.team)+'">'+picture(x,x.team)+
        '<span><b>'+esc(x.name)+'</b><small>'+(own(x)?'Tu plantilla · ':'')+club(x.team)+'</small></span></button>'+
        cell(x.from,x.prev)+cell(x.to,x.probability)+'<span class="fs-delta">'+delta(x.delta)+'</span><p>'+esc(x.reason)+'</p></div>';
    }
    return html+(limit<items.length?'<button type="button" data-fs-more>Ver más cambios</button>':'');
  }
  function render() {
    if (tab==='clubs') return;
    if (popup.open){pendingRender=true;return;}
    const focus=document.activeElement;
    const attr=panel.contains(focus)?[...focus.attributes].find(a=>a.name.startsWith('data-fs-'))?.name:null;
    const attrValue=attr && focus.getAttribute(attr);
    let html,rosterView;
    if (loading) html='<p role="status">Consultando las alineaciones…</p>';
    else if (!model?.clubs.size) html='<p role="status">Sin publicaciones vigentes. Pulsa Actualizar para volver a consultar.</p>';
    else {
      const roundModel=currentRound(), person=chosen(), s=person && catalog ?core.squad(market,person,catalog,roundModel):null;
      if (tab==='changes') html=changes(s);
      else if (s) {html=roster(s);rosterView=s;}
      else if (!catalog || market===false) html='<p role="status">No se pudo verificar la plantilla. Pulsa Actualizar.</p>';
      else if (!market) html='<p role="status">Consultando el mercado…</p>';
      else html='<div class="fs-row fs-head"><h2>Elige una plantilla</h2>'+selector()+'</div>';
      if (roundModel.clubs.size<clubs.size) html+='<p class="fs-note">Previsión parcial · '+roundModel.clubs.size+' de '+clubs.size+' clubes publicados.</p>';
    }
    panel.innerHTML=html;
    const target=panel.querySelector('[data-fs-alerts]');
    if(target && rosterView){
      const items=rosterView.members.map(x=>({id:x.id,name:x.name,h:alerts.get(core.key(x.team,x.id)),
        open:x.duel?e=>openPair(x.team,x.id,e.currentTarget):null}));
      const list=window.CubanForecastContext.physicalList(items,catalog);
      if(list)target.append(list);else target.remove();
    }
    if (attr) [...panel.querySelectorAll('['+attr+']')].find(el=>el.getAttribute(attr)===attrValue)?.focus({preventScroll:true});
  }
  function remember() {
    if (captured || !model?.clubs.size) return;
    captured=true;
    try {
      const old=JSON.parse(localStorage.getItem(memoryKey) || '[]');
      if (Array.isArray(old) && old.length<=20 && old.every(r=>Array.isArray(r?.players) && r.players.every(p=>
          typeof p?.name==='string' && Number.isInteger(p.probability) && Array.isArray(p.source_summary) &&
          p.source_summary.every(s=>typeof s?.id==='string'))))
        visit=old;
    } catch {}
    try { localStorage.setItem(memoryKey,JSON.stringify(current)); } catch {}
  }
  async function pull() {
    const token=generation;
    if (tab==='clubs' || loading || !model?.clubs.size) return;
    remember();
    if (alerts===undefined && window.CubanForecastContext?.loadAlerts){
      alerts=null;
      alertController=new AbortController();
      const active=alertController,timer=setTimeout(()=>active.abort(),15000);
      window.CubanForecastContext.loadAlerts(active.signal)
        .then(result=>{if(token===generation)alerts=result;})
        .catch(()=>{if(token===generation)alerts=false;})
        .finally(()=>{clearTimeout(timer);if(token===generation){refreshPopup();render();}});
    }
    if (prior===undefined) {
      prior=null;
      const config=window.CUBAN_LEAGUE_SUPABASE;
      controller=new AbortController();
      const active=controller, timer=setTimeout(()=>active.abort(),15000);
      fetch(config.url+'/rest/v1/forecast_previous_public?select=team,fixture_key,current_at,previous_at,players&limit=20',
        {headers:{apikey:config.publishableKey},cache:'no-store',signal:active.signal})
        .then(r=>{if(!r.ok)throw Error();return r.json();})
        .then(r=>{if(token===generation)prior=core.compare(model,r);})
        .catch(()=>{if(token===generation)prior=false;})
        .finally(()=>{clearTimeout(timer);if(token===generation)render();});
    }
    if (market!==undefined) return;
    market=null;
    try {
      const data=await window.CubanLeagueMarket.read();
      if (token!==generation) return;
      const list=window.CubanRoster.activeCapture(data.managers,'2026/27');
      if (!window.CubanRoster.isRemaining(list)) throw Error();
      managers=[...list].sort((a,b)=>a.name.localeCompare(b.name,'es'));
      market=data;
    } catch { if(token===generation) market=false; }
    if (token===generation) render();
  }
  function select(value) {
    closePair();tab=value;
    for (const b of nav.children) b.setAttribute('aria-pressed',String(tab===b.dataset.fsTab));
    section.classList.toggle('fs-open',tab!=='clubs');
    panel.hidden=tab==='clubs';
    render();void pull();
  }
  nav.addEventListener('click',e=>{const btn=e.target.closest('[data-fs-tab]');if(btn)select(btn.dataset.fsTab);});
  panel.addEventListener('change',e=>{
    if(e.target.hasAttribute('data-fs-round')) { matchday=Number(e.target.value);limit=20; }
    if(e.target.hasAttribute('data-fs-person')) { managerId=Number(e.target.value);limit=20; }
    if(e.target.hasAttribute('data-fs-since')) { sinceVisit=e.target.value==='visit';limit=20; }
    render();
  });
  panel.addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b || b.closest('[data-fs-alerts]'))return;
    if (b.dataset.fsPair) {openPair(b.dataset.fsTeam,b.dataset.fsPair,b);return;}
    else if (b.dataset.fsClub) {
      const team=b.dataset.fsClub;select('clubs');
      document.dispatchEvent(new CustomEvent('forecast:team-selected',{detail:{team}}));
    } else {
      if (b.hasAttribute('data-fs-mine')) {mine=!mine;limit=20;}
      if (b.hasAttribute('data-fs-more')) limit+=20;
      render();return;
    }
    nav.querySelector('[aria-pressed=true]').focus({preventScroll:true});
    section.scrollIntoView?.({block:'start'});
  });

  document.addEventListener('forecast:loading',()=>{
    generation++;pendingRender=false;closePair();controller?.abort();alertController?.abort();alerts=catalog=model=market=prior=undefined;managers=[];loading=true;captured=false;visit=[];render();
  });
  document.addEventListener('forecast:loaded',({detail})=>{
    loading=false;catalog=detail.catalog;model=core.models(detail.rows,round.validate);
    rounds=[...new Set([...model.clubs.values()].map(x=>x.payload.matchday))].sort((a,b)=>b-a);
    if (!rounds.includes(matchday)) matchday=rounds[0];
    current=core.snapshot(model);render();void pull();
  });
  window.addEventListener('cuban-viewer-change',()=>{managerId=null;mine=false;limit=20;render();});
  nav.hidden=false;
})();
