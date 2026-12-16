// Deploy with the shared modules from scripts/director-last-package.cjs.
// No browser session. Only a fresh, single-use database ticket can start a batch.
import {lastXI} from './director/last-xi.mjs';
import {readBans} from './director/suspensions.mjs';

async function rpc(name:string,args:unknown){
  const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const response=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/director_lock_'+name,{
    method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify(args),signal:AbortSignal.timeout(12000)
  });
  if(!response.ok)throw Error('rpc');
  return response.json();
}
async function catalog(){
  const r=await fetch('https://ernestoperezfraga911024.github.io/Cuban-league/catalog/players.json',
    {cache:'no-store',signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error('catalog');
  const raw=await r.json();
  return {players:raw.players.map((p:Record<string,string>)=>({id:p.id,displayName:p.display_name,
    clubId:p.club_id,misterId:p.mister_id})),clubsById:new Map(raw.clubs.map((c:{id:string})=>[c.id,c]))};
}
Deno.serve(async request=>{
  if(request.method!=='POST')return new Response(null,{status:405});
  const ticket=(await request.json().catch(()=>null))?.ticket;
  if(typeof ticket!=='string'||!(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ticket)))
    return new Response(null,{status:401});
  let stage='claim';
  try{
    const packet=await rpc('claim',{ticket});
    if(!packet)return new Response(null,{status:401});
    stage='inputs';
    const [people,bans]=await Promise.all([catalog(),readBans()]);
    stage='selection';
    const records=lastXI(packet,people,bans);
    stage='finish';
    const count=await rpc('finish',{ticket,records});
    return Response.json({count});
  }catch{
    return Response.json({failed:stage},{status:503});
  }
});
