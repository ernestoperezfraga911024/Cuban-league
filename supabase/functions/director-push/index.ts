// Pack using node scripts/director-last-package.cjs director-push.
// Authenticated account operations OR a single-use database ticket. Never trust a profile ID.
import webpush from 'npm:web-push@3.6.7';
import {kinds,marketKinds} from './director/alerts.mjs';
import {evaluatePilot} from './director/market-notices.mjs';
import {recommendation} from './director/push-team.mjs';
import {preferences,subscription} from './director/push-validation.mjs';

const origin='https://ernestoperezfraga911024.github.io';
const root=Deno.env.get('SUPABASE_URL')!;
const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'content-type, authorization, apikey, x-client-info','Cache-Control':'no-store'};
const answer=(data:object,status=200)=>Response.json(data,{status,headers:cors});
const denied=()=>answer({error:'denied'},403);
const conflict=()=>answer({error:'refresh'},409);

async function rpc(op:string,args:object){
  const response=await fetch(root+'/rest/v1/rpc/director_push_io',{
    method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({op,args}),signal:AbortSignal.timeout(14000)
  });
  if(!response.ok)throw Error('rpc');
  return response.json();
}
async function identity(token:string|null){
  if(!token?.startsWith('Bearer ')||token==='Bearer '+key)return null;
  const r=await fetch(root+'/auth/v1/user',{headers:{apikey:key,Authorization:token},
    signal:AbortSignal.timeout(6000)});
  if(!r.ok)return null;
  const user=await r.json();
  return typeof user.id==='string'&&!user.is_anonymous?user.id:null;
}
function encrypt(device:any,keys:any,lines:string[],test=false,market=false){
  const title=test?'Cuban League · Prueba':market?'Cuban League · Mercado':'Cuban League · Director Deportivo';
  const body=lines.join('\n').slice(0,850);
  const data=JSON.stringify({title,body,market,tag:test?'cl-test':crypto.randomUUID()});
  return webpush.generateRequestDetails(device,data,{
    TTL:test?120:1800,urgency:'high',vapidDetails:{subject:origin+'/Cuban-league/',...keys}
  });
}
async function send(device:any,keys:any,lines:string[],test=false,market=false){
  const valid=subscription(device);
  if(!valid)throw Error('device');
  const req=encrypt(valid,keys,lines,test,market);
  const headers=new Headers(req.headers);
  headers.delete('content-length');
  const res=await fetch(valid.endpoint,{method:'POST',headers,body:req.body,
    redirect:'error',signal:AbortSignal.timeout(9000)});
  await res.body?.cancel();
  if([404,410].includes(res.status))return false;
  if(!res.ok)throw Error('provider');
  return true;
}
async function project(packet:any){
  try{return await recommendation(packet);}
  catch{return null;} // Keep the previous side. A confirmed clause can still be sent.
}
async function dispatch(ticket:string){
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ticket))return denied();
  const state=await rpc('claim',{ticket,keys:webpush.generateVAPIDKeys()});
  if(!state)return denied();
  const {packet,baseline,enabled,device,rev,keys,dry}=state;
  const team=await project(packet);
  const next=evaluatePilot(baseline,packet,team,enabled||kinds);
  if(dry){
    // Exercise real encryption with an ephemeral recipient, never perform delivery.
    const dummy={endpoint:'https://web.push.apple.com/dry-run',keys:{
      auth:crypto.randomUUID().replaceAll('-','').slice(0,22),p256dh:webpush.generateVAPIDKeys().publicKey}};
    const proof=encrypt(dummy,keys,['Prueba'],true);
    return answer({dry:true,encrypted:proof.body.length>0,day:team?.round.day||null,
      starters:team?.xi?.lineup.length??0,captain:!!team?.xi?.captain,
      clauses:packet.events.length,notices:next.lines.length,market:next.checks});
  }
  if(!device||!baseline||!preferences(enabled))return denied();
  const sent=next.lines.length>0;
  if(sent&&!await send(device,keys,next.lines,false,next.marketOnly)){
    await rpc('expire',{rev});
    return answer({expired:true});
  }
  if(!await rpc('commit',{rev,baseline:next.state,at:packet.at,sent}))return conflict();
  return answer({sent,projected:!!team});
}
async function account(request:Request,body:any){
  const uid=await identity(request.headers.get('authorization'));
  if(!uid)return denied();
  const {action}=body;
  let {enabled}=body;
  const state=await rpc('account',{uid,inputs:action==='activate',keys:webpush.generateVAPIDKeys()});
  if(!state)return denied();
  const {rev,device,keys,packet}=state;
  const same=!!device&&body.endpoint===device.endpoint;
  if(action==='status')return answer({active:!!device,same,enabled:state.enabled||kinds,
    publicKey:keys.publicKey});
  if(action==='disable'){
    if(!await rpc('disable',{uid,rev}))return conflict();
    return answer({ok:true});
  }
  if(action==='settings'&&same&&preferences(enabled)){
    // A cached six-switch client cannot express the new preferences.
    if(!body.marketSettings)enabled=[...new Set([...enabled,...marketKinds.filter(k=>state.enabled?.includes(k))])];
    if(!await rpc('settings',{uid,rev,enabled}))return conflict();
    return answer({ok:true});
  }
  if(action==='test'&&same){
    if(!await send(device,keys,['Los avisos de tu equipo están activos.'],true)){
      await rpc('expire',{rev});
      return answer({error:'expired'},410);
    }
    return answer({ok:true});
  }
  if(action!=='activate'||device||!preferences(enabled))return conflict();
  const target=subscription(body.device);
  if(!target)return answer({error:'invalid'},400);
  const team=await project(packet);
  const baseline=evaluatePilot(null,packet,team,enabled).state;
  if(!await send(target,keys,['Este teléfono ya recibe los avisos de tu equipo.'],true))
    return answer({error:'expired'},410);
  if(!await rpc('activate',{uid,rev,device:target,enabled,baseline,at:packet.at,sent:true}))return conflict();
  return answer({ok:true,projected:!!team});
}

Deno.serve(async req=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(req.method!=='POST')return denied();
  const site=req.headers.get('origin');
  if(site&&site!==origin)return denied();
  try{
    if(Number(req.headers.get('content-length'))>10000)return denied();
    const body=await req.json();
    if(typeof body?.ticket==='string')return await dispatch(body.ticket);
    if(!body?.action)return denied();
    return await account(req,body);
  }catch(e){
    const reason=['rpc','device','provider'].includes(e?.message)?e.message:'unavailable';
    return answer({error:reason},503);
  }
});
