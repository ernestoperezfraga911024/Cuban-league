// Probe only the timestamp of the shared publication. Recheck eligibility
// after the request: the user may have edited the plan or left this profile.
export function watchMarket({config,signal,capturedAt,active,update}){
  if(signal.aborted||!Number.isFinite(capturedAt)||!config?.url||!config.publishableKey)return;
  const schedule=()=>setTimeout(check,120000);
  let timer=schedule(),request;
  signal.addEventListener('abort',()=>{clearTimeout(timer);request?.abort();},{once:true});
  async function check(){
    if(signal.aborted)return;
    let timeout;
    try{
      if(!active())return;
      const url=new URL(config.url+'/rest/v1/mister_market_public');
      url.search=new URLSearchParams({select:'captured_at',league_id:'eq.649733',season:'eq.2026-27',limit:'1'});
      request=new AbortController();
      timeout=setTimeout(()=>request.abort(),15000);
      const response=await fetch(url,{headers:{apikey:config.publishableKey},signal:request.signal,
        credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
      if(!response.ok)return;
      const rows=await response.json();
      if(!Array.isArray(rows)||rows.length!==1||typeof rows[0]?.captured_at!=='string')return;
      const at=Date.parse(rows[0].captured_at);
      if(at>capturedAt&&at<=Date.now()&&!request.signal.aborted&&active())await update(at);
    }catch{
      // Never clear an existing comparison because polling failed.
    }finally{
      clearTimeout(timeout);request=null;
      if(!signal.aborted)timer=schedule();
    }
  }
}
