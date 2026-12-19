'use strict';
const {gzipSync,inflateSync}=require('node:zlib');
const {JSDOM,VirtualConsole}=require('jsdom');
const season='2026-27';
const warningsURL='https://www.futbolfantasy.com/laliga/apercibidos';
const feedURL='https://raw.githubusercontent.com/ernestoperezfraga911024/Cuban-league/director-bans-feed/suspensions.json';
function cycle(el,count){
  const raw=el.querySelector('.cicloA')?.textContent.trim();
  const index=Number(raw?.match(/^(\d+)(?:r|er|o|º|n|do|t|to|a)?\s+ciclo$/i)?.[1]);
  const days=[...el.querySelectorAll('.jornadaT')].map(s=>Number(s.textContent.trim().match(/^J(\d+)$/)?.[1]));
  // J23 can already have been played before J17. Validate fixtures, not their ordering.
  if(!index||index>8||days.length!==count||new Set(days).size!==count||days.some(j=>!(j>=1&&j<=38)))throw Error('invalid_cycle');
  return {cycle:index,days:days.reverse()};
}
function banDetail(el,reason){
  const sequence=el.querySelector('.sancion')?.textContent.match(/\((\d+)\/(\d+)\)/);
  if(sequence&&+sequence[1]>0&&+sequence[1]<=+sequence[2])return {servedIncludingThis:+sequence[1],total:+sequence[2]};
  if(reason==='Acumulación de tarjetas'&&el.querySelector('.cicloA'))return cycle(el,5);
  return {};
}
function readWarnings(html,day,{clubs,players,identify},pendingNames){
  const dom=new JSDOM(html,{url:warningsURL,virtualConsole:new VirtualConsole()});
  try{
    const d=dom.window.document;
    const header=d.querySelector('h1');
    if(!Number.isInteger(day)||day<1||day>38||!d.title.includes('LaLiga 2026/27')||
        header?.textContent.trim()!=='Apercibidos - Jornada '+day||
        d.querySelector('link[rel=canonical]')?.href!==warningsURL)throw Error('wrong_warning_round');
    const list=d.querySelector('.lesionados_subwrapper');
    const items=[...d.querySelectorAll('section.apercibidos .elemento.sancionado')];
    if(!list||items.length!==list.querySelectorAll('a.jugador').length||items.length>250||
       (!items.length&&!/no hay (?:jugadores )?apercibidos/i.test(list.textContent)))throw Error('incomplete_warnings');
    const seen=new Set(),sources=new Set(),rows=[];
    for(const el of items){
      const club=el.closest('section').querySelector('header a')?.href.match(/^https:\/\/www\.futbolfantasy\.com\/laliga\/equipos\/([\w-]+)$/)?.[1];
      const team=clubs[club]||club;
      const a=el.querySelector('a.jugador');
      const slug=a?.href.match(/^https:\/\/www\.futbolfantasy\.com\/jugadores\/([\w-]+)$/)?.[1];
      if(!slug||!team||!a.textContent.trim()||!players.some(p=>p.club_id===team))throw Error('invalid_warning');
      const ref=team+'/'+slug;
      if(sources.has(ref))throw Error('duplicate_warning');
      sources.add(ref);
      const detail=cycle(el,4);
      const p=identify(players.filter(x=>x.club_id===team),a.textContent,slug);
      if(!p&&pendingNames){pendingNames[ref]=a.textContent.trim().slice(0,80);continue;}
      if(!p||seen.has(p.id))throw Error('warning_identity_'+slug);
      seen.add(p.id);
      rows.push({season,matchday:day,team,player_id:p.id,status:'one_away',...detail});
    }
    return rows;
  }finally{dom.window.close();}
}
function successors(calendar,day){
  const next={};
  for(const [home,away,date] of calendar.find(g=>g.day===day)?.games||[]){
    for(const team of [home,away]){
      const games=calendar.flatMap(r=>(r.games||[]).filter(([h,a,k])=>(h===team||a===team)&&Date.parse(k)>Date.parse(date))
        .map(([h,a,k])=>({day:r.day,opponent:team===h?a:h,time:Date.parse(k)}))).sort((a,b)=>a.time-b.time);
      if(games.length)next[team]=games.map(({day,opponent})=>({day,opponent}));
    }
  }
  return next;
}
// Read only the literal text of the RFEF Primera PDF. Unrecognised PDF versions
// never confer official confirmation. No script, attachment or link is executed.
function suspensionText(pdf,day){
  if(pdf.length>4e6||!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))return '';
  const parts=[];
  for(const m of pdf.toString('latin1').matchAll(/\bstream\r?\n/g)){
    if(parts.length>=35)return '';
    let page;
    try{page=inflateSync(pdf.subarray(m.index+m[0].length),{maxOutputLength:600000}).toString('latin1');}catch{continue;}
    const lines=[...page.matchAll(/^\s*\((.*)\) Tj\s*$/gm)].map(x=>x[1].replace(/\\([0-7]{3})/g,(_,oct)=>String.fromCharCode(parseInt(oct,8))).replace(/\\([()\\])/g,'$1'));
    parts.push(lines.join(' '));
  }
  const s=parts.join(' ').replace(/\s+/g,' ');
  if(!s.includes('Campeonato Nacional de Liga de Primera División -')||!s.includes('Temporada: 2026-2027')||
     !new RegExp('JORNADA: *'+day+' +\\(').test(s))return '';
  return s;
}
const fold=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
function checkOfficial(text,data,players,from){
  if(!text)return;
  const records=[...text.matchAll(/"([^"]{1,55})"\s*\(([^()]{1,65})\)\s*(\d+) partidos? de suspensión por ([^()]{1,350})/gi)];
  for(const b of data.rows){
    if(b.total||b.servedIncludingThis)continue;
    const p=players.find(p=>p.club_id===b.team&&p.id===b.player_id);
    if(!p||b.days?.length&&b.days.at(-1)!==from)continue;
    const club=({'deportivo-la-coruna':'RC DEPORTIVO','celta-vigo':'RC CELTA DE VIGO','rayo-vallecano':'RAYO VALLECANO'})[b.team]||fold(p.club_name);
    const name=p.id==='davinchi'&&b.team==='getafe'?'CORDON':fold(p.display_name).replace(/^[A-Z] /,'');
    if(name.length<3||players.filter(q=>q.club_id===b.team&&(' '+fold(q.display_name)).endsWith(' '+name)).length>1)continue;
    const candidates=records.filter(([,n,c])=>(' '+fold(n)).endsWith(' '+name)&&(' '+fold(c)+' ').includes(' '+club+' '));
    if(candidates.length!==1)continue;
    const rec=candidates[0],reason=fold(rec[4]);
    if(b.reason==='Acumulación de tarjetas'&&!reason.includes('ACUMULACION')||
       b.reason==='Doble amarilla'&&!reason.includes('DOBLE AMONESTACION'))continue;
    b.officialDay=from;
    b.total=+rec[3];
    b.servedIncludingThis=1;
  }
}
// LaLiga's visible leaderboard covers only the leaders and counts season totals.
// Never infer an absence, a cycle or a new suspension from that table.
const leagueURL='https://www.laliga.com/leaderboard/todos-los-lideres?stat=total_yellow_card_ranking&stat_competition=laliga-easports';
const appealURL='https://rfef.es/es/federacion/normativas-y-circulares/sanciones';
function leagueCheck(html,data,identity){
  const dom=new JSDOM(html,{virtualConsole:new VirtualConsole()});
  try{
    const doc=dom.window.document;
    if(!/Tarjetas amarillas/i.test(doc.title))return;
    const teams={'real-madrid':'RMA','fc-barcelona':'BAR','real-sociedad':'RSO','real-betis':'BET',
      osasuna:'OSA',villarreal:'VIL','celta-vigo':'CEL','atletico-madrid':'ATM','rayo-vallecano':'RAY',
      elche:'ELC',alaves:'ALA','athletic-club':'ATH',getafe:'GET',espanyol:'ESP',valencia:'VAL',
      'deportivo-la-coruna':'DEP',levante:'LEV',sevilla:'SEV','racing-santander':'RAC',malaga:'MGA'};
    for(const tr of doc.querySelectorAll('tbody tr')){
      const [,_,name,club,,count]=[...tr.cells].map(c=>c.textContent.trim());
      const slug=tr.querySelector('a')?.getAttribute('href')?.match(/^\/jugador\/([\w-]+)$/)?.[1];
      if(!slug||!name||!/^\d{1,2}$/.test(count))continue;
      const team=Object.keys(teams).find(team=>teams[team]===club);
      const p=team&&identity.identify(identity.players.filter(p=>p.club_id===team),name,slug);
      const item=p&&[...data.rows,...(data.warnings||[])].find(r=>r.player_id===p.id&&r.team===team&&r.cycle);
      if(item)item.leagueTotal=Number(count);
    }
  }finally{dom.window.close();}
}
function appealLink(html,from){
  const dom=new JSDOM(html,{url:appealURL,virtualConsole:new VirtualConsole()});
  try{
    for(const a of dom.window.document.querySelectorAll('.views-row a[type="application/pdf"]')){
      const label=a.closest('.views-row').textContent.replace(/\s+/g,' ');
      if(!label.includes('Comité de Apelación | Primera División | Jornada '+from+' | Temporada 26/27'))continue;
      const file=a.href.match(/^https:\/\/rfef\.es\/sites\/default\/files\/sanciones\/(Comite_de_Apelacion_\d{8}\.pdf)(?:\?cb=\w+)?$/)?.[1];
      if(file)return file;
    }
  }finally{dom.window.close();}
}
async function get(url,as='text'){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(18000),cache:'no-store'});
  if(!res.ok)throw Error('read_'+res.status);
  return as==='pdf'?Buffer.from(await res.arrayBuffer()):as==='json'?res.json():res.text();
}
function archive(previous,data){
  if(previous.season!==season||!Array.isArray(previous.rows)||!Number.isInteger(previous.day)||previous.day>38||previous.day<17)throw Error('invalid_previous');
  data.history={...previous.history};
  if(previous.day!==data.day){
    const {history,partialRuns,...snapshot}=previous;
    if(Array.isArray(snapshot.warnings))data.history[previous.day]=gzipSync(JSON.stringify(snapshot)).toString('base64');
  }
  delete data.history[data.day];
  // Keep run outcomes separate from matchday snapshots. Never displace a snapshot.
  if(data.partialRuns){
    while(data.partialRuns.length&&Buffer.byteLength(JSON.stringify(data))>95000)data.partialRuns.pop();
  }
  if(Buffer.byteLength(JSON.stringify(data))>95000)throw Error('archive_size');
  return data;
}
async function enrich(data,calendar,identity){
  const {day}=data;
  const previous=await get(feedURL,'json');
  const same=previous.day===day&&previous.season===season;
  data.next=successors(calendar,day);
  data.warningsUnmatched=[];
  data.pendingNames??={};
  try{
    const names={};
    data.warnings=readWarnings(await get(warningsURL),day,identity,names);
    data.warningsUnmatched=Object.keys(names);
    Object.assign(data.pendingNames,names);
    data.warningsAt=data.at;
  }catch(error){
    // A change of matchday on one page must not take down the other feed.
    console.warn('Apercibidos pendientes:',error.message);
    if(same&&previous.warnings){
      data.warnings=previous.warnings;
      data.warningsAt=previous.warningsAt;
      data.warningsUnmatched=previous.warningsUnmatched||[];
      for(const ref of data.warningsUnmatched)data.pendingNames[ref]=previous.pendingNames?.[ref];
    }
    data.warningsPending=true;
  }
  const from=day-1;
  try{
    const pdf=await get('https://rfef.es/sites/default/files/sanciones/Primera_Division_J'+from+'.pdf','pdf');
    checkOfficial(suspensionText(pdf,from),data,identity.players,from);
  }catch{console.warn('Sin contraste RFEF disponible');}
  const [liga,appeals]=await Promise.allSettled([get(leagueURL),get(appealURL)]);
  if(liga.status==='fulfilled')leagueCheck(liga.value,data,identity);
  const appeal=appeals.status==='fulfilled'&&appealLink(appeals.value,from);
  if(appeal||same&&previous.appeal)data.appeal=appeal||previous.appeal;
  // Never replace a feed with a wholly unverified reading.
  if(data.unmatched.length&&!data.rows.length&&(data.warningsPending||!data.warnings?.length)){
    throw Error('no_matching_ids_'+data.unmatched.join(','));
  }
  const partial=!!(data.unmatched.length||data.warningsUnmatched.length||data.warningsPending);
  data.status=partial?'partial':'complete';
  const run=process.env.GITHUB_RUN_ID;
  if(/^\d+$/.test(run||'')){
    data.runId=run;
    const past=(previous.partialRuns||[]).filter(x=>x.id!==run);
    if(partial)past.unshift({id:run,day,unmatched:data.unmatched,warningsUnmatched:data.warningsUnmatched,
      pendingNames:data.pendingNames,warningsPending:!!data.warningsPending});
    data.partialRuns=past.slice(0,90);
  }
  return archive(previous,data);
}
module.exports={leagueCheck,appealLink,enrich,readWarnings,banDetail,successors,archive,suspensionText,checkOfficial};
