// Load the full panel only when expanded. Public budgets live only inside
// the current open instance. Closing it cancels any pending data requests.
export function entry(options){
  const {host,visit,verify,participant}=options;
  const {signal}=visit;
  if(!document.getElementById('director-css')){
    const link=document.createElement('link');
    link.id='director-css';
    link.rel='stylesheet';
    link.href=new URL('./director.css?v=309',import.meta.url).href;
    document.head.append(link);
  }
  const box=document.createElement('section');
  box.className='director';
  box.innerHTML='<button class="dd-entry" type="button" aria-controls="dd-content" aria-expanded="false"><span>Director deportivo</span><small>'+(participant?'Estadísticas':'Privado')+'</small><span aria-hidden="true">+</span></button><div id="dd-content" hidden></div>';
  host.prepend(box);
  const button=box.querySelector('button'),panel=box.lastElementChild;
  const subtitle=button.querySelector('small'),label=subtitle.textContent;
  let session=null,checkReview;
  const close=()=>{
    session?.abort();
    session=null;checkReview=null;
    delete panel.dataset.week;
    delete panel.dataset.mode;
    panel.replaceChildren();
  };
  signal.addEventListener('abort',()=>{close();box.remove();},{once:true});
  document.addEventListener('visibilitychange',async()=>{
    if(document.hidden)box.hidden=true;
    else if(!await verify())visit.abort();
    else if(!signal.aborted&&!document.hidden)box.hidden=false;
  },{signal});
  button.addEventListener('click',async()=>{
    panel.hidden=!panel.hidden;
    button.setAttribute('aria-expanded',String(!panel.hidden));
    button.lastElementChild.textContent=panel.hidden?'+':'−';
    subtitle.textContent=panel.hidden?label:panel.dataset.week||label;
    if(panel.hidden){
      if(participant)close();
      return;
    }
    if(session){void checkReview?.();return;}
    const current=session=new AbortController();
    panel.innerHTML='<p role="status">Preparando tu jornada…</p>';
    try{
      const [ok,ui,reportTools]=await Promise.all([verify(),import('./panel.mjs?v=313'),
        participant?null:import('./brief.mjs?v=294')]);
      if(current.signal.aborted)return;
      if(!ok||signal.aborted)return visit.abort();
      checkReview=ui.start(panel,{...options,visit:current,reportTools,readUpdates:ui.readUpdates,onWeek:week=>{
        panel.dataset.week=week;
        if(!panel.hidden)subtitle.textContent=week||label;
      }});
    }catch{
      if(current.signal.aborted)return;
      close();
      panel.textContent='No se pudo cargar. Cierra y vuelve a abrir el director.';
    }
  },{signal});
}
