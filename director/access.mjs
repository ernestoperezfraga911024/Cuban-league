import {entry} from './entry.mjs?v=338';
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
  const readPrivate=async requestSignal=>{
    // The authenticated RPC returns the account context, calendar and points only.
    const context=await client.rpc('get_director_brief').abortSignal(requestSignal);
    if(requestSignal.aborted)return null;
    if(!context.error)return context.data;
    const {data,error}=await client.rpc('get_director_context').abortSignal(requestSignal);
    return error||requestSignal.aborted?null:data;
  };
  const readClosing=signal=>client.from('director_last_xi').select('participant_id,day,kickoff,frozen_at,daily')
    .eq('participant_id',1).abortSignal(signal);
  const readChallenge=async (requestSignal,withClosing=false)=>{
    if(withClosing==='closing'){
      const last=await readClosing(requestSignal);
      if(last.error||requestSignal.aborted)throw Error('private_history_unavailable');
      return last.data;
    }
    const {data,error}=await client.rpc('get_director_challenge').abortSignal(requestSignal);
    if(error||requestSignal.aborted)throw Error('private_history_unavailable');
    if(!withClosing)return data;
    const last=await readClosing(requestSignal);
    if(requestSignal.aborted)throw Error('private_history_unavailable');
    return [...data,...(last.data||[]).map(r=>({...r,closing:true}))];
  };
  const attachAlerts=(panel,active)=>{
    import('./push-panel.mjs?v=336').then(m=>m.mountAlerts(panel,active,client,config))
      .catch(()=>{}); // Push support is optional. Keep the Director usable offline.
  };
  entry({...options,verify,readPrivate,readChallenge,attachAlerts});
}
