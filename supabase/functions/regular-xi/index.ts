// Bundle with node scripts/director-last-package.cjs regular-xi.
// Like director-last-xi, only a single-use database ticket authorizes any work.
import profiles from './confirmed/profiles.json' with {type:'json'};
import {confirmedFields,pendingFields} from './director/regular-fields.mjs';
import {mergeCatalog,updates} from './director/catalog-live.mjs';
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
// Only fetch a finished game's verified public match URL when a field is missing.
// A failed lookup leaves previous evidence untouched and the next sweep retries it.
async function collectFields(input:any,catalog:any,now:number,currentProfiles:any){
  const jobs=pendingFields(input,now);
  const games=[];
  if(!jobs.length)return {games,pending:0};
  const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const url=new URL(Deno.env.get('SUPABASE_URL')+'/rest/v1/forecast_history_public');
  url.search=new URLSearchParams({select:'home,away,matchday,source_url',status:'eq.evaluated',season:'eq.2026-27',
    visible:'eq.true',order:'kickoff_at.desc',limit:'140'});
  try{
    const res=await fetch(url,{headers:{apikey:key,Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(3500)});
    if(!res.ok)throw Error('sources');
    const rows=await res.json();
    // Keep the newest fixture first and rotate the second slot so a malformed
    // page cannot indefinitely block other completed matches.
    const pick=jobs.length<=2?jobs:[jobs[0],jobs[1+Math.floor(now/3600000)%(jobs.length-1)]];
    for(const {fixture,official} of pick){
      const src=rows.find((r:any)=>r.home===fixture.home&&r.away===fixture.away&&r.matchday===fixture.matchday)?.source_url;
      if(!/^https:\/\/www\.futbolfantasy\.com\/partidos\/[0-9]+-[a-z0-9-]+$/.test(src))continue;
      try{
        const page=await fetch(src,{headers:{Accept:'text/html'},credentials:'omit',redirect:'error',signal:AbortSignal.timeout(6500)});
        if(!page.ok){await page.body?.cancel();continue}
        const reader=page.body!.getReader(),decoder=new TextDecoder();
        let size=0,html='';
        for(;;){
          const {value,done}=await reader.read();
          if(done)break;
          size+=value.length;
          if(size>7000000){await reader.cancel();throw Error('size')}
          html+=decoder.decode(value,{stream:true});
        }
        html+=decoder.decode();
        const result=confirmedFields(html,fixture,catalog,official,currentProfiles);
        if(result)games.push(result);
      }catch{/* Unknown layouts are never replaced by shirt order. */}
    }
  }catch{/* The club projection can still use the saved fields. */}
  return {games,pending:jobs.length};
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
    const [base,feed,bans,changes]=await Promise.all([
      read('https://ernestoperezfraga911024.github.io/Cuban-league/catalog/players.json'),
      read(feedURL),read(suspensionURL),
      updates({url:Deno.env.get('SUPABASE_URL'),publishableKey:Deno.env.get('SUPABASE_ANON_KEY')}).catch(()=>[])
    ]);
    const catalog=mergeCatalog(base,changes);
    catalog.players=catalog.players.filter((p:any)=>p.active!==false);
    const currentProfiles:any={...profiles};
    for(const x of changes)if(x.active)currentProfiles[x.id]=[...new Set([...(currentProfiles[x.id]||[]),x.slug])];
    if(!catalog?.players?.length)throw Error('catalog');
    stage='calculation';
    const now=Date.now();
    const fresh=feed?.season===input.season&&feed.at<=now+300000&&Array.isArray(feed.games)&&feed.games.length<=70;
    const discipline=verified(bans,now)?bans:null;
    const added=await collectFields(input,catalog,now,currentProfiles);
    const batch=project(input,catalog,[...(fresh?feed.games:[]),...added.games],discipline,now);
    stage='publication';
    const count=await rpc('finish',{ticket,...batch,notes:{...batch.notes,feed:fresh,bans:!!discipline,requested:added.pending,collected:added.games.length}});
    return Response.json({count});
  }catch{
    if(stage!=='claim')await rpc('finish',{ticket,records:null,games:[],notes:{stage}}).catch(()=>null);
    return Response.json({stage},{status:503});
  }
});
