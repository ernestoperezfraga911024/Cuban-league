// Public predictions only. Every club must match its reviewed fixture and roster.
const text=node=>(node?.textContent||'').replace(/\s+/g,' ').trim();
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function check(v){if(!v)throw Error('unverified')}
export function resolve(team,source,names){
 check(names.length===11);
 const index=new Map(),roster=new Set(team.roster.map(([id])=>id));
 const add=(name,id)=>{
  if(!name||!roster.has(id))return;
  const k=norm(name);
  if(!k)return;
  if(index.has(k)&&index.get(k)!==id)index.set(k,null);else index.set(k,id);
 };
 for(const s of team.sources){
  for(const x of [s,...s.votes||[]]){
   if(x.names?.length===11&&x.ids?.length===11)x.names.forEach((name,i)=>add(name,x.ids[i]));
  }
 }
 for(const [id,name] of team.roster)add(name,id);
 const ids=names.map(name=>index.get(norm(name)));
 check(ids.every(Boolean)&&new Set(ids).size===11);
 return ids;
}
export function verify(doc,job){
 const h=doc.querySelector('.encabezado-partido');
 const date=Object.fromEntries(new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',day:'2-digit',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(job.kickoff_at)).map(p=>[p.type,p.value]));
 const header=text(h);
 check(job.season==='2026-27'&&header.includes('LaLiga 2026/27')&&
 new RegExp('Jornada '+job.matchday+'(?![0-9])').test(header)&&
 header.includes(date.day+' de '+date.month+' del '+date.year+' a las '+date.hour+':'+date.minute+'h'));
 check(![...doc.querySelectorAll('section.alineaciones header')].some(x=>/alineaciones confirmadas/i.test(text(x))));
}
export function extract(doc,which,side,job){
 const index=side==='local'?0:1;
 if(which==='futbolfantasy'){
  // LinkeDOM preserves the mixed-case data-onceFF attribute, unlike a browser.
  const fields=doc.querySelectorAll('.match-p11-side.row-'+side);
  check(fields.length===1);
  return [...fields[0].querySelectorAll('*')]
    .filter(n=>(n.getAttribute('data-onceFF')??n.getAttribute('data-onceff'))==='titular')
    .map(n=>text(n.querySelector('.truncate-name')));
 }
 const heading=which==='comuniate'?text(doc.querySelector('h1')):text(doc.querySelector('title'));
 check(/alineaci[oó]n(?:es)? probable/i.test(heading)&&new RegExp('Jornada '+job.matchday+'(?![0-9])','i').test(heading));
 if(which==='jornadaperfecta'){
  const fields=doc.querySelectorAll('.campo-futbol');check(fields.length===2);
  return [...fields[index].querySelectorAll('.campo-fila')].map(n=>text(n.querySelector('.player-name-pintar > a'))).filter(Boolean);
 }
 check(doc.querySelectorAll('.cuerpo_campo').length===1);
 return [...doc.querySelectorAll('.cuerpo_campo .jugador_campo .nombre_jugador')].map(n=>[...n.childNodes].filter(x=>x.nodeType===3).map(text).join(' ').trim()).filter(Boolean);
}
function number(raw,key){
 const value=raw.match(new RegExp('window\\.'+key+'\\s*=\\s*(\\d+)\\s*;'))?.[1];check(value);return value;
}
async function leader(team,ff,side,job,read){
 const match=team.sources.find(s=>s.id==='predicted11')?.url;
 const id=job.urls.futbolfantasy.match(/\/partidos\/(\d+)-/)[1];
 check(/^https:\/\/www\.predicted11\.com\/es\/laliga\/partido\/\d+-[a-z0-9-]+$/.test(match)&&match.includes('/partido/'+id+'-'));
 const club=ff.querySelector('.match-p11-side.row-'+side).getAttribute('data-match-p11-team');
 const slug=ff.querySelectorAll('a[href*="predicted11.com/es/laliga/equipo/"]')[side==='local'?0:1].getAttribute('href').split('/').pop();
 check(/^[a-z0-9-]+$/.test(slug)&&/^\d+$/.test(club));
 const fixture=await read(match);
 check(+text(fixture.doc.body).match(/para la jornada\s+(\d+)\s+de LaLiga/i)?.[1]===job.matchday);
 const root='https://www.predicted11.com',url=root+'/es/laliga/ranking-equipo/'+slug;
 check([...fixture.doc.querySelectorAll('a[href]')].some(a=>new URL(a.getAttribute('href'),match).href===url));
 const page=await read(url);
 const authors=[...page.doc.querySelectorAll('a.ranking-link-block')].filter(a=>text(a.querySelector('.user-index'))==='1');
 check(authors.length===1);
 const author=authors[0].querySelector('[data-user-id]').getAttribute('data-user-id');
 const profile=new URL(authors[0].getAttribute('href'),url);
 check(profile.origin===root&&profile.pathname.startsWith('/es/usuario/')&&!/\/futbolfantasy$/i.test(decodeURIComponent(profile.pathname)));
 const p=await read(profile.href);
 check(number(p.raw,'profileUserId')===author);
 const season=number(p.raw,'currentTemporadaId'),group=number(p.raw,'grupoId');
 check(text(p.doc.querySelector('#ligaFilter option[value="'+season+'"]'))==='LaLiga 26/27');
 const script=[...p.doc.querySelectorAll('script[src]')].map(n=>n.getAttribute('src')).find(s=>/\/js\/profile-show\.js(?:\?|$)/.test(s));
 const scriptUrl=new URL(script,profile);
 check(scriptUrl.origin===root&&scriptUrl.pathname==='/js/profile-show.js');
 const js=(await read(scriptUrl.href,false)).raw;
 // The same anonymous, read-only public ballot used by the normal collector.
 const guest=js.match(/\w+=\{username:"Invitado",id:"(\d+)",apiToken:"([A-Za-z0-9]+)"/);
 check(guest&&js.includes('/juegos/participacion-criterios/'));
 const data=await read('https://frpg.predicted11.com/api/juegos/participacion-criterios/'+[author,club,group,job.matchday,'get',guest[1]+'-'+guest[2]].join('/'),false);
 const vote=JSON.parse(data.raw);
 check(String(vote.temporada)===season&&Number(vote.jornada)===job.matchday&&String(vote.info_respuesta)===club);
 return {at:data.at,names:vote.participacion.map(p=>p.nombre.trim())};
}
export async function collect(job,parse,request=fetch){
 const results=[],cache=new Map(),end=Date.parse(job.deadline),budget=AbortSignal.timeout(63000);
 async function load(url,html){
  const u=new URL(url);
  check(['https://www.futbolfantasy.com','https://www.jornadaperfecta.com','https://www.comuniate.com','https://www.predicted11.com','https://frpg.predicted11.com'].includes(u.origin)&&!u.password&&!u.username&&Date.now()<end);
  const res=await request(u,{redirect:'error',signal:AbortSignal.any([budget,AbortSignal.timeout(13000)]),headers:{Accept:html?'text/html':'*/*'}});
  check(res.ok);
  let raw='',size=0;
  const reader=res.body.getReader(),decoder=new TextDecoder();
  try{
   while(true){
    const {value,done}=await reader.read();if(done)break;
    size+=value.length;check(size<=6500000);
    raw+=decoder.decode(value,{stream:true});
    if(u.hostname==='www.comuniate.com'&&raw.includes('cuerpo_campo')&&raw.length>raw.indexOf('cuerpo_campo')+130000)break;
   }
  }finally{await reader.cancel().catch(()=>{})}
  raw+=decoder.decode();const at=new Date().toISOString();
  check(Date.now()<end);
  const doc=html?parse(raw.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,s=>(s.match(/^<script\b[^>]*\bsrc=[^>]*>/i)?.[0]||'')+'</script>').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'')):null;
  if(html&&u.hostname!=='www.predicted11.com')check(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')===url);
  return {raw,doc,at};
 }
 function read(url,html=true){if(!cache.has(url))cache.set(url,load(url,html));return cache.get(url)}
 const ff=await read(job.urls.futbolfantasy);
 verify(ff.doc,job);
 await Promise.all((job.teams||[]).map(async team=>{
  const side=team.team===job.home?'local':'visitante';
  await Promise.allSettled(['futbolfantasy','comuniate','jornadaperfecta','predicted11'].map(async source=>{
   const s=team.sources.find(x=>x.id===source);
   let names,at;
   if(source==='predicted11')({names,at}=await leader(team,ff.doc,side,job,read));
   else{
    check(source==='comuniate'?/^https:\/\/www\.comuniate\.com\/equipos\/\d+\/[a-z0-9-]+-alineacion$/.test(s.url):job.urls[source]===s.url);
    const page=await read(s.url);
    names=extract(page.doc,source,side,job);at=page.at;
   }
   const ids=resolve(team,source,names);
   if(Date.now()<end)results.push({team:team.team,source,ids,at});
  }));
 }));
 return results;
}
