// A second pass over the already verified match. Accept the coordinate attributes
// only when the source, kickoff, teams, season and set of eleven starters agree.
import {pitchField,validField} from './regular-positions.mjs';
const slug=t=>({'athletic-club':'athletic','fc-barcelona':'barcelona','rayo-vallecano':'rayo',
  'atletico-madrid':'atletico','real-betis':'betis','deportivo-la-coruna':'deportivo',
  'racing-santander':'racing','celta-vigo':'celta'})[t]||t;
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const cls=tag=>new Set((/\sclass="([^"]*)"/i.exec(tag)?.[1]||'').split(/\s+/));
export function confirmedFields(html,fixture,catalog,official,profiles){
  if(fixture.season!=='2026-27'||typeof html!=='string'||html.length>7000000)return;
  const start=html.indexOf('encabezado-partido'),end=html.indexOf('</header>',start);
  if(start<0||end<0)return;
  const header=html.slice(start,end),text=header.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  const date=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',day:'2-digit',month:'long',
    year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(fixture.kickoff_at));
  const p=Object.fromEntries(date.map(x=>[x.type,x.value]));
  if(!text.includes('LaLiga 2026/27')||Number(/Jornada (\d+)\b/.exec(text)?.[1])!==fixture.matchday||
    !text.includes(p.day+' de '+p.month+' del '+p.year+' a las '+p.hour+':'+p.minute+'h')||
    !/\bvar parte\s*=\s*(4|10)\s*;/.test(header))return;
  const teams=[fixture.home,fixture.away];
  const links=[...header.matchAll(/href="https:\/\/www\.futbolfantasy\.com\/laliga\/equipos\/([a-z0-9-]+)"/g)];
  if(links.length!==2||teams.some((t,i)=>![slug(t),t].includes(links[i][1])))return;
  const title=html.indexOf('Alineaciones confirmadas',end),close=html.indexOf('</section>',title);
  if(title<0||close<0||html.indexOf('Alineaciones confirmadas',title+1)>=0)return;
  const section=html.slice(title,close).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  const blocks=[...section.matchAll(/<div\s[^>]*\bcampo-wrapper\b[^>]*>/gi)];
  const sides={};
  for(const [i,team] of teams.entries()){
    sides[team]={};
    const ids=official.get(team),roster=catalog.players.filter(p=>p.club_id===team);
    if(ids?.size!==11)continue;
    const pitches=blocks.filter(([tag])=>{
      const c=cls(tag);return c.has('confirmed')&&c.has('definitive')&&c.has(i?'visitante':'local');
    });
    if(pitches.length!==1)continue;
    const block=pitches[0],next=blocks[blocks.indexOf(block)+1];
    const body=section.slice(block.index,next?.index);
    const shirts=[...body.matchAll(/(<div\s[^>]*\bcamiseta-wrapper\b[^>]*>)\s*(<a\s[^>]*>)/gi)]
      .filter(([,tag,link])=>/\sdata-onceff="titular"/i.test(tag)&&cls(link).has('camiseta'));
    if(shirts.length!==11)continue;
    const points=shirts.map(([,tag,link])=>{
      const key=/\shref="https:\/\/www\.futbolfantasy\.com\/jugadores\/([a-z0-9-]+)\/laliga-26-27\/?"/.exec(link)?.[1];
      if(!key)return null;
      const found=roster.filter(p=>profiles[p.id]?.includes(key)||norm(p.display_name)===key);
      if(found.length!==1)return null;
      const x=Number(/\sdata-onceff-x="(\d+(?:\.\d+)?)%"/i.exec(tag)?.[1]);
      const y=Number(/\sdata-onceff-y="(\d+(?:\.\d+)?)%"/i.exec(tag)?.[1]);
      return [found[0].id,x,y];
    });
    const field=pitchField(points);
    if(validField(field,roster,ids))sides[team].field=field;
  }
  if(Object.values(sides).some(s=>s.field))return {fieldsOnly:true,home:fixture.home,away:fixture.away,
    day:fixture.matchday,at:Date.parse(fixture.kickoff_at),sides};
}
export function pendingFields(input,now){
  const existing=new Map((input.archive||[]).map(g=>[g.home+'/'+g.day,g]));
  const jobs=new Map();
  for(const f of input.official||[]){
    const at=Date.parse(f.kickoff_at),key=f.home+'/'+f.matchday;
    if(f.status!=='evaluated'||!(at+7200000<now)||now-at>21*86400000||f.ids?.length!==11||
      ![f.home,f.away].includes(f.team)||new Set(f.ids).size!==11)continue;
    const old=existing.get(key);
    if(old?.at===at&&old.away===f.away&&old.sides[f.team]?.field?.ids?.length===11&&
      old.sides[f.team].field.ids.every(id=>f.ids.includes(id)))continue;
    if(!jobs.has(key))jobs.set(key,{fixture:{home:f.home,away:f.away,season:input.season,
      matchday:f.matchday,kickoff_at:f.kickoff_at},official:new Map(),at});
    jobs.get(key).official.set(f.team,new Set(f.ids));
  }
  return [...jobs.values()].sort((a,b)=>b.at-a.at);
}
