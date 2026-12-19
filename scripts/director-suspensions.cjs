'use strict';
// Discipline only. No model, account, medical or participant data.
const {enrich,readWarnings,banDetail}=require('./discipline-source.cjs');
const {JSDOM,VirtualConsole}=require('jsdom');
const fs=require('node:fs');
const {upcoming}=require('../director/round.mjs');
const catalog=require('../catalog/players.json');
const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
const profileIds=new Map();
for(const [id,slugs] of Object.entries(profiles)){
  for(const slug of slugs){
    if(!profileIds.has(slug))profileIds.set(slug,new Set());
    profileIds.get(slug).add(id);
  }
}
const clubs={athletic:'athletic-club',atletico:'atletico-madrid',celta:'celta-vigo',
  deportivo:'deportivo-la-coruna',barcelona:'fc-barcelona',racing:'racing-santander',betis:'real-betis'};
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const url=day=>'https://www.futbolfantasy.com/laliga/sancionados/'+day;
function identify(roster,name,slug){
  const full=norm(name),words=full.split(' ');
  // Use the same verified profile aliases as the official XI, only within this club.
  // A profile belonging to another player must never fall back to a surname.
  const ids=profileIds.get(slug);
  if(ids){
    const linked=roster.filter(p=>ids.has(p.id));
    if(linked.length!==1||roster.some(p=>p!==linked[0]&&
      (norm(p.display_name)===full||profiles[p.id]?.some(alias=>norm(alias)===full))))return null;
    return linked[0];
  }
  const exact=roster.filter(p=>[norm(p.display_name),norm(p.mister_source?.url?.split('/').pop()||'')].some(key=>key===full||key===norm(slug)));
  if(exact.length)return exact.length===1?exact[0]:null;
  // Require both the initial and complete surname within the SAME club.
  const matches=roster.filter(p=>{
    const [initial,...rest]=norm(p.display_name).split(' ');
    return initial.length===1&&initial===full[0]&&rest.length&&words.length>rest.length&&
      words.slice(-rest.length).join(' ')===rest.join(' ');
  });
  return matches.length===1?matches[0]:null;
}
function parse(html,day,at=new Date().toISOString(),players=catalog.players,allowPending=false){
  if(!Number.isInteger(day)||day<1||day>38)throw Error('invalid_day');
  const dom=new JSDOM(html,{url:url(day),virtualConsole:new VirtualConsole()});
  try{
    const d=dom.window.document;
    if(!d.title.includes('LaLiga 2026/27')||d.querySelector('h1')?.textContent.trim()!=='Sancionados - Jornada '+day||
       d.querySelector('link[rel="canonical"]')?.href!==url(day)||!d.querySelector('.availability-header__date'))throw Error('wrong_round');
    const rows=[],unmatched=[],pendingNames={},seen=new Set(),sources=new Set();
    const entries=d.querySelectorAll('section.sancionados .elemento.sancionado');
    if(entries.length!==d.querySelectorAll('.lesionados_subwrapper .jugador').length||entries.length>120||
      (!entries.length&&!/no hay (?:jugadores )?sancionados/i.test(d.querySelector('.lesionados_subwrapper')?.textContent||'')))throw Error('incomplete_page');
    for(const el of entries){
      const club=el.closest('section').querySelector('header a')?.href.match(/^https:\/\/www\.futbolfantasy\.com\/laliga\/equipos\/([\w-]+)$/)?.[1];
      const team=clubs[club]||club;
      const a=el.querySelector('a.jugador'),slug=a?.href.match(/^https:\/\/www\.futbolfantasy\.com\/jugadores\/([\w-]+)$/)?.[1];
      const reason=el.querySelector('.sancion')?.textContent.trim().match(/^(Roja directa|Acumulación de tarjetas|Doble amarilla|Sanción disciplinaria)/i)?.[1];
      if(!catalog.clubs.some(c=>c.id===team)||!slug||!a.textContent.trim()||!reason)throw Error('invalid_card');
      const ref=team+'/'+slug;
      if(sources.has(ref))throw Error('duplicate_player');
      sources.add(ref);
      const detail=banDetail(el,reason);
      const p=identify(players.filter(x=>x.club_id===team),a.textContent,slug);
      if(!p){unmatched.push(ref);pendingNames[ref]=a.textContent.trim().slice(0,80);continue;}
      if(seen.has(p.id))throw Error('duplicate_player');
      seen.add(p.id);
      rows.push({season:'2026-27',matchday:day,team,player_id:p.id,status:'suspended',reason,...detail});
    }
    if(!allowPending&&!rows.length&&unmatched.length)throw Error('no_matching_ids');
    return {season:'2026-27',day,at,rows,unmatched,pendingNames};
  }finally{dom.window.close();}
}
async function collect(){
  global.window??={};require('../supabase-config.js');
  const cfg=window.CUBAN_LEAGUE_SUPABASE;
  const res=await fetch(cfg.url+'/rest/v1/director_league_sports?select=calendar&season=eq.2026-27',
    {headers:{apikey:cfg.publishableKey},signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error('calendar_'+res.status);
  const now=Date.now(),calendar=(await res.json())[0]?.calendar;
  const round=upcoming([],now,calendar);
  if(!round||!calendar?.some(x=>x.day===round.day&&Date.parse(x.kickoff)===round.start))throw Error('no_confirmed_round');
  const resp=await fetch(url(round.day),{signal:AbortSignal.timeout(30000),redirect:'error'});
  if(!resp.ok)throw Error('source_'+resp.status);
  const data=await enrich(parse(await resp.text(),round.day,undefined,catalog.players,true),calendar,{identify,clubs,players:catalog.players});
  if(Date.now()>=round.start)throw Error('closed');
  return data;
}
if(require.main===module)collect().then(data=>{
  fs.writeFileSync(process.argv[2],JSON.stringify(data)+'\n');
  console.log(JSON.stringify({day:data.day,count:data.rows.length,warnings:data.warnings?.length,status:data.status,unmatched:data.unmatched,warningsUnmatched:data.warningsUnmatched,warningsPending:!!data.warningsPending}));
}).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={parse,collect,parseWarnings:(html,day)=>readWarnings(html,day,{identify,clubs,players:catalog.players})};
