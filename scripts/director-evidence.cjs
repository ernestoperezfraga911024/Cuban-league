'use strict';
// Only completed games. Keep the four team statistics and identified appearances,
// never HTML, commentary, images, personal details or copied forecasts.
const fs=require('node:fs');
const {timeline}=require('../director/fixtures.mjs');
const {readFeed,validGame,calibrate}=require('../director/evidence.mjs');
let {players}=require('../catalog/players.json');
const clubs={'elche':'elche-c-f','sevilla':'sevilla-fc','levante':'levante-ud','alaves':'d-alaves',
  'villarreal':'villarreal-cf','rayo-vallecano':'rayo-vallecano','malaga':'malaga-cf','fc-barcelona':'fc-barcelona',
  'real-betis':'real-betis','racing-santander':'r-racing-club','atletico-madrid':'atletico-de-madrid',
  'valencia':'valencia-cf','deportivo-la-coruna':'rc-deportivo','athletic-club':'athletic-club',
  'real-sociedad':'real-sociedad','getafe':'getafe-cf','real-madrid':'real-madrid','osasuna':'c-a-osasuna',
  'espanyol':'rcd-espanyol','celta-vigo':'rc-celta'};
const slug=t=>({elche:'elche-cf',alaves:'deportivo-alaves',osasuna:'ca-osasuna',espanyol:'rcd-espanyol-de-barcelona'})[t]||clubs[t];
const path=g=>'temporada-2026-2027-laliga-ea-sports-'+slug(g.home)+'-'+slug(g.away)+'-'+g.day;
const norm=s=>String(s||'').normalize('NFD').replace(/\p{Mark}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function identify(person,squad){
  const first=norm(person.firstname)[0],last=norm(person.lastname);
  const keys=new Set([norm(person.name),norm(person.nickname)]);
  if(first&&last)keys.add(first+' '+last);
  const matches=squad.filter(p=>keys.has(norm(p.display_name)));
  return matches.length===1?matches[0].mister_id:null;
}
function side(data,key,team){
  const m=data.match,id=m[key+'_team'].id,line=data.data.lineups[key],stats=data.data.stats[key];
  const shape=String(m[key+'_formation']).split('').map(Number);
  if(line.starts.length!==11||line.starts.some(l=>l.status!=='start'||!(l.position>=1&&l.position<=11))||
    line.subs.some(l=>l.status!=='sub')||shape.length<3||shape.reduce((a,b)=>a+b,0)!==10||
    new Set(line.starts.map(l=>l.position)).size!==11)return null;
  const squad=players.filter(p=>p.club_id===team&&p.mister_id);
  const roles=['PT',...shape.flatMap((n,i)=>Array(n).fill(!i?'DF':i===shape.length-1?'DL':i>1?'MP':'MC'))];
  const all=[...line.starts,...line.subs].map(l=>({person:l.person,mid:identify(l.person,squad),
    role:l.status==='start'?roles[l.position-1]:'B',start:l.status==='start'?0:null,end:90,pen:0,exit:''}));
  const swaps=[];
  const find=l=>{
    const a=all.filter(p=>p.person.name===l?.person?.name&&p.person.nickname===l?.person?.nickname);
    return a.length===1?a[0]:null;
  };
  for(const e of [...data.events].sort((a,b)=>a.time-b.time)){
    if(e.decision==='cancelled')continue;
    const {collection,name}=e.match_event_kind;
    const sub=collection==='substitution',red=name==='Straight Red'||name==='Second Yellow';
    const penalty=collection==='missedPenalty'||collection==='goal'&&name==='Penalty';
    if(!sub&&!red&&!penalty)continue;
    if(!e.lineup?.team?.id||sub&&e.lineup_off?.team?.id!==e.lineup.team.id)return null;
    if(e.lineup.team.id!==id)continue;
    const p=find(e.lineup),off=sub?find(e.lineup_off):p;
    if(penalty){if(p)p.pen=1;continue;}
    const end=e.period==='FirstHalf'?45:90;
    if(!p||!off||!Number.isInteger(e.time)||e.time<0||sub&&p.start!==null)return null;
    // A dismissal after the player had already left does not shorten the appearance.
    if(red&&off.out&&e.time>=off.end)continue;
    if(red&&p.role==='B'&&!data.events.some(ev=>ev.match_event_kind.collection==='substitution'&&
      ev.lineup?.person?.name===p.person.name&&ev.lineup?.team?.id===id))continue;
    if(off.out)return null;
    off.end=Math.min(end,e.time);off.out=true;
    off.exit=red?'red':name==='Injury'?'injury':'';
    if(sub){p.start=off.end;swaps.push([off,p]);}
  }
  const result={};
  for(const p of all){
    if(p.out&&(p.start===null||p.end<p.start))return null;
    if(p.start===null||!p.mid||all.filter(q=>q.mid===p.mid).length!==1)continue;
    result[p.mid]=[p.end-p.start,p.role,p.pen,p.exit];
  }
  const keys=['ontarget_scoring_att','total_cross','total_tackle','attempts_conceded_ibox'];
  // Keep the sport-only relationships. Never infer a change from equal minutes.
  const unique=p=>p.mid&&all.filter(q=>q.mid===p.mid).length===1;
  const boss=line.manager?.length===1?line.manager[0].person:null;
  const coach=norm(boss?.name||boss?.nickname);
  const tactics={shape:shape.join('-'),coach:coach&&coach.length<=80?coach:null,
    slots:Object.fromEntries(all.slice(0,11).flatMap((p,i)=>unique(p)?[[p.mid,line.starts[i].position]]:[])),
    bench:all.slice(11).filter(unique).map(p=>p.mid),
    swaps:swaps.filter(([a,b])=>unique(a)&&unique(b)).map(([a,b])=>[a.mid,b.mid])};
  return {players:result,stats:keys.map(k=>stats[k]??null),tactics};
}
function parse(data,game,now){
  const m=data?.match,{home,away,at,day}=game;
  if(!m||!Object.hasOwn(clubs,home)||!Object.hasOwn(clubs,away)||m.slug!==path(game)||
    m.home_team?.slug!==clubs[home]||m.away_team?.slug!==clubs[away]||m.season?.name!=='Temporada 2026/2027'||
    m.gameweek?.week!==day||m.status!=='FullTime'||Date.parse(m.date)!==at||!Array.isArray(data.events))return null;
  const g={day,at,home,away,sides:{[home]:side(data,'home',home),[away]:side(data,'away',away)}};
  return validGame(g,now)?g:null;
}
async function load(game){
  const url='https://www.laliga.com/partido/'+path(game);
  const res=await fetch(url,{signal:AbortSignal.timeout(14000),redirect:'error',credentials:'omit'});
  if(!res.ok)throw Error('match_unavailable');
  const html=await res.text();
  return JSON.parse(html.match(/<script [^>]*id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/)[1]).props.pageProps;
}
async function archive(config){
  const url=new URL(config.url+'/rest/v1/forecast_history_public');
  url.search=new URLSearchParams({select:'team,matchday,prediction,prediction_published_at,kickoff_at,home,away,official_starters,status',
    status:'eq.evaluated',season:'eq.2026-27',order:'kickoff_at.desc',limit:'160'});
  const res=await fetch(url,{headers:{apikey:config.publishableKey},credentials:'omit',signal:AbortSignal.timeout(25000)});
  if(!res.ok)throw Error('archive_unavailable');
  return res.json();
}
function recent(rows,now){
  return [...timeline(rows)].filter(([,g])=>g.home&&g.at+7200000<now)
    .map(([key,g])=>({home:key.split('/')[0],away:g.opponent,day:g.day,at:g.at}))
    .sort((a,b)=>b.at-a.at).slice(0,63);
}
async function collect(rows,previous,now,reader=load){
  const jobs=recent(rows,now),games=[];
  async function worker(){
    while(jobs.length){
      const g=jobs.shift();
      const existing=previous?.games.find(p=>p.day===g.day&&p.at===g.at&&p.home===g.home&&p.away===g.away);
      if(existing?.sides[g.home].tactics&&existing?.sides[g.away].tactics){games.push(existing);continue;}
      try{
        const record=parse(await reader(g),g,now);
        if(record){games.push(record);continue;}
      }catch{/* Never replace a good reading with a failed request. */}
      if(existing)games.push(existing);
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  return {season:'2026-27',at:now,groups:calibrate(rows,now),games:games.sort((a,b)=>a.at-b.at||a.home.localeCompare(b.home))};
}
async function duties(now){
  try{
    const core=require('../set-pieces-core.js');
    const res=await fetch('https://raw.githubusercontent.com/ernestoperezfraga911024/Cuban-league/set-pieces-feed/set-pieces.json',
      {credentials:'omit',signal:AbortSignal.timeout(9000)});
    if(!res.ok)return null;
    const data=core.validate(await res.json(),Object.keys(clubs).map(id=>({id})),now);
    const result={};
    for(const team of Object.keys(clubs)){
      for(const role of core.model(data,team,now)){
        if(role.stale)continue;
        for(const p of role.players){
          if(!p.player_id)continue;
          const key=team+'/'+p.player_id;
          (result[key]??=[]).push([role.id,p.preferred,role.conflict]);
        }
      }
    }
    return {at:Math.min(...data.sources.map(s=>Date.parse(s.fetched_at))),result};
  }catch{return null;}
}
async function refresh(config,now){
  const [feed,rows,pieces,live]=await Promise.all([readFeed(undefined,now),archive(config),duties(now),require('./mister-market/catalog-sync.cjs').liveCatalog()]);
  players=live.players;
  return {...await collect(rows,feed,now),pieces};
}
if(require.main===module){
  global.window={};require('../supabase-config.js');
  refresh(window.CUBAN_LEAGUE_SUPABASE,Date.now()).then(feed=>{
    console.log({games:feed.games.length,bands:Object.keys(feed.groups).length});
    if(feed.games.length<45||!Object.keys(feed.groups).length)throw Error('incomplete_evidence');
    fs.writeFileSync(process.argv[2],JSON.stringify(feed),{flag:'wx'});
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={parse,identify,collect,refresh,archive,duties};
