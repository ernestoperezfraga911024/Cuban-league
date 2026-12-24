// Bundle with node scripts/director-last-package.cjs regular-xi.
// Like director-last-xi, only a single-use database ticket authorizes any work.
import {project} from './director/regular-xi.mjs';
import {feedURL} from './director/evidence.mjs';
import {suspensionURL,verified} from './director/suspensions.mjs';

async function rpc(action:string,body:unknown){
  const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const res=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/regular_'+action,{
    method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(10000)
  });
  if(!res.ok)throw Error('rpc');
  return res.json();
}
async function read(url:string){
  try{
    const r=await fetch(url,{signal:AbortSignal.timeout(9500),credentials:'omit',cache:'no-store'});
    if(r.ok)return await r.json();
  }catch{ /* Optional feeds have separate coverage. */ }
  return null;
}
Deno.serve(async request=>{
  if(request.method!=='POST')return new Response(null,{status:405});
  const ticket=(await request.json().catch(()=>null))?.ticket;
  if(typeof ticket!=='string'||!/^([a-f0-9]{8})-([a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket))
    return new Response(null,{status:401});
  let stage='claim';
  try{
    const input=await rpc('claim',{ticket});
    if(!input)return new Response(null,{status:401});
    stage='catalog';
    const [catalog,feed,bans]=await Promise.all([
      read('https://ernestoperezfraga911024.github.io/Cuban-league/catalog/players.json'),
      read(feedURL),read(suspensionURL)
    ]);
    if(!catalog?.players?.length)throw Error('catalog');
    stage='calculation';
    const now=Date.now();
    const fresh=feed?.season===input.season&&feed.at<=now+300000&&Array.isArray(feed.games)&&feed.games.length<=70;
    const discipline=verified(bans,now)?bans:null;
    const batch=project(input,catalog,fresh?feed.games:[],discipline,now);
    stage='publication';
    const count=await rpc('finish',{ticket,...batch,notes:{...batch.notes,feed:fresh,bans:!!discipline}});
    return Response.json({count});
  }catch{
    if(stage!=='claim')await rpc('finish',{ticket,records:null,games:[],notes:{stage}}).catch(()=>null);
    return Response.json({stage},{status:503});
  }
});
