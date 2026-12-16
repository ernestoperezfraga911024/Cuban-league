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
    refresh.addEventListener('click',()=>location.reload());
    viewer.addEventListener('click',()=>byId('viewerChoose').click());
  }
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
    // Wait for the saved profile before painting the first portrait.
    if(typeof DATA!=='undefined'&&DATA){
      byId('stadiumDirector').querySelector('img').src=directorPortrait(team?.id);
    }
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

  updateTeam();
})();
