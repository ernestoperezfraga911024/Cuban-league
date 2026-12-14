'use strict';
const {ORIGIN,DEFAULTS,fail}=require('./core.cjs');
const {selectLeague}=require('./league-context.cjs');
const {waitStable}=require('./collector.cjs');
const {sealSession}=require('./seal-session.cjs');

// Private, read-only format check. Return numeric labels and layout of sporting
// sections only. No HTML, query strings, global storage, bids or balance.
function pointLayout({id,league}){
 const active=document.querySelector('a.active[href*="action/change?id_community="]');
 if(!active||new URL(active.href).searchParams.get('id_community')!==league||
   location.pathname.split('/')[1]!=='players'||location.pathname.split('/')[2]!==id)return null;
 const text=e=>(e?.textContent||'').replace(/\s+/g,' ').trim();
 const visible=e=>e&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const headings=[...document.querySelectorAll('.section-title')].filter(visible);
 const end=headings.find(e=>text(e)==='Historial de puntos');
 if(!end)return null;
 const cls=e=>[...e.classList].filter(v=>/^[a-z][a-z0-9_-]{0,42}$/i.test(v)).slice(0,5).join('.');
 const blocked=e=>e.matches('input,select,textarea,script,style,iframe,noscript')||/money|balance|bid-|transfer|clause|user-|comment|record|wallet|market-/i.test(cls(e));
 const clean=t=>/^(?:(?:J(?:ornada)?|Media|Total|PTS|Puntos|temporada|min|sin jugar|no jugó|titular|suplente|aplazado|pendiente|racha|partidos|estadísticas|casa|fuera|hoy|ayer)|[0-9\s.,'’:+%/()–−-]){1,40}$/i.test(t)&&!/[0-9]{5}|[0-9]\.[0-9]{3}/.test(t)?t:'';
 const shape=(root,limit)=>{
  const list=[];
  function walk(e,depth){
   if(!visible(e)||blocked(e)||depth>10||list.length>=limit)return;
   if(e!==root&&e.matches('.section-title'))return;
   const label=clean([...e.childNodes].filter(x=>x.nodeType===3).map(x=>x.nodeValue).join(' ').trim());
   const hint=clean(e.getAttribute('title')||e.getAttribute('aria-label')||'');
   const team=e.getAttribute('src')?.match(/teams\/(\d+)\.png/)?.[1];
   list.push([depth,e.localName,cls(e),label,hint,team||''].join('|').replace(/\|+$/,''));
   for(const c of e.children)walk(c,depth+1);
  }
  walk(root,0);
  return list;
 };
 const segments=headings.map(h=>{
  const title=text(h);
  if(!/punto|jornada|partido|estad.stica|temporada|rendimiento|puntuaci|racha|media|historial de valor|detalle/i.test(title)||title.length>54)return null;
  return {title,container:cls(h.parentElement),rows:shape(h.nextElementSibling,105)};
 }).filter(Boolean);
 const root=end.closest('.panel,.page,main,.content')||end.parentElement;
 const labels=[...root.querySelectorAll('*')].filter(e=>visible(e)&&e.childElementCount===0&&/^(media|puntos|pts|J\s*\d{1,2}|jornada \d{1,2}|temporada|partidos|estadísticas)$/i.test(text(e))).slice(0,9)
   .map(e=>({name:text(e),path:[e,e.parentElement,e.parentElement.parentElement].map(cls),tree:shape(e.parentElement,14)}));
 const classes=[...new Set([...root.querySelectorAll('*')].filter(e=>visible(e)&&!blocked(e)).map(cls).filter(c=>/player|point|score|mark|match|jornada|gameweek|round|stat|average|played|chart|season|fixture|week/i.test(c)))].slice(0,85);
 return {id,segments,labels,classes};
}
async function openProfile(tab,player,reader=pointLayout){
 const url=new URL(player.sourceUrl);
 if(url.origin!==ORIGIN||url.username||url.password||url.hash||url.search||!/^\d+$/.test(player.playerId)||
    url.pathname.split('/')[1]!=='players'||url.pathname.split('/')[2]!==player.playerId)fail('invalid_player_link');
 const response=await tab.goto(url.href,{waitUntil:'domcontentloaded',timeout:18000});
 if(!response?.ok()||new URL(tab.url()).origin!==ORIGIN)fail('score_navigation_failed');
 return waitStable(()=>tab.evaluate(reader,{id:player.playerId,league:DEFAULTS.leagueId}),r=>r?.id===player.playerId,
    {timeout:12000,stableFor:400,interval:210,label:'sport_history'});
}
async function scoreRun({request,mode}){
 const started=Date.now();
 const state=await request('begin',{mode:'test',points:mode,dispatchId:''});
 if(state.skipped)return state;
 let browser,finishing=false;
 try{
  if(state.pointMode!==mode||!['score_sample','scores'].includes(mode))fail('score_mode_disabled');
  const backup=require('./restore-archive.cjs').restoreArchive(state.archive);
  const market=backup.captures.at(-1);
  const ids=new Set(mode==='scores'?state.pointIds:['59593','29403','58954']);
  const players=market.players.filter(p=>ids.has(p.playerId)).sort((a,b)=>Number(b.ownerId==='4776132')-Number(a.ownerId==='4776132'));
  if(!players.length)fail('score_players_not_found');
  browser=await require('playwright').chromium.launch({headless:true});
  const ctx=await browser.newContext({storageState:state.storageState,locale:'es-ES',timezoneId:'America/New_York',viewport:{width:1280,height:900}});
  delete state.storageState;
  const tab=await ctx.newPage();
  await tab.goto(ORIGIN+'/feed',{waitUntil:'domcontentloaded',timeout:30000});
  if(new URL(tab.url()).origin!==ORIGIN)fail('login_required');
  await selectLeague(tab,DEFAULTS,{wait:waitStable});
  const profiles=mode==='scores'?await require('./scorecard.cjs').readCards(ctx,tab,players,openProfile):[];
  if(mode==='score_sample')for(const p of players)profiles.push(await openProfile(tab,p));
  const packet={points:mode,profiles,sealedSession:sealSession(await ctx.storageState(),state.publicKey)};
  if(Buffer.byteLength(JSON.stringify(packet))>3650000)fail('score_size_exceeded');
  finishing=true;
  const receipt=await request('finish',packet);
  console.log(JSON.stringify({status:receipt.outcome,profiles:receipt.count,elapsedMs:Date.now()-started,aiCalls:0}));
  return receipt;
 }catch(e){
  if(!finishing)await request('fail',{code:'score_read_failed'}).catch(()=>{});
  throw e;
 }finally{if(browser)await browser.close();}
}
module.exports={pointLayout,openProfile,scoreRun};
