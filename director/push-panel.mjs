import {options,kinds,marketKinds} from './alerts.mjs?v=323';

function publicBytes(encoded){
  const text=encoded.replace(/-/g,'+').replace(/_/g,'/');
  return Uint8Array.from(atob(text+'='.repeat((4-text.length%4)%4)),c=>c.charCodeAt(0));
}
export function mountAlerts(panel,signal,client,config){
  if(signal.aborted||!panel.querySelector('.dd-head'))return;
  if(!document.getElementById('dd-push-css')){
    const link=document.createElement('link');
    link.id='dd-push-css';link.rel='stylesheet';
    link.href=new URL('./push.css?v=322',import.meta.url).href;
    document.head.append(link);
  }
  const box=document.createElement('details');
  box.className='dd-push';
  box.innerHTML=`<summary><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7M10 20q2 3 4 0"/></svg>Notificaciones<small></small></summary>
    <p role="status" aria-live="polite"></p>
    <fieldset hidden><legend>Avisos de mi equipo</legend>
    ${kinds.map(key=>(key===marketKinds[0]?'<strong>Mercado</strong>':'')+'<label><input type="checkbox" value="'+key+'">'+options[key]+'</label>').join('')}
    <p>Se comparan hasta 5 jornadas. Los libres requieren una mejora de 3 puntos y saldo verificado. Para proteger a un titular, el relevo debe costar al menos un 30 % y 2 M más. Comprueba las subastas en Mister.</p>
    </fieldset>
    <div class="dd-push-actions"></div>`;
  panel.querySelector('.dd-head').after(box);
  const label=box.querySelector('small'),status=box.querySelector('p'),actions=box.lastElementChild;
  const group=box.querySelector('fieldset'),checks=[...group.querySelectorAll('input')];
  let reg,sub,info,busy=false;
  const selected=()=>checks.filter(c=>c.checked).map(c=>c.value);
  const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  const installed=navigator.standalone===true||window.matchMedia?.('(display-mode: standalone)').matches;
  const askHome=ios&&!installed;
  const supported=!!(navigator.serviceWorker&&window.PushManager&&window.Notification);
  const unavailable=askHome?'En Safari, toca Compartir y luego Añadir a pantalla de inicio. Abre Cuban League desde su icono.':
    !supported?'Abre la aplicación en un navegador compatible con notificaciones.':
    Notification.permission==='denied'?'Permite las notificaciones de Cuban League en los ajustes del dispositivo y vuelve a abrir este apartado.':'';

  async function api(action,extra={}){
    const {data}=await client.auth.getSession();
    const token=data.session?.access_token;
    if(!token||signal.aborted)throw Error('access');
    const r=await fetch(config.url+'/functions/v1/director-push',{
      method:'POST',credentials:'omit',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(32000)]),
      headers:{apikey:config.publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({action,endpoint:sub?.endpoint,marketSettings:true,...extra})
    });
    if(!r.ok)throw Error(({403:'access',409:'refresh',410:'expired'})[r.status]||'network');
    return r.json();
  }
  function button(text,fn){
    const b=document.createElement('button');b.type='button';b.textContent=text;
    b.addEventListener('click',()=>run(fn),{signal});actions.append(b);
  }
  async function run(fn){
    if(busy||signal.aborted)return;
    busy=true;group.disabled=true;
    for(const b of actions.children)b.disabled=true;
    status.textContent='Comprobando…';
    try{await fn();}
    catch(e){
      if(signal.aborted)return;
      group.hidden=true;label.textContent='';actions.replaceChildren();
      status.textContent=({
        access:'Inicia sesión en Administración y vuelve a tu perfil.',
        refresh:'La configuración ha cambiado. Vuelve a comprobarla.',
        expired:'El registro de este teléfono ha caducado. Vuelve a vincularlo.',
        permission:'Falta el permiso de notificaciones. Comprueba los ajustes de tu teléfono.',
        unsupported:'El navegador no pudo registrar el teléfono. Abre la aplicación desde su icono e inténtalo de nuevo.'
      })[e.message]||'No se pudo confirmar el cambio. Comprueba tu conexión y vuelve a intentarlo.';
      button('Comprobar de nuevo',load);
    }finally{
      busy=false;group.disabled=false;
      for(const b of actions.children)b.disabled=false;
    }
  }
  function show(note=''){
    actions.replaceChildren();group.hidden=true;
    label.textContent=info.same?'Activas':info.active?'Otro dispositivo':'';
    if(info.active&&!info.same){
      status.textContent='Ya hay un teléfono vinculado. Si lo desvinculas dejará de recibir avisos.';
      button('Desvincular el otro teléfono',async()=>{
        if(window.confirm('¿Dejar de enviar avisos al teléfono vinculado?'))await disable();
        else show();
      });return;
    }
    if(unavailable){
      status.textContent=unavailable;
      if(info.same)button('Desactivar avisos',disable);
      return;
    }
    group.hidden=false;
    for(const c of checks)c.checked=info.enabled.includes(c.value);
    status.textContent=note||'Se usa el once Equilibrado. La pantalla bloqueada puede mostrar nombres e importes de mercado.';
    button(info.same?'Guardar cambios':'Activar en este teléfono',info.same?save:activate);
    if(info.same){
      button('Enviar prueba',async()=>{await api('test');status.textContent='Prueba enviada. Revisa tus notificaciones.';});
      button('Desactivar avisos',disable);
    }
  }
  async function load(){
    if(supported&&!askHome){
      reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('unsupported')),9000))]);
      sub=await reg.pushManager.getSubscription();
    }
    info=await api('status');
    show();
  }
  async function activate(){
    const enabled=selected();
    if(!enabled.length){status.textContent='Selecciona al menos un aviso.';return;}
    // Keep permission inside the tap gesture, including on iOS.
    if(await Notification.requestPermission()!=='granted')throw Error('permission');
    if(signal.aborted)return;
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicBytes(info.publicKey)})
      .catch(()=>{throw Error('unsupported');});
    const r=await api('activate',{device:sub.toJSON(),enabled});
    info={...info,same:true,active:true,enabled};
    show('Prueba enviada. Revisa tus notificaciones.'+(r.projected?'':' El once se comparará cuando haya datos completos.'));
  }
  async function save(){
    const enabled=selected();
    if(!enabled.length){status.textContent='Selecciona un aviso o pulsa Desactivar avisos.';return;}
    await api('settings',{enabled});info.enabled=enabled;show('Cambios guardados.');
  }
  async function disable(){
    await api('disable');
    if(info.same&&sub)await sub.unsubscribe().catch(()=>false);
    sub=null;info={...info,active:false,same:false,enabled:kinds};
    show('Avisos desactivados.');
  }
  box.addEventListener('toggle',()=>{if(box.open)void run(load);},{signal});
  signal.addEventListener('abort',()=>box.remove(),{once:true});
}
