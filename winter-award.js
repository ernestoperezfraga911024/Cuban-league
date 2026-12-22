// The film contains the final standings. Only show it while the December results match.
(()=>{
  'use strict';
  const dialog=document.getElementById('winterAward');
  const replay=document.getElementById('winterReplay');
  if(!dialog||!replay||typeof dialog.showModal!=='function')return;
  const video=dialog.querySelector('video');
  const sound=document.getElementById('winterSound');
  const play=document.getElementById('winterPlay');
  const status=document.getElementById('winterStatus');
  const params=new URLSearchParams(location.search);
  const seenHere=new Set();
  let requested=params.get('celebracion')==='invierno';
  let available=false,timer,receipt,previousFocus;
  function viewerKey(){
    const user=window.CubanLeagueViewer?.getChoice?.();
    return 'cuban-winter-2026-v1:'+(user?.kind==='participant'?user.participantId:'guest');
  }
  function seen(){
    const key=viewerKey();
    if(seenHere.has(key))return true;
    try{return localStorage.getItem(key)==='1';}catch{return false;}
  }
  function remember(){
    if(!receipt||seenHere.has(receipt))return;
    seenHere.add(receipt);
    try{localStorage.setItem(receipt,'1');}catch{}
  }
  function schedule(){
    clearTimeout(timer);
    if(!available||dialog.open||document.hidden)return;
    if(!requested&&(seen()||params.has('notice')||params.has('director')||
      params.has('celebracion')||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))return;
    timer=setTimeout(open,220);
  }
  function controls(){
    play.textContent=video.ended?'Repetir':video.paused?'Reproducir':'Pausar';
    sound.textContent=video.muted?'Activar sonido':'Silenciar';
  }
  async function start(){
    try{await video.play();}
    catch{
      if(dialog.open&&!video.error)status.textContent='Pulsa Reproducir para ver la celebración.';
    }
    controls();
  }
  function open(){
    if(!available||document.hidden||dialog.open||(!requested&&seen()))return;
    if(document.querySelector('dialog[open], .modal:not([hidden])')){
      timer=setTimeout(open,550);
      return;
    }
    previousFocus=document.activeElement;
    dialog.showModal();
    requested=false;
    receipt=viewerKey();
    status.textContent='';
    video.muted=true;
    video.src='invierno-2026.mp4';
    controls();
    start();
  }
  function close(){
    if(!dialog.open)return;
    if(available)remember();
    video.pause();
    dialog.close();
  }
  dialog.addEventListener('close',()=>{
    video.removeAttribute('src');
    video.load();
    receipt=null;
    if(previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
    schedule();
  });
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  document.getElementById('winterClose').onclick=close;
  replay.onclick=()=>{requested=true;clearTimeout(timer);open();};
  sound.onclick=()=>{video.muted=!video.muted;controls();if(video.paused)start();};
  play.onclick=()=>{
    if(!video.paused){video.pause();return;}
    if(video.error)video.load();
    if(video.ended)video.currentTime=0;
    start();
  };
  video.onplaying=()=>{if(dialog.open){remember();status.textContent='';controls();}};
  video.onpause=controls;
  video.onended=close;
  video.onerror=()=>{
    if(dialog.open){
      status.textContent='No se pudo cargar el video. Pulsa Reproducir para reintentar.';
      controls();
    }
  };
  window.addEventListener('cuban-viewer-change',schedule);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&dialog.open)video.pause();
    schedule();
  });
  window.CubanWinterAward=Object.freeze({
    update(season,award,standings){
      const runnerUp=award&&standings(award.matchday)[1];
      available=season==='2026/27'&&award?.matchday===17&&award.year==='2026'&&
        award.name==='Yovany R9'&&award.points===1154&&
        runnerUp?.name==='Ernesto'&&runnerUp.points===1029;
      replay.hidden=!available;
      if(!available&&dialog.open)close();
      schedule();
    }
  });
})();
