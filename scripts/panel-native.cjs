'use strict';
// The public endpoint returns one boolean, never a schedule, token or participant.
const {readFileSync,appendFileSync}=require('node:fs');
const allowed=new Set(['ban','acts','ball','prob','crypt']);
async function native(job,request=fetch){
 if(!allowed.has(job))throw Error('Unknown job');
 const cfg=readFileSync(require.resolve('../supabase-config.js'),'utf8');
 const url=cfg.match(/url:\s*'([^']+)'/)?.[1],key=cfg.match(/publishableKey:\s*'([^']+)'/)?.[1];
 if(!key||url!=='https://pyahosamoisqcbpvzwka.supabase.co')throw Error('Missing public config');
 const r=await request(url+'/rest/v1/rpc/cuban_native_schedule',{method:'POST',redirect:'error',
   headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({kind:job}),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Schedule guard '+r.status);
 const useNative=await r.json();
 if(typeof useNative!=='boolean')throw Error('Invalid schedule guard');
 return useNative;
}
if(require.main===module)native(process.argv[2]).then(enabled=>{
 appendFileSync(process.env.GITHUB_OUTPUT,'native='+enabled+'\n');
 console.log(enabled?'Horario original':'El panel ya gestiona los horarios');
}).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={native};
