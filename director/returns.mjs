// A return window is an assumption for later fixtures, never clearance to play.
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const dayMs=86400000;
const madrid=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
export const dateOf=ms=>madrid.format(ms);
export function windowEnd(detail,published){
  if(!Number.isFinite(published)||typeof detail!=='string')return null;
  const m=detail.toLowerCase().match(/\bplazo estimado hasta (?:(principios|mediados|finales) de )?([a-z]+)(?: (?:de )?(\d{4}))?\.?\s*$/);
  if(!m)return null;
  const month=months.indexOf(m[2]);
  const [y,mo]=dateOf(published).split('-').map(Number);
  const year=m[3]?Number(m[3]):y+Number(month<mo-1);
  if(month<0||year<y||year>y+1)return null;
  // Use the end of the stated window. A month without a qualifier is wide.
  const end=m[1]==='principios'?10:m[1]==='mediados'?20:0;
  return new Date(Date.UTC(year,month+Number(!end),end)).toISOString().slice(0,10);
}
function events(p,now){
  return (p.history||[]).filter(g=>g.at<=now&&['s','b','x'].includes(g.role));
}
function prior(h){
  let n=h.length;
  while(n&&h[n-1].role==='x')n--;
  const available=h.slice(0,n).filter(g=>!g.forced);
  return {n:available.length,starts:available.filter(g=>g.role==='s').length};
}
// First observed appearance of a regular starter after >=2 absences.
// This measures the starting role *conditional* on a return, not medical odds.
export function comebackSample(players,now){
  let starts=0,n=0;
  for(const p of players){
    const h=events(p,now);
    for(let i=6;i<h.length;i++){
      if(h[i].role==='x'||h[i-1].role!=='x'||h[i-2].role!=='x')continue;
      const pre=prior(h.slice(0,i-2));
      if(pre.n<4||pre.starts/pre.n<.6)continue;
      n++;
      if(h[i].role==='s')starts++;
    }
  }
  return {starts,n};
}
export function returnsFor(r,{health=[],calendar=[],returns=new Map(),now=Date.now(),season='2026-27'}){
  const sample=comebackSample(r.players,now);
  const reports=new Map(),round=r.round.day;
  for(const row of health){
    const at=Date.parse(row.published_at);
    if(row.season!==season||row.matchday!==round||!(at<=now&&now-at<7*dayMs))continue;
    const key=row.team+'/'+row.player_id;
    if(!reports.has(key)||at>reports.get(key).at)reports.set(key,{...row,at});
  }
  const paths=new Map();
  for(const p of r.players){
    if(!['injured','doubt'].includes(p.status))continue;
    const manual=returns.has(p.id);
    let day=returns.get(p.id),detail='';
    if(!manual){
      const report=reports.get(p.team+'/'+p.person?.id);
      if(report?.status!==p.status)continue;
      const end=windowEnd(report.detail,report.at);
      if(!end)continue;
      const possible=[];
      for(const item of calendar||[]){
        if(!(item.day>round&&item.day<=38&&item.day<=round+9))continue;
        for(const [home,away,date] of item.games||[]){
          if(home!==p.team&&away!==p.team)continue;
          const at=Date.parse(date);
          if(at>now&&dateOf(at)>end)possible.push({at,day:item.day});
        }
      }
      day=possible.sort((a,b)=>a.at-b.at)[0]?.day;
      detail=report.detail;
    }
    if(!Number.isInteger(day)||day<=round||day>39)continue;
    const h=events(p,now),{starts,n}=prior(h);
    if(n<5||h.filter(g=>g.role!=='x'&&Number.isFinite(g.base)).length<2)continue;
    const rate=(starts+1)/(n+2);
    const opening=Math.min(rate,sample.n>=20?sample.starts/sample.n:.5);
    paths.set(p.id,{day,opening,rate,manual,detail,sample});
  }
  return paths;
}
