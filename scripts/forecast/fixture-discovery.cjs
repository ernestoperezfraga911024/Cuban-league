'use strict';
const {JSDOM, VirtualConsole} = require('jsdom');
const {publicUrl} = require('./read-session.cjs');

// Verified LaLiga club pages. Only these slugs differ from the roster IDs.
const ffSlugs = {
  'athletic-club':'athletic', 'atletico-madrid':'atletico', 'celta-vigo':'celta',
  'deportivo-la-coruna':'deportivo', 'fc-barcelona':'barcelona', 'racing-santander':'racing', 'real-betis':'betis'
};
const clubs = ['alaves','elche','espanyol','getafe','levante','malaga','osasuna','rayo-vallecano',
  'real-madrid','real-sociedad','sevilla','valencia','villarreal', ...Object.keys(ffSlugs)];
const names = new Map();
for (const club of clubs) {
  names.set(club,club);
  if (ffSlugs[club]) names.set(ffSlugs[club],club);
}
function clubId(label) {
  const name = label?.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,'-');
  return names.get(name);
}
function parse(page, inspect) {
  const dom = new JSDOM(page.body,{url:page.url,virtualConsole:new VirtualConsole()});
  try { return inspect(dom.window.document); } finally { dom.window.close(); }
}
const miami = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',
  day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function miamiTime(instant) {
  const fields = Object.fromEntries(miami.formatToParts(new Date(instant)).map(p=>[p.type,p.value]));
  return {date:[fields.year,fields.month,fields.day].join('-'),weekday:fields.weekday,time:fields.hour+':'+fields.minute};
}
function openSlot(slotAt) {
  if (!slotAt || !Number.isFinite(Date.parse(slotAt))) throw Error('Calendario: falta el turno de origen');
  const slot = miamiTime(slotAt);
  if (!(['Tue','Wed','Thu','Fri','Sat'].includes(slot.weekday) && slot.time==='06:00' ||
        ['Tue','Wed','Thu','Fri'].includes(slot.weekday) && slot.time==='14:00'))
    throw Error('Calendario: turno fuera de actualización de partidos abiertos');
  return slot;
}
function matchUrl(anchor,source) {
  const url = new URL(publicUrl(anchor.href));
  const kind = source==='futbolfantasy' ? '/partidos/' : '/partido/';
  if (url.origin!=='https://www.'+source+'.com' || !url.pathname.startsWith(kind) || url.search || url.hash)
    throw Error(source+': enlace de partido no válido');
  return url.href;
}
function nextMatch(page,team) {
  return parse(page,d=>{
    const matches = [...d.querySelectorAll('.cm-match--upcoming a.cm-match__link')]
      .filter(a=>a.querySelector('.cm-match__competition-icon')?.alt==='LaLiga');
    // The first league match is the next one displayed; never skip an incomplete or stale card.
    const next = matches[0];
    const [home,away] = (next?.getAttribute('aria-label')?.split(',')[0]||'').split(/\s+-\s+/).map(clubId);
    const day = next?.querySelector('.cm-match__round')?.textContent.trim().match(/^J(\d+)$/);
    const kickoff = next?.querySelector('time')?.getAttribute('datetime');
    if (!home || !away || home===away || ![home,away].includes(team) || !day || +day[1]<13 || +day[1]>38 ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00(?:Z|[+-]\d\d:\d\d)$/.test(kickoff) || !Number.isFinite(Date.parse(kickoff)))
      throw Error('comuniate: próximo partido de LaLiga incompleto o ajeno');
    const matchday = Number(day[1]), url = matchUrl(next,'comuniate');
    if (!new RegExp('^/partido/26/[0-9]+/'+matchday+'/[a-z0-9-]+$').test(new URL(url).pathname))
      throw Error('comuniate: enlace de otra temporada o jornada');
    return {home,away,matchday,kickoff_at:new Date(kickoff).toISOString().replace('.000Z','Z'),url};
  });
}
function linkedMatch(page,source,match) {
  return parse(page,d=>{
    let links;
    if (source==='futbolfantasy') links = [...d.querySelectorAll('a.team-match-preview[href]')];
    else links = [...d.querySelectorAll('a.jp-ui-match__link[href]')].filter(a=>{
      const sides = [...a.querySelectorAll('.jp-ui-match__team img')].map(n=>clubId(n.alt));
      return sides.length===2 && sides[0]===match.home && sides[1]===match.away &&
        a.querySelector('.jp-ui-match__round-label')?.textContent.trim() === 'J '+match.matchday;
    });
    const urls = [...new Set(links.map(a=>matchUrl(a,source)))];
    if (urls.length!==1) throw Error(source+': sin enlace único al próximo partido');
    return urls[0];
  });
}
// Returns locators, never SQL evidence. The normal collector and editorial review must
// independently verify the three match bodies before validate() registers a fixture.
async function discoverFixture(item,{slotAt,observedAt,reader,capture,denied=new Map()}) {
  const slot = openSlot(slotAt);
  const team = item.team;
  if (!clubs.includes(team) || !item.comuniate_team_url || item.paused || item.needs_fixture!==true)
    throw Error('Calendario: club no habilitado para descubrir partido');
  reader.traceTeam=team;
  async function index(source,url) {
    try {
      if (new URL(publicUrl(url)).origin!=='https://www.'+source+'.com') throw Error('Origen no autorizado');
      if (denied.has(url)) throw Error(denied.get(url));
      const page = await reader.read(url);
      await capture(page);
      return page;
    } catch (error) {
      if (/HTTP (401|403)\b/.test(error.message)) denied.set(url,error.message);
      throw Error(source+' (calendario): '+error.message);
    }
  }
  const co = nextMatch(await index('comuniate',item.comuniate_team_url),team);
  const date = miamiTime(co.kickoff_at).date;
  if (!Number.isFinite(Date.parse(observedAt)) || Date.parse(co.kickoff_at)<=Date.parse(observedAt) ||
      date<slot.date || date===slot.date && slot.time!=='06:00') throw Error('Calendario: partido cerrado para el turno');
  const ff = await index('futbolfantasy','https://www.futbolfantasy.com/laliga/equipos/'+(ffSlugs[team]||team));
  const jp = await index('jornadaperfecta','https://www.jornadaperfecta.com/onces-posibles/');
  const {home,away,matchday,kickoff_at}=co;
  return {key:'laliga-2026-27-j'+matchday+'-'+home+'-'+away,season:'2026-27',home,away,matchday,kickoff_at,
    source_urls:{futbolfantasy:linkedMatch(ff,'futbolfantasy',co),jornadaperfecta:linkedMatch(jp,'jornadaperfecta',co),comuniate:co.url}};
}
module.exports={discoverFixture};
