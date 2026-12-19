import {options,kinds,marketKinds} from './alerts.mjs?v=336';

function publicBytes(encoded){
  const text=encoded.replace(/-/g,'+').replace(/_/g,'/');
  return Uint8Array.from(atob(text+'='.repeat((4-text.length%4)%4)),c=>c.charCodeAt(0));
}
export function mountAlerts(panel,signal,client,config,participant){
  if(signal.aborted||!panel.querySelector('.dd-head'))return;
  const league=!!participant;
  if(league&&(!Number.isInteger(participant.id)||participant.id<2||participant.id>19||participant.active===false))return;
  if(!document.getElementById('dd-push-css')){
    const link=document.createElement('link');
    link.id='dd-push-css';link.rel='stylesheet';
    link.href=new URL('./push.css?v=336',import.meta.url).href;
    document.head.append(link);
  }
  const box=document.createElement('details');
  box.className='dd-push';
  box.innerHTML=`<summary><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7M10 20q2 3 4 0"/></svg>Notificaciones<small></small></summary>
    <p role="status" aria-live="polite"></p>
    <fieldset hidden><legend>Avisos de mi equipo</legend>
    ${kinds.map(key=>(key===marketKinds[0]?'<strong>Mercado</strong>':'')+'<label><input type="checkbox" value="'+key+'">'+options[key]+'</label>').join('')}
    ${league?'<label class="dd-limit">Precio máximo por fichaje (M)<input type="text" inputmode="decimal" autocomplete="off" placeholder="Sin límite" maxlength="11"></label>':''}
    <p>Se comparan hasta 5 jornadas. Los libres requieren una mejora de 3 puntos${league?'. El precio máximo es opcional. Comprueba tu saldo y las subastas en Mister.':' y saldo verificado. Comprueba las subastas en Mister.'} Para proteger a un titular, el relevo debe costar al menos un 30 % y 2 M más.</p>
    </fieldset>
    <div class="dd-push-actions"></div>`;
  panel.querySelector('.dd-head').after(box);
  const label=box.querySelector('small'),status=box.querySelector('p'),actions=box.lastElementChild;
  const group=box.querySelector('fieldset'),checks=[...group.querySelectorAll('input[type="checkbox"]')];
  const limit=group.querySelector('.dd-limit input');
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
    if(league){
      const r=await fetch(config.url+'/functions/v1/director-league-push',{
        method:'POST',credentials:'omit',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(25000)]),
        headers:{apikey:config.publishableKey,'Content-Type':'application/json'},
        body:JSON.stringify({action,id:participant.id,device:sub?.toJSON(),...extra})
      });
      if(!r.ok)throw Error(({403:'refresh',409:'refresh',410:'expired',429:'wait'})[r.status]||'network');
      return r.json();
    }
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
        wait:'Espera un momento antes de repetir la prueba y vuelve a comprobar los avisos.',
        linked:'Este teléfono ya recibe avisos de otro perfil. Desactívalos en ese perfil antes de cambiar.',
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
    label.textContent=info.same?'Activas':info.active?(league?'Otro perfil':'Otro dispositivo'):'';
    if(info.active&&!info.same){
      if(league){
        status.textContent='Este teléfono ya está vinculado a otro equipo. Para cambiar, primero desactiva sus avisos.';
        button('Desactivar los avisos anteriores',async()=>{
          if(!window.confirm('¿Dejar de recibir los avisos del otro equipo en este teléfono?'))return show();
          await api('disable',{id:info.other});
          info={...info,active:false,same:false,enabled:kinds,limit:null};
          show('Ahora puedes activar los avisos de tu equipo.');
        });
        return;
      }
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
    if(limit)limit.value=info.limit?String(info.limit/1e6).replace('.',','):'';
    status.textContent=note||((league?'Avisos de '+participant.name+' en este teléfono. ':'')+
      'Se usa el once Equilibrado. La pantalla bloqueada puede mostrar nombres e importes de mercado.');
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
    if(league&&sub){
      info=await api('status',{device:null});
      if(!sameKey(sub,info.publicKey))throw Error('linked');
    }
    info=await api('status');
    show();
  }
  function sameKey(subscription,publicKey){
    const key=subscription?.options?.applicationServerKey;
    if(!key)return true;
    const actual=new Uint8Array(key),expected=publicBytes(publicKey);
    return actual.length===expected.length&&actual.every((v,i)=>v===expected[i]);
  }
  function settings(){
    const enabled=selected();
    if(!enabled.length){status.textContent='Selecciona al menos un aviso o desactiva las notificaciones.';return null;}
    if(!league)return {enabled};
    const value=limit.value.trim().replace(',','.');
    const euros=value?Math.round(Number(value)*1e6):null;
    if(value&&(!/^\d{1,4}(?:\.\d{1,6})?$/.test(value)||euros<1)){
      status.textContent='Indica un precio en millones, por ejemplo 4,5. Puedes dejarlo vacío.';return null;
    }
    return {enabled,limit:euros};
  }
  async function activate(){
    const prefs=settings();
    if(!prefs)return;
    if(sub&&!sameKey(sub,info.publicKey))throw Error('linked');
    // Keep permission inside the tap gesture, including on iOS.
    if(await Notification.requestPermission()!=='granted')throw Error('permission');
    if(signal.aborted)return;
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicBytes(info.publicKey)})
      .catch(()=>{throw Error('unsupported');});
    if(signal.aborted)return;
    const r=await api('activate',{device:sub.toJSON(),...prefs});
    info={...info,same:true,active:true,...prefs};
    show('Prueba enviada. Revisa tus notificaciones.'+(league?' Tu primera revisión será silenciosa.':r.projected?'':' El once se comparará cuando haya datos completos.'));
  }
  async function save(){
    const prefs=settings();
    if(!prefs)return;
    await api('settings',prefs);Object.assign(info,prefs);show('Cambios guardados.');
  }
  async function disable(){
    await api('disable');
    if(info.same&&sub)await sub.unsubscribe().catch(()=>false);
    sub=null;info={...info,active:false,same:false,enabled:kinds,limit:null};
    show('Avisos desactivados.');
  }
  box.addEventListener('toggle',()=>{if(box.open)void run(load);},{signal});
  signal.addEventListener('abort',()=>box.remove(),{once:true});
}
