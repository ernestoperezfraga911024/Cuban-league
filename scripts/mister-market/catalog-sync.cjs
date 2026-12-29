'use strict';
const {runInNewContext}=require('node:vm');
const fs=require('node:fs');
const base=require('../../catalog/players.json');
const config={window:{}};
runInNewContext(fs.readFileSync(require.resolve('../../supabase-config.js'),'utf8'),config);
async function liveCatalog(strict=false){
  const {mergeCatalog,updates}=await import('../../director/catalog-live.mjs');
  try{return mergeCatalog(base,await updates(config.window.CUBAN_LEAGUE_SUPABASE))}
  catch(error){if(strict)throw error;return base}
}
const norm=s=>String(s||'').normalize('NFD').replace(/\p{Mark}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const slugOf=p=>p.mister_source?.url?.split('/').pop()||'';
const same=(a,b)=>a&&['clubId','playerId','sourceUrl','position','name'].every(k=>a[k]===b[k]);
const short=s=>norm(s).replace(/^([a-z])[a-z]+-/,'$1-');
const competing=(p,s,n)=>[p.display_name,p.full_name,p.mister_source?.visible_name].some(v=>v&&
  (norm(v)===norm(n)||norm(v)===s||short(v)===norm(n)))||slugOf(p)===s||p.id===s;

// A reserve-team appearance or a missing search row does not prove a departure.
// Only accept an exact, named first-team registration in a different division.
function outsideRegistration(html,slug){
  const text=tag=>[...html.matchAll(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','gi'))]
    .map(m=>m[1].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim());
  const titles=text('title'),names=text('h1'),clubs=text('h2');
  if(titles.length!==1||names.length!==1||!titles[0].endsWith(' LALIGA HYPERMOTION | LALIGA')
    ||norm(names[0])!==slug||norm(titles[0].split(' LALIGA ')[0])!==slug||!slug.includes('-'))return null;
  const senior=/^(?:Real Oviedo|Real Zaragoza|UD Almería|Unión Deportiva Almería|Granada CF|Real Sporting de Gijón|CD Leganés|Cádiz CF|SD Eibar|Real Valladolid CF|Albacete Balompié|SD Huesca|Burgos CF|CD Castellón|Córdoba CF|UD Las Palmas|CD Mirandés|FC Andorra|AD Ceuta FC|Cultural y Deportiva Leonesa|Girona FC|RCD Mallorca)(?:,? S\.?A\.?D\.?)?$/i;
  return senior.test(clubs[0])?clubs[0]:null;
}
async function checkOutside(slug){
  const url='https://www.laliga.com/jugador/'+slug;
  try{
    const res=await fetch(url,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(3600)});
    if(!res.ok||!res.headers.get('content-type')?.includes('text/html'))return null;
    const destination=outsideRegistration(await res.text(),slug);
    return destination?{destination,url}:null;
  }catch{return null}
}

async function compareCatalog(catalog,previous,current,verify=checkOutside){
  const clubs=new Map(catalog.clubs.map(c=>[c.mister_id,c.id]));
  const currentIds=new Set(current.players.map(p=>p.playerId));
  const old=new Map(previous.players.map(p=>[p.playerId,p]));
  const known=new Map(catalog.players.filter(p=>p.mister_id).map(p=>[p.mister_id,p]));
  if(current.leagueId!=='649733'||current.season!=='2026-27'||!current.catalogComplete||
    !previous.catalogComplete||previous.season!==current.season||previous.leagueId!==current.leagueId||
    Date.parse(previous.completedAt)>=Date.parse(current.completedAt)||currentIds.size!==current.players.length||
    current.clubs.length!==20||clubs.size!==20||current.clubs.some(c=>!clubs.has(c.id))||
    current.players.some(p=>!clubs.has(p.clubId))||new Set(current.players.map(p=>p.clubId)).size!==20)
    throw Error('catalog_coverage');
  const changes=[],pending=[],outside=[],reserved=new Set();
  function wait(kind,mid,name,team){pending.push([kind,mid,name,team])}
  for(const p of current.players){
    const mid=p.playerId,team=clubs.get(p.clubId),prior=known.get(mid);
    if(prior?.club_id===team&&prior.active!==false)continue;
    const slug=p.sourceUrl?.split('/').pop();
    if(!/^[a-z0-9-]{1,90}$/.test(slug)||p.sourceUrl!=='https://mister.mundodeportivo.com/players/'+mid+'/'+slug||
       !['PT','DF','MC','DL'].includes(p.position)||!p.name||/[<>]/.test(p.name)||p.name.length>90){
      wait('identity',mid,p.name,team);continue;
    }
    if(!same(old.get(mid),p)){wait('confirm',mid,p.name,team);continue}
    let id=prior?.id,kind=prior?.active===false?'return':'move';
    if(prior){
      if(slugOf(prior)?slugOf(prior)!==slug:norm(prior.display_name)!==norm(p.name)){
        wait('identity',mid,p.name,team);continue;
      }
    }else{
      const matches=catalog.players.filter(x=>competing(x,slug,p.name));
      const candidate=matches[0];
      if(!matches.length){
        id='mister-'+mid;kind='add';
        if(catalog.players.some(x=>x.id===id)){wait('identity',mid,p.name,team);continue}
      }else if(matches.length===1&&!candidate.mister_id&&candidate.club_id===team&&candidate.active!==false
        &&candidate.position===p.position&&[candidate.full_name,candidate.display_name].some(v=>norm(v)===slug)
        &&slug.includes('-')&&slug.split('-')[0].length>1){
        id=candidate.id;kind='link';
      }else{wait('identity',mid,p.name,team);continue}
      if(current.players.some(x=>x.playerId!==mid&&
        (x.sourceUrl.split('/').pop()===slug||(x.clubId===p.clubId&&norm(x.name)===norm(p.name))))){
        wait('identity',mid,p.name,team);continue
      }
    }
    if(reserved.has(id))throw Error('catalog_duplicate');
    reserved.add(id);
    changes.push({kind,id,mister_id:mid,club_id:team,previous:prior?.club_id||null,
      display_name:p.name,position:p.position,slug,active:true});
  }
  for(const [mid,p] of known){
    if(currentIds.has(mid)||p.active===false)continue;
    const slug=slugOf(p);
    if(old.has(mid)||!/^([a-z0-9-]{1,90})$/.test(slug)||!slug.includes('-')
      ||catalog.players.some(x=>x.id!==p.id&&slugOf(x)===slug)){
      wait('absent',mid,p.display_name,p.club_id);continue;
    }
    outside.push([mid,p,slug]);
  }
  if(outside.length>30||changes.length>30||pending.length>60)throw Error('catalog_volume');
  // Limit independent lookups to four in parallel. Errors only keep a case pending.
  for(let i=0;i<outside.length;i+=4){
    await Promise.all(outside.slice(i,i+4).map(async ([mid,p,slug])=>{
      const proof=await verify(slug).catch(()=>null);
      if(!proof){wait('absent',mid,p.display_name,p.club_id);return}
      changes.push({kind:'exit',id:p.id,mister_id:mid,club_id:p.club_id,previous:p.club_id,
        display_name:p.display_name,position:p.position,slug,active:false,proof});
    }));
  }
  return {snapshot:current.snapshotHash,changes,pending,clubs:20};
}
async function reconcileCatalog(previous,current){
  try{return await compareCatalog(await liveCatalog(true),previous,current)}
  catch{return {error:'catalog_not_verified'}}
}
module.exports={liveCatalog,compareCatalog,reconcileCatalog,outsideRegistration};
