'use strict';
// Read only the rendered current-season Puntos chart. Blank bars and explicit
// zeroes remain different. Separate evidence for pending and non-playing marks.
function scorecard({id,league}){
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
module.exports={scorecard,readCards};
