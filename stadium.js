/* Public presentation. Keep the original loader, empty season and offline retry states. */
(()=>{
  'use strict';
  const byId=id=>document.getElementById(id);
  const hero=byId('heroKpis');
  const viewer=byId('stadiumViewer');
  const refresh=byId('stadiumRefresh');
  const menu=byId('editorialMenu');
  if(!hero||!viewer||!refresh||!menu)return;

  // Keep one instance of each native share/install control, including its listeners.
  if(document.body.classList.contains('editorial-ui-ready')){
    const tools=document.createElement('div');
    tools.className='stadium-tools';
    tools.append(byId('share'),byId('installApp'));
    tools.addEventListener('click',()=>{if(menu.open)menu.close();},true);
    menu.querySelector('nav').after(tools);
    refresh.hidden=false;
    viewer.hidden=false;
    refresh.addEventListener('click',()=>location.reload());
    viewer.addEventListener('click',()=>byId('viewerChoose').click());
  }
  const summary=document.createElement('details');
  summary.className='stadium-summary';
  summary.innerHTML='<summary>Resumen y pulso de la temporada</summary>';
  const home=byId('home');
  summary.append(...home.children);
  home.append(summary);

  const extras=byId('standingsExtras');
  const more=document.querySelector('.stadium-tabs-more');
  more.hidden=false;
  more.addEventListener('click',()=>more.setAttribute('aria-expanded',String(more.getAttribute('aria-expanded')!=='true')));
  document.querySelector('.classification-switcher').addEventListener('click',e=>{
    const tab=e.target.closest('[data-standings-view]');
    if(tab)more.setAttribute('aria-expanded',String(extras.contains(tab)));
  });

  const badge=p=>`<img src="${profileAttr(p.shield)}" alt="" width="36" height="36">`;
  const ownTeam=()=>typeof DATA!=='undefined'&&DATA&&activeParticipants().find(p=>p.id===window.CubanLeagueViewer?.getChoice()?.participantId);
  const score=new Intl.NumberFormat('es-ES',{useGrouping:'always'});
  function updateTeam(){
    const team=ownTeam();
    viewer.innerHTML=team?badge(team):uiIcon('users');
    viewer.setAttribute('aria-label',team?`Cambiar de perfil. Equipo de ${team.name}`:'Elegir mi perfil');
    const label=byId('stadiumTeam');
    if(label)label.innerHTML=team?badge(team)+profileAttr(team.name):'Elegir perfil';
    const sub=byId('stadiumDirectorLabel');
    if(sub)sub.textContent=team?`Mi equipo · ${team.name}`:'Elige tu equipo';
    const previous=byId('stadiumBadge');
    previous?.remove();
    if(team)byId('viewerStandingsNote').insertAdjacentHTML('afterbegin',`<span id="stadiumBadge">${badge(team)}</span>`);
  }
  window.addEventListener('cuban-viewer-change',updateTeam);
  hero.addEventListener('click',event=>{
    if(event.target.closest('#stadiumTeam'))viewer.click();
    if(!event.target.closest('#stadiumDirector'))return;
    const team=ownTeam();
    if(!team)return viewer.click();
    // Only the existing profile flow can authorize and mount the Director.
    openPlayer(team.name);
    const gate=byId('profileDirectorAccess');
    const host=byId('profileSummaryPanel');
    if(host){
      // A successful session replaces the access prompt with its own button.
      const observer=new MutationObserver(()=>{
        const entry=host.querySelector('.dd-entry');
        if(!host.isConnected||byId("playerModal").hidden||!entry||ownTeam()?.id!==team.id)return;
        observer.disconnect();
        if(entry.getAttribute('aria-expanded')==='false')entry.click();
        entry.scrollIntoView({block:'start'});
      });
      observer.observe(host,{childList:true});
      setTimeout(()=>observer.disconnect(),12000);
    }
    if(gate&&!gate.hidden){
      gate.open=true;
      gate.scrollIntoView({block:'start'});
    }
  });

  function standing(p){
    return `<button type="button" class="st-place st-place-${p.position}" ${profileTriggerAttrs(p.name)}>
      ${p.position===1?uiIcon('crown'):''}
      <span class="st-medal">${badge(p)}<b>${p.position}</b></span>
      <span class="st-name">${profileAttr(p.name)}</span>
      <strong>${score.format(p.points)} <small>pts</small></strong></button>`;
  }
  function leaders(table,key,label,icon,unit){
    const best=pulseLeaders(table,key);
    const names=table.filter(p=>best.names.includes(p.name));
    return `<div class="st-leader"><h3>${uiIcon(icon)}${label}</h3><div>${names.map(p=>
      `<button type="button" ${profileTriggerAttrs(p.name)}>${badge(p)}${profileAttr(p.name)}</button>`
    ).join('')||'Por definir'}</div><strong>${best.value}<small> ${unit}</small></strong></div>`;
  }
  function shortcut(route,icon,title){
    return `<button type="button" data-go="${route}" ${route==='market'?'data-market-view="history"':''}>${uiIcon(icon)}${title}</button>`;
  }
  function podium(){
    if(hero.firstElementChild?.classList.contains('st-podium'))return;
    const latest=typeof PUBLISHED_MATCHDAYS!=='undefined'&&PUBLISHED_MATCHDAYS.at(-1);
    const ready=latest&&hero.querySelector('.hero-kpi-live:not(.hero-kpi-placeholder)');
    if(!ready){
      document.body.classList.remove('stadium-ready');
      byId('stadiumRound').textContent='';
      return;
    }
    const table=cumulativeStandings(latest);
    const partial=PUBLISHED_MATCHDAYS.filter(d=>LIVE_MATCHDAY_ROWS.some(r=>r.matchday===d&&r.hasPostponedMatches));
    const closed=PUBLISHED_MATCHDAYS.filter(d=>!partial.includes(d)).at(-1);
    const winner=closed&&weeklyStandings(closed)[0];
    const note=[closed?`J${closed} cerrada`:'',...partial.map(d=>`J${d} parcial`)].filter(Boolean);
    const season=profileAttr(DATA.currentSeason);
    byId('stadiumRound').textContent=`Temporada ${DATA.currentSeason} · ${note.join(' y ')}`;
    hero.innerHTML=`<div class="st-podium">
      <div class="st-season"><span>Primera División　/　</span>Temporada ${season}</div>
      <h1>Podio de la liga</h1>
      <div class="st-podium-row">${[table[1],table[0],table[2]].filter(Boolean).map(standing).join('')}</div>
      <p>${closed?`J${closed} cerrada`:''}${closed&&partial.length?'　·　':''}${partial.length?'Incluye puntos de '+partial.map(d=>`la J${d} parcial`).join(' y '):''}</p>
    </div>
    <div class="st-dashboard">
      <div class="st-leaders"><h2>Líderes</h2>
        <div class="st-stats">
          ${leaders(table,'goals','Goleadores','ball','goles')}
          ${leaders(table,'cleanSheets','Clean sheets','shield','CS')}
        </div>
        ${winner?`<button class="st-winner" type="button" ${profileTriggerAttrs(winner.name)}>
          <span>Ganador de la J${closed}</span>${badge(winner)}<b>${profileAttr(winner.name)}</b><strong>${winner.points} pts</strong>
        </button>`:''}
      </div>
      <div class="st-competitions"><h2>Competiciones</h2>
        <div class="actions st-links">
          ${shortcut('current','chart','Clasificación')+shortcut('market','trade','Clausulazos')+shortcut('champions','trophy','Champions')+shortcut('cup','crown','Copa')}
        </div>
      </div>
      <div class="st-team"><h2>Mi equipo <button id="stadiumTeam" type="button"></button></h2>
        <button type="button" class="st-feature" data-go="forecasts">${uiIcon('ball')}
          <span>Alineaciones probables<small>Once, suplentes y balón parado</small></span>
          <span class="st-crests">${['athletic-club','real-madrid','fc-barcelona'].map(id=>`<img src="catalog/crests/${id}.webp" width="32" height="32" alt="">`).join('')}</span>
        </button>
        <button type="button" id="stadiumDirector" class="st-feature">${uiIcon('plan')}
          <span>Director Deportivo<small id="stadiumDirectorLabel"></small><small>Mi once, capitán y fichajes</small></span>
          <img src="director-deportivo.webp" alt="" width="108" height="100">
        </button>
      </div>
    </div>`;
    document.body.classList.add('stadium-ready');
    updateTeam();
  }

  // Filter only the directory. The original profile links and detail markup are retained.
  const people=byId('stadiumPeople'),grid=byId('playerGrid');
  let allPeople=false;
  function directory(){
    if(typeof DATA==='undefined'||!DATA||!grid.childElementCount)return;
    const latest=PUBLISHED_MATCHDAYS.at(-1);
    const rows=latest?cumulativeStandings(latest):activeParticipants();
    const current=new Map(rows.map(p=>[p.name,p]));
    const honours=new Map(sortedGeneral('ranking').map(p=>[p.name,p.totalTitles]));
    people.hidden=false;
    for(const card of grid.children){
      const name=card.dataset.profilePlayer,person=current.get(name);
      card.hidden=!person&&!allPeople&&!byId('playerSearch').value.trim();
      card.style.order=String(!allPeople&&person?person.position||0:rows.length+1);
      let data=card.querySelector('.st-player-totals');
      if(!data){
        data=document.createElement('span');
        data.className='st-player-totals';
        card.append(data);
      }
      data.textContent='';
      if(honours.has(name))data.textContent=honours.get(name)===1?'1 título':honours.get(name)+' títulos';
      if(person&&latest){
        const pts=document.createElement('b');
        pts.textContent=score.format(person.points)+' pts';
        data.append(pts);
      }
    }
    for(const b of people.children)b.setAttribute('aria-pressed',String((b.dataset.people==='all')===allPeople));
    const heading=document.querySelector('#players > .section-head .eyebrow');
    heading.textContent=`${rows.length} en Primera División · ${DATA.participants.length} perfiles históricos`;
  }
  people.addEventListener('click',e=>{
    const tab=e.target.closest('button');
    if(tab){allPeople=tab.dataset.people==='all';directory();}
  });
  new MutationObserver(directory).observe(grid,{childList:true});
  directory();

  const groups=byId('groupGrid'),tabs=byId('stadiumGroups');
  let selectedGroup=0;
  function selectGroup(index){
    selectedGroup=index;
    [...groups.children].forEach((group,i)=>group.classList.toggle('st-other-group',i!==index));
    [...tabs.children].forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
  }
  function renderGroups(){
    const labels=[...groups.querySelectorAll('.champions-group-head h3')];
    tabs.replaceChildren(...labels.map((title,i)=>{
      const button=document.createElement('button');
      button.type='button';
      button.textContent=title.textContent;
      button.addEventListener('click',()=>selectGroup(i));
      return button;
    }));
    if(labels.length)selectGroup(Math.min(selectedGroup,labels.length-1));
  }
  new MutationObserver(renderGroups).observe(groups,{childList:true});
  renderGroups();


  new MutationObserver(podium).observe(hero,{childList:true});
  podium();
  updateTeam();
})();
