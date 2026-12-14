// A public profile selection is a preference, never a credential.
// The sole administrator is verified by the existing server-side RPC.
// Revisit this grant before onboarding another administrator. No account
// identifiers or balance data are shipped with this static application.
let sdk;
async function authClient(config){
  if(!sdk)sdk=new Promise((resolve,reject)=>{
    const ready=()=>resolve(window.supabase.createClient(config.url,config.publishableKey,{
      auth:{persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}
    }));
    if(window.supabase)return ready();
    const script=document.createElement('script');
    script.src=new URL('../supabase.js',import.meta.url).href;
    script.onload=ready;
    script.onerror=()=>{sdk=null;reject(Error('auth_unavailable'));};
    document.head.append(script);
  });
  return sdk;
}

export async function authorized(client,signal){
  const {data,error}=await client.auth.getUser();
  if(error||!data?.user?.id||signal.aborted)return false;
  const check=await client.rpc('is_league_admin').abortSignal(signal);
  return !signal.aborted&&!check.error&&check.data===true;
}

export async function mount(options){
  const {host,visit,config}=options;
  const {signal}=visit;
  const client=await authClient(config);
  if(signal.aborted)return;
  let identity,expiry;
  const watch=client.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||!session||(identity&&identity!==session.user.id))return visit.abort();
    identity=session.user.id;
    clearTimeout(expiry);
    expiry=setTimeout(()=>visit.abort(),Math.max(0,session.expires_at*1000-Date.now()));
  });
  const cleanup=()=>{clearTimeout(expiry);watch.data.subscription.unsubscribe();};
  if(signal.aborted)return cleanup();
  signal.addEventListener('abort',cleanup,{once:true});
  const verify=()=>authorized(client,signal).catch(()=>false);
  if(!await verify()||!host.isConnected||signal.aborted)return visit.abort();
  if(!document.getElementById('director-css')){
    const link=document.createElement('link');
    link.id='director-css';
    link.rel='stylesheet';
    link.href=new URL('./director.css?v=276',import.meta.url).href;
    document.head.append(link);
  }
  const box=document.createElement('section');
  box.className='director';
  box.innerHTML='<button class="dd-entry" type="button" aria-controls="dd-content" aria-expanded="false"><span>Director deportivo</span><small>Privado</small><span aria-hidden="true">+</span></button><div id="dd-content" hidden></div>';
  host.prepend(box);
  const button=box.querySelector('button'),panel=box.lastElementChild;
  let launched=false;
  signal.addEventListener('abort',()=>box.remove(),{once:true});
  document.addEventListener('visibilitychange',async()=>{
    if(document.hidden)box.hidden=true;
    else if(!await verify())visit.abort();
    else if(!signal.aborted&&!document.hidden)box.hidden=false;
  },{signal});
  button.addEventListener('click',async()=>{
    panel.hidden=!panel.hidden;
    button.setAttribute('aria-expanded',String(!panel.hidden));
    button.lastElementChild.textContent=panel.hidden?'+':'−';
    if(panel.hidden||launched)return;
    launched=true;
    panel.innerHTML='<p role="status">Preparando tu jornada…</p>';
    try{
      const [ok,ui]=await Promise.all([verify(),import('./panel.mjs?v=276')]);
      if(!ok||signal.aborted)return visit.abort();
      const readPrivate=async requestSignal=>{
        const brief=await client.rpc('get_director_brief').abortSignal(requestSignal);
        if(requestSignal.aborted)return null;
        if(!brief.error)return brief.data;
        const {data,error}=await client.rpc('get_director_context').abortSignal(requestSignal);
        return error||requestSignal.aborted?null:data;
      };
      ui.start(panel,{...options,verify,readPrivate});
    }catch{
      launched=false;
      panel.textContent='No se pudo cargar. Cierra y vuelve a abrir el director.';
    }
  },{signal});
}
