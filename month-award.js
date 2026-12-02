/* Monthly award celebration. Reuses confirmed public results; browser-local receipt per viewer. */
(()=>{
  'use strict';
  const KEY='cuban-month-award-seen-v1';
  const CONFETTI_COLORS=['#eed6a3','#cda465','#f8efe2','#a6cfb4','#6ba084'];
  const CONFETTI_END_MS=6200;
  const $=id=>document.getElementById(id);
  const visited=new Set();
  let award=null,initialized=false,timer=null,confettiTimer=null,returnFocus=null;
  let replayRequested=false;
  const reducedMotion=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
  const viewer=()=>{
    const choice=window.CubanLeagueViewer?.getChoice?.();
    return choice?.kind==='participant'?`participant:${choice.participantId}`:'guest';
  };
  const receipt=()=>award?`${viewer()}|${award.season}|${award.month}`:null;
  function readSeen(){
    try{
      const rows=JSON.parse(localStorage.getItem(KEY)||'[]');
      return Array.isArray(rows)?rows.filter(row=>typeof row==='string'):[];
    }catch{return [];}
  }
  const seen=key=>visited.has(key)||readSeen().includes(key);
  function remember(key){
    visited.add(key);
    try{localStorage.setItem(KEY,JSON.stringify([...new Set([...readSeen(),key])].slice(-720)));}catch{}
  }
  function stopConfetti(){
    clearTimeout(confettiTimer);confettiTimer=null;
    $('monthAwardConfetti')?.replaceChildren();
  }
  function confetti(){
    stopConfetti();
    if(reducedMotion())return;
    const count=window.matchMedia?.('(max-width: 520px)').matches?56:84;
    const fragment=document.createDocumentFragment();
    for(let i=0;i<count;i++){
      const piece=document.createElement('i');
      // Give every horizontal band particles, including the edges on wide screens.
      piece.style.setProperty('--x',`${(i+Math.random())/count*100}%`);
      piece.style.setProperty('--drift',`${(Math.random()-.5)*19}vw`);
      piece.style.setProperty('--delay',`${Math.random()*1.1}s`);
      piece.style.setProperty('--duration',`${3.1+Math.random()*1.8}s`);
      piece.style.setProperty('--turn',`${Math.random()*800-400}deg`);
      piece.style.setProperty('--color',CONFETTI_COLORS[i%CONFETTI_COLORS.length]);
      fragment.append(piece);
    }
    $('monthAwardConfetti').append(fragment);
    confettiTimer=setTimeout(stopConfetti,CONFETTI_END_MS);
  }
  function fill(){
    $('monthAwardMonth').textContent=award.label;
    $('monthAwardTitle').textContent=award.winners.length>1?'Jugadores del mes':'Jugador del mes';
    const fragment=document.createDocumentFragment();
    for(const winner of award.winners){
      const card=document.createElement('article');card.className='month-award-winner';
      const crest=document.createElement('div');crest.className='month-award-crest';
      const fallback=document.createElement('span');fallback.textContent=winner.name.slice(0,1);fallback.setAttribute('aria-hidden','true');
      crest.append(fallback);
      if(winner.shield){
        const img=document.createElement('img');
        if(winner.shield==='team-01.png'){
          img.src='award-crest-ernesto.png';
          img.className='month-award-cutout';
        }else{
          img.src=winner.shield;
        }
        img.alt=`Escudo de ${winner.name}`;
        img.width=180;
        img.height=180;
        fallback.hidden=true;
        img.addEventListener('error',()=>{img.remove();fallback.hidden=false;},{once:true});crest.append(img);
      }
      const name=document.createElement('h3');name.textContent=winner.name;
      const points=document.createElement('p');points.className='month-award-points';
      const value=document.createElement('strong');value.textContent=winner.points.toLocaleString('es');
      const unit=document.createElement('span');unit.textContent='puntos';
      points.append(value,unit);card.append(crest,name,points);fragment.append(card);
    }
    $('monthAwardWinners').replaceChildren(fragment);
  }
  function schedule(){
    clearTimeout(timer);timer=null;
    if(!initialized||!award||document.visibilityState==='hidden'||$('monthAwardDialog').open)return;
    if(!replayRequested&&seen(receipt()))return;
    timer=setTimeout(show,450);
  }
  function show(){
    timer=null;
    const dialog=$('monthAwardDialog'),key=receipt();
    if(!award||!key||(!replayRequested&&seen(key))||document.visibilityState==='hidden'||dialog.open)return;
    // Wait for installation, profile selection and other modal content to finish.
    if(document.querySelector('dialog[open], .modal:not([hidden])')){
      timer=setTimeout(show,700);return;
    }
    if(typeof dialog.showModal!=='function')return;
    fill();returnFocus=document.activeElement;
    try{dialog.showModal();}catch{return;}
    // A replay consumes only the explicit request and leaves an existing receipt intact.
    replayRequested=false;
    if(!seen(key))remember(key);
    document.body.classList.add('month-award-open');
    $('monthAwardContinue').focus({preventScroll:true});
    confetti();
  }
  function close(){
    const dialog=$('monthAwardDialog');
    if(!dialog?.open)return;
    stopConfetti();dialog.close();
    document.body.classList.remove('month-award-open');
    if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
    returnFocus=null;schedule();
  }
  function update(value){
    // Provisional months never trigger a celebration. Copy display data only.
    award=value&&!value.provisional&&typeof value.season==='string'&&/^\d{4}-\d{2}$/.test(value.month)
      &&Array.isArray(value.winners)&&value.winners.length
      &&value.winners.every(winner=>typeof winner.name==='string'&&winner.name.trim()&&Number.isFinite(winner.points))
      ?{season:value.season,month:value.month,label:String(value.label||value.month),
        winners:value.winners.map(winner=>({name:winner.name,points:winner.points,shield:winner.shield||''}))}:null;
    const replayButton=$('monthAwardReplay');
    if(replayButton)replayButton.hidden=!award||typeof $('monthAwardDialog')?.showModal!=='function';
    schedule();
  }
  function init(){
    if(initialized||!$('monthAwardDialog'))return;
    initialized=true;
    replayRequested=new URLSearchParams(location.search).get('celebracion')==='mes';
    $('monthAwardReplay')?.addEventListener('click',()=>{
      replayRequested=true;
      schedule();
    });
    $('monthAwardClose').onclick=close;
    $('monthAwardContinue').onclick=close;
    $('monthAwardDialog').addEventListener('cancel',event=>{event.preventDefault();close();});
    $('monthAwardDialog').addEventListener('close',()=>{
      stopConfetti();document.body.classList.remove('month-award-open');schedule();
    });
    window.addEventListener('cuban-viewer-change',schedule);
    window.addEventListener('storage',event=>{if(event.key===KEY||event.key===null)schedule();});
    document.addEventListener('visibilitychange',()=>{
      if(document.visibilityState==='hidden'){clearTimeout(timer);timer=null;stopConfetti();}
      else schedule();
    });
    schedule();
  }
  window.CubanMonthAward=Object.freeze({init,update});
})();
