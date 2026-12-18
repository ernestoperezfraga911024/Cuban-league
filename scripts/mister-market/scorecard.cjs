'use strict';
// Read only the rendered current-season Puntos chart. Blank bars and explicit
// zeroes remain different. Separate evidence for pending and non-playing marks.
function scorecard(profile){
 // Playwright serializes the reader and the matchday popup parser separately.
 // Keep the parser self-contained and share it without evaluating page code.
 function extraActions(detailed,stats,additional=[]){
  const sources=[{data:detailed,wrapped:true},{data:stats,wrapped:false},...additional]
   .filter(({data})=>data&&typeof data==='object'&&!Array.isArray(data));
  // In the detailed schema, value is an observation. rating is a points
  // award. Never infer a Sofa rating from that award or from the chart.
  const fields={
   sofa:['sofascoreRating','sofaScoreRating','sofascore_rating'],
   minutes:['minutesPlayed'],keypasses:['keyPasses','keyPass'],tackles:['tackles','totalTackle'],
   clr:['clearances','totalClearance'],saves:['saves'],dribbles:['successfulDribbles','wonContest'],
   target:['shotsOnTarget','onTargetScoringAttempt'],xg:['expectedGoals','xG'],
   intercepted:['interceptions','interceptionWon'],accurate:['accurateCrosses','accurateCross'],
   fouls:['foulsCommitted','fouls'],suffered:['foulsSuffered','foulsDrawn','wasFouled'],
   longballs:['accurateLongBalls'],rec:['ballRecoveries','ballRecovery'],lost:['possessionLost'],
   offtarget:['shotsOffTarget'],bc:['bigChancesCreated'],miss:['bigChancesMissed']
  };
  const extra={};
  for(const [key,names] of Object.entries(fields)){
   const values=new Set();
   for(const {data,wrapped} of sources)for(const name of names){
    if(!Object.hasOwn(data,name))continue;
    const stat=data[name];
    const value=stat&&typeof stat==='object'&&Object.hasOwn(stat,'value')?stat.value:wrapped?null:stat;
    if(typeof value!=='number'&&typeof value!=='string')continue;
    const s=String(value).replace(',','.');
    const pattern=key==='sofa'?/^(?:[1-9]|10)\.\d$/:key==='xg'?/^\d{1,2}(?:\.\d{1,2})?$/:/^\d{1,3}$/;
    const max=key==='minutes'?130:key==='lost'?90:key==='sofa'||key==='xg'?10:50;
    if(pattern.test(s)&&+s<=max&&(key!=='minutes'||+s>0))values.add(+s);
   }
   if(values.size!==1)continue;
   extra[key]=[...values][0];
  }
  return extra;
 }
 if(!arguments.length)return extraActions;
 const {id,league}=profile;
 const active=document.querySelector('a.active[href*="action/change?id_community="]');
 if(!active||new URL(active.href).searchParams.get('id_community')!==league||
   location.pathname.split('/')[1]!=='players'||location.pathname.split('/')[2]!==id)return null;
 const visible=e=>!!e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const text=e=>(e?.textContent||'').replace(/\s+/g,' ').trim();
 const heads=[...document.querySelectorAll('.section-title')].filter(visible);
 const charts=heads.filter(h=>text(h)==='Puntos').map(h=>h.nextElementSibling).filter(e=>e?.matches('.player-points')&&visible(e));
 if(charts.length!==1||!heads.some(h=>text(h)==='Historial de puntos'))return null;
 const chart=charts[0],cards=[...chart.querySelectorAll(':scope > .gw')].filter(visible);
 const rows=[],seen=new Set();
 const icon=e=>{
  const use=e.querySelector('use');
  const name=(use?.getAttribute('href')||use?.getAttribute('xlink:href')||'').split('#').at(-1);
  return /^[a-z][a-z0-9_-]{0,44}$/i.test(name)?name:'';
 };
 for(const card of cards){
  const title=text(card.querySelector(':scope > .title')).match(/^J\s*(\d{1,2})$/);
  if(!title||+title[1]<1||+title[1]>38||seen.has(+title[1]))return null;
  const day=+title[1];seen.add(day);
  const bar=card.querySelector(':scope > .bar'),rival=card.querySelector(':scope > .rival');
  const opponent=rival?.querySelector('img.team-logo')?.getAttribute('src')?.match(/teams\/(\d+)\.png/)?.[1]||'';
  const numbers=bar?[...bar.children].filter(e=>!e.matches('.events')&&visible(e)&&/^[+−-]?\d{1,2}$/.test(text(e))).map(e=>Number(text(e).replace('−','-'))):[];
  if(numbers.length>1)return null;
  const played=card.classList.contains('gw-played');
  const mark=[...card.classList].find(s=>/^gw-[a-z-]{1,30}$/.test(s))||'gw';
  const flags=[...card.querySelectorAll('.events svg')].filter(visible).map(icon).filter(Boolean).slice(0,12);
  const badge=rival?.querySelector('svg');
  const reason=badge?(badge.classList.contains('red')?'red:':'')+icon(badge):'';
  rows.push([day,played&&numbers.length?numbers[0]:null,opponent,played?'played':mark,reason,flags]);
 }
 if(!rows.length)return null;
 const summary={};
 const scope=chart.closest('.sw-profile')||chart.parentElement;
 for(const el of scope.querySelectorAll('.label,.title,.average,.avg,.media,.points,.value')){
   if(!visible(el)||el.closest('.player-points,.box-records,button,form'))continue;
   const key=text(el).toLowerCase();
   if(!['media','puntos','partidos','promedio','pts','pj','minutos'].includes(key))continue;
   const val=[...el.parentElement.children].filter(e=>e!==el&&visible(e)).map(text).filter(s=>/^\d{1,4}([,.]\d{1,2})?$/.test(s));
   if(val.length===1)summary[key]=val[0];
 }
 // Only inspect the most recent scored bar. J23 has fixtures played in
 // advance, so its number alone cannot move the cutoff past J17–22.
 const scored=rows.filter(r=>r[0]>=17&&r[1]!==null);
 const allow23=scored.some(r=>r[0]===22);
 const day=Math.max(...scored.map(r=>r[0]).filter(d=>d!==23||allow23));
 const latest=cards[rows.findIndex(r=>r[0]===day)];
 if(!latest)return {id,rows,summary};
 const attributes=['data-marca_stats_rating_detailed_filtered','data-stats'];
 const nodes=[latest,...latest.querySelectorAll(attributes.map(a=>'['+a+']').join(','))];
 const sources=[];
 for(const el of nodes){
  if(!visible(el)||el.closest('.gw')!==latest||el.closest('form,input,textarea,select,[hidden]'))continue;
  if([latest,el].some(e=>e.hasAttribute('data-id_player')&&e.getAttribute('data-id_player')!==id))continue;
  if(latest.hasAttribute('data-id_gameweek')&&el.hasAttribute('data-id_gameweek')&&
     latest.getAttribute('data-id_gameweek')!==el.getAttribute('data-id_gameweek'))continue;
  const gameweek=latest.getAttribute('data-id_gameweek')||el.getAttribute('data-id_gameweek');
  const parts=[];
  for(const attr of attributes){
   const raw=el.getAttribute(attr);
   if(!raw||raw.length>16384)continue;
   try{
    const data=JSON.parse(raw);
    if(data&&typeof data==='object'&&!Array.isArray(data))parts.push({data,wrapped:attr===attributes[0]});
   }catch{} // A missing or malformed optional attribute must not lose the chart.
  }
  // Mister gameweek IDs differ from the visible round numbers.
  if(parts.some(({data})=>(Object.hasOwn(data,'id_player')&&![id,+id].includes(data.id_player))||
      (gameweek&&Object.hasOwn(data,'id_gameweek')&&![gameweek,+gameweek].includes(data.id_gameweek))))continue;
  sources.push(...parts);
 }
 if(!sources.length)return {id,rows,summary};
 const extra={d:day};
 for(const [key,value] of Object.entries(extraActions(null,null,sources))){
  extra[key]=value;
  // Only ASCII keys, numbers and numeric strings. Pretty JSON bounds the
  // byte count of jsonb::text while preserving all pre-existing labels.
  if(JSON.stringify({...summary,extra},null,1).length>240)delete extra[key];
 }
 if(Object.keys(extra).length>1)summary.extra=extra;
 return {id,rows,summary};
}
async function readCards(ctx,tab,players,open,{duration=14*60000,parallel=3}={}){
 const profiles=[],until=Date.now()+duration;
 let index=0,consecutive=0;
 const pages=[tab];
 while(pages.length<Math.min(parallel,players.length))pages.push(await ctx.newPage());
 async function read(page){
  // Reuse the browser's shared static asset cache across profiles.
  while(Date.now()<until&&index<players.length&&consecutive<8){
   const p=players[index++];
   try{
    const card=await open(page,p,scorecard);
    if(card?.id!==p.playerId||!card.rows.length)throw Error('mismatch');
    profiles.push(card);consecutive=0;
   }catch{consecutive++;}
   if(index%50===0)console.log(JSON.stringify({phase:'scorecards',read:profiles.length,planned:players.length,aiCalls:0}));
   await page.waitForTimeout(200);
  }
 }
 await Promise.all(pages.map(read));
 if(!profiles.length)throw Error('no_scorecards');
 return profiles;
}
module.exports={scorecard,readCards,extraActions:scorecard()};
