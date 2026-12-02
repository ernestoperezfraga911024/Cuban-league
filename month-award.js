/* Monthly award celebration. Reuses confirmed public results; browser-local receipt per viewer. */
(()=>{
  'use strict';
  const KEY='cuban-month-award-seen-v1';
  const $=id=>document.getElementById(id);
  const visited=new Set();
  let award=null,initialized=false,timer=null,confettiTimer=null,returnFocus=null;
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
    const fragment=document.createDocumentFragment();
    for(let i=0;i<56;i++){
      const piece=document.createElement('i');
      piece.style.setProperty('--x',`${Math.random()*100}%`);
      piece.style.setProperty('--drift',`${Math.random()*180-90}px`);
      piece.style.setProperty('--delay',`${Math.random()*.9}s`);
      piece.style.setProperty('--duration',`${2.8+Math.random()*1.2}s`);
      piece.style.setProperty('--turn',`${Math.random()*720-360}deg`);
      piece.style.setProperty('--color',['#e0c486','#9ed8b6','#f4efdc','#76b994'][i%4]);
      fragment.append(piece);
    }
    $('monthAwardConfetti').append(fragment);
    confettiTimer=setTimeout(stopConfetti,5200);
  }
  function fill(){
    $('monthAwardMonth').textContent=award.label;
    $('monthAwardTitle').textContent=award.winners.length>1?'Jugadores del mes':'Jugador del mes';
    $('monthAwardDescription').textContent=award.winners.length>1
      ?'Un mes extraordinario. Un premio compartido.'
      :'Un mes extraordinario. Un protagonista.';
    const fragment=document.createDocumentFragment();
    for(const winner of award.winners){
      const card=document.createElement('article');card.className='month-award-winner';
      const crest=document.createElement('div');crest.className='month-award-crest';
      const fallback=document.createElement('span');fallback.textContent=winner.name.slice(0,1);fallback.setAttribute('aria-hidden','true');
      crest.append(fallback);
      if(winner.shield){
        const img=document.createElement('img');img.src=winner.shield;img.alt=`Escudo de ${winner.name}`;img.width=128;img.height=128;
        img.addEventListener('error',()=>img.remove(),{once:true});crest.append(img);
      }
      const name=document.createElement('h3');name.textContent=winner.name;
      const points=document.createElement('p');points.className='month-award-points';
      const value=document.createElement('strong');value.textContent=winner.points.toLocaleString('es');
      const unit=document.createElement('span');unit.textContent='puntos en el mes';
      points.append(value,unit);card.append(crest,name,points);fragment.append(card);
    }
    $('monthAwardWinners').replaceChildren(fragment);
  }
  function schedule(){
    clearTimeout(timer);timer=null;
    if(!initialized||!award||document.visibilityState==='hidden'||$('monthAwardDialog').open)return;
    if(seen(receipt()))return;
    timer=setTimeout(show,450);
  }
  function show(){
    timer=null;
    const dialog=$('monthAwardDialog'),key=receipt();
    if(!award||!key||seen(key)||document.visibilityState==='hidden'||dialog.open)return;
    // Wait for installation, profile selection and other modal content to finish.
    if(document.querySelector('dialog[open], .modal:not([hidden])')){
      timer=setTimeout(show,700);return;
    }
    if(typeof dialog.showModal!=='function')return;
    fill();returnFocus=document.activeElement;
    try{dialog.showModal();}catch{return;}
    // Only acknowledge a celebration actually shown in a visible tab.
    remember(key);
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
    schedule();
  }
  function init(){
    if(initialized||!$('monthAwardDialog'))return;
    initialized=true;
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
