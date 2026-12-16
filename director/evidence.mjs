// Public sports facts only. No private readings, lineups or user identifiers.
export const feedURL='https://raw.githubusercontent.com/ernestoperezfraga911024/Cuban-league/director-match-feed/games.json';
export const band=p=>p<40?'0-39':p<60?'40-59':p<70?'60-69':p<80?'70-79':p<90?'80-89':'90-100';
const odds=p=>Number.isInteger(p)&&p>=0&&p<=100;
export function calibrate(archive,now){
  const groups={},counts=new Map();
  for(const r of archive){
    const key=r.team+'/'+r.matchday;
    counts.set(key,(counts.get(key)||0)+1);
  }
  for(const r of archive){
    const f=r.prediction,at=Date.parse(r.kickoff_at);
    const ids=new Set((r.official_starters||[]).map(p=>p.id));
    if(counts.get(r.team+'/'+r.matchday)!==1||r.status!=='evaluated'||f?.season!=='2026-27'||
       f.team!==r.team||f.matchday!==r.matchday||f.home!==r.home||f.away!==r.away||
       ![r.home,r.away].includes(r.team)||Date.parse(f.kickoff_at)!==at||
       !(Date.parse(r.prediction_published_at)<at&&at+7200000<now)||
       ids.size!==11||r.official_starters.length!==11||[...ids].some(id=>!id)||f.players?.length!==11)continue;
    const players=[...f.players,...(f.candidates||[])];
    if(new Set(players.map(p=>p.id)).size!==players.length)continue;
    for(const p of players){
      if(!odds(p.probability)||!p.id)continue;
      for(const team of ['all',r.team]){
        const row=groups[team+'/'+band(p.probability)]??={n:0,hits:0,sum:0};
        row.n++;row.hits+=Number(ids.has(p.id));row.sum+=p.probability;
      }
    }
  }
  return groups;
}
export function reliability(p,groups={}){
  if(!odds(p.probability))return null;
  const range=band(p.probability),global=groups['all/'+range],club=groups[p.team+'/'+range];
  const valid=r=>r&&Number.isInteger(r.n)&&r.hits>=0&&r.hits<=r.n&&Number.isFinite(r.sum)&&r.sum>=0&&r.sum<=100*r.n;
  if(!valid(global)||global.n<30)return null;
  const local=valid(club)&&club.n>=10;
  const sample=local?club:global;
  const error=r=>(100*r.hits-r.sum)/r.n;
  // Shrink a club's residual towards the other clubs in this band. A diagnostic, never a new public probability.
  const other=local&&global.n>club.n?(error(global)*global.n-error(club)*club.n)/(global.n-club.n):error(global);
  const gap=Math.round(local?(error(club)*club.n+other*20)/(club.n+20):other);
  return {range,local,n:sample.n,hits:sample.hits,expected:Math.round(sample.sum/sample.n),gap};
}
export function validGame(g,now){
  return Number.isInteger(g?.day)&&g.day>=1&&g.day<=38&&Number.isSafeInteger(g.at)&&
    g.at+7200000<now&&g.at>=Date.UTC(2026,7)&&g.home!==g.away&&
    [g.home,g.away].every(team=>{
      const v=g.sides?.[team];
      return /^[a-z0-9-]+$/.test(team)&&v?.stats?.length===4&&Array.isArray(v.stats)&&
        v.stats.every(x=>x===null||Number.isInteger(x)&&x>=0&&x<200)&&
        v.players&&Object.keys(v.players).length<=24&&Object.entries(v.players).every(([id,row])=>
          /^\d+$/.test(id)&&Array.isArray(row)&&row.length===4&&Number.isInteger(row[0])&&row[0]>=0&&row[0]<=90&&
          ['PT','DF','MC','MP','DL','B'].includes(row[1])&&[0,1].includes(row[2])&&['','red','injury'].includes(row[3]));
    });
}
let latest;
export async function readFeed(signal,now=Date.now()){
  try{
    const timeout=AbortSignal.timeout(8000);
    const res=await fetch(feedURL,{cache:'no-store',credentials:'omit',signal:signal?AbortSignal.any([signal,timeout]):timeout});
    if(!res.ok)return null;
    const feed=await res.json();
    if(feed?.season!=='2026-27'||!(feed.at<=now+300000&&feed.at>now-8*86400000)||!Array.isArray(feed.games)||
       feed.games.length>70||!feed.games.every(g=>validGame(g,now)&&g.at<feed.at)||
       new Set(feed.games.flatMap(g=>[g.home+'/'+g.day,g.away+'/'+g.day])).size!==2*feed.games.length)return null;
    return feed;
  }catch{return null;}
}
export function sharedFeed(){
  if(!latest||Date.now()-latest.at>600000)latest={at:Date.now(),request:readFeed()};
  return latest.request;
}
