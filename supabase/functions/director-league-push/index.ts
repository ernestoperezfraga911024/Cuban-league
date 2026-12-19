// Build with node scripts/director-last-package.cjs director-league-push.
// Public sports feeds. Management requires possession of the full subscription.
// Background runs require a single-use ticket minted by the private scheduler.
import webpush from 'npm:web-push@3.6.7';
import {kinds} from './director/alerts.mjs';
import {subscription} from './director/push-validation.mjs';
import {deviceRequest,processBatch} from './director/league-notices.mjs';

const origin='https://ernestoperezfraga911024.github.io';
const root=Deno.env.get('SUPABASE_URL')!;
const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'content-type, apikey','Cache-Control':'no-store'};
const answer=(data:object,status=200)=>Response.json(data,{status,headers:cors});
const denied=()=>answer({error:'denied'},403);
const conflict=()=>answer({error:'refresh'},409);

async function rpc(op:string,args:object){
  const r=await fetch(root+'/rest/v1/rpc/director_league_push_io',{
    method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({op,args}),signal:AbortSignal.timeout(15000)
  });
  if(!r.ok)throw Error('rpc');
  return r.json();
}

function encrypt(device:any,keys:any,id:number,name:string,lines:string[],market=false){
  const test=!name;
  const title=test?'Cuban League · Prueba':'Cuban League · '+name.slice(0,35);
  const data=JSON.stringify({title,body:lines.join('\n').slice(0,850),market,participant:id,
    tag:test?'cl-league-test':crypto.randomUUID()});
  return webpush.generateRequestDetails(device,data,{
    TTL:test?120:1800,urgency:'high',vapidDetails:{subject:origin+'/Cuban-league/',...keys}
  });
}

async function send(device:any,keys:any,id:number,name:string,lines:string[],market=false){
  const target=subscription(device);
  if(!target)throw Error('invalid');
  const req=encrypt(target,keys,id,name,lines,market);
  const headers=new Headers(req.headers);
  headers.delete('content-length');
  const res=await fetch(target.endpoint,{method:'POST',headers,body:req.body,
    redirect:'error',signal:AbortSignal.timeout(8000)});
  await res.body?.cancel();
  if([404,410].includes(res.status))return false;
  if(!res.ok)throw Error('provider');
  return true;
}

async function dispatch(ticket:string){
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ticket))return denied();
  const batch=await rpc('claim',{ticket});
  if(!batch)return denied();
  if(batch.dry){
    const dummy={endpoint:'https://web.push.apple.com/dry-run',keys:{
      auth:crypto.randomUUID().replaceAll('-','').slice(0,22),p256dh:webpush.generateVAPIDKeys().publicKey}};
    if(!encrypt(dummy,batch.keys||webpush.generateVAPIDKeys(),2,'',['Prueba']).body.length)throw Error('crypto');
  }
  const stats=await processBatch(batch,async(d:any,next:any,side:any)=>{
    const {rev}=d;
    if(next.lines.length){
      if(!await rpc('current',{rev}))throw Error('changed');
      if(!await send(d.device,batch.keys,d.id,side.name,next.lines,next.marketOnly)){
        await rpc('expire',{rev});
        return 'expired';
      }
    }
    if(!await rpc('commit',{rev,baseline:next.state,at:batch.packet.at}))throw Error('changed');
    return next.lines.length?'sent':'silent';
  });
  return answer(stats,stats.failed?503:200);
}

async function manage(body:any){
  const args=deviceRequest(body);
  if(!args)return denied();
  const {action}=body;
  const state=await rpc(action,action==='status'?{...args,keys:webpush.generateVAPIDKeys()}:args);
  if(!state)return conflict();
  if(state.wait)return answer({error:'wait'},429);
  if(action==='status')return answer({active:state.active,same:state.same,other:state.other,
    enabled:state.enabled??kinds,limit:state.limit,publicKey:state.publicKey});
  if(action==='settings'||action==='disable')return answer({ok:true});
  const {rev,keys}=state;
  const activation=action==='activate';
  let live;
  try{
    live=await send(args.device,keys,args.id,'',[activation?
      'Avisos activados. La primera revisión guardará tu equipo sin enviarte cambios anteriores.':
      'Tu teléfono recibe los avisos de Cuban League.']);
  }catch(e){
    if(activation)await rpc('expire',{rev});
    throw e;
  }
  if(!live){
    await rpc('expire',{rev});
    return answer({error:'expired'},410);
  }
  if(activation&&!await rpc('confirm',{rev}))return conflict();
  return answer({ok:true});
}

Deno.serve(async request=>{
  if(request.method==='OPTIONS')return new Response(null,{headers:cors});
  if(request.method!=='POST'||!request.headers.get('content-type')?.startsWith('application/json'))return denied();
  const site=request.headers.get('origin');
  if(site&&site!==origin)return denied();
  try{
    if(Number(request.headers.get('content-length'))>10000)return denied();
    const raw=await request.text();
    if(raw.length>10000)return denied();
    const body=JSON.parse(raw);
    if(typeof body?.ticket==='string')return await dispatch(body.ticket);
    if(site!==origin||!body?.action)return denied();
    return await manage(body);
  }catch{return answer({error:'unavailable'},503);}
});
