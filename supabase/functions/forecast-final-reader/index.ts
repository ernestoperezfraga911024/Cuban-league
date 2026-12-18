import {parseHTML} from 'npm:linkedom@0.18.12';
import {collect} from './reader.mjs';
const base=Deno.env.get('SUPABASE_URL')!,key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
async function rpc(op:string,cap:string,body:unknown=null){
 const r=await fetch(base+'/rest/v1/rpc/forecast_final_worker',{method:'POST',signal:AbortSignal.timeout(6500),
 headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({op,cap,body})});
 if(!r.ok)throw Error('rpc');
 return await r.json();
}
Deno.serve(async(request:Request)=>{
 const cap=request.headers.get('X-Forecast-Ticket')||'';
 if(request.method!=='POST'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(cap))return new Response(null,{status:401});
 try{
  const job=await rpc('claim',cap);
  if(!job)return new Response(null,{status:401});
  const rows=await collect(job,(s:string)=>parseHTML(s).document).catch(()=>[]);
  const n=await rpc('finish',cap,rows);
  return new Response(null,{status:typeof n==='number'?204:409});
 }catch{return new Response(null,{status:503})}
});
