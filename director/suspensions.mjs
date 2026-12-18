import seed from './suspensions-seed.mjs?v=330';
export const suspensionURL='https://raw.githubusercontent.com/ernestoperezfraga911024/Cuban-league/director-bans-feed/suspensions.json';
const season='2026-27';
export function verified(data,now=Date.now()){
  const seen=new Set();
  return data?.season===season&&Number.isInteger(data.day)&&data.day>=17&&data.day<=38&&
    Date.parse(data.at)<=now+300000&&Array.isArray(data.rows)&&data.rows.length<=120&&Array.isArray(data.unmatched)&&
    (data.warnings===undefined||validWarnings(data,now))&&
    data.rows.every(p=>p?.season===season&&p.matchday===data.day&&p.status==='suspended'&&
      /^[a-z0-9-]+$/.test(p.team||'')&&/^[a-z0-9-]+$/.test(p.player_id||'')&&
      typeof p.reason==='string'&&p.reason.length<=80&&!seen.has(p.player_id)&&seen.add(p.player_id));
}
let last=seed;
export async function readBans(signal){
  try{
    const response=await fetch(suspensionURL,{credentials:'omit',cache:'no-store',
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(4500)]):AbortSignal.timeout(10000)});
    if(response.ok){
      const next=await response.json();
      if(verified(next)&&(!verified(last)||Date.parse(next.at)>=Date.parse(last.at))){
        last=next.day===seed.day&&next.warnings===undefined&&verified(seed)
          ?{...next,warnings:seed.warnings,warningsAt:seed.warningsAt,next:seed.next}:next;
      }
    }
  }catch{/* Keep the last verified list for its own matchday only. */}
  return last;
}
export function activeBans(data,day,now=Date.now()){
  return [data,last,seed].find(b=>verified(b,now)&&b.day===day)??null;
}

function validWarnings(data,now){
  const seen=new Set();
  return Array.isArray(data.warnings)&&data.warnings.length<=250&&Date.parse(data.warningsAt)<=now+300000&&
    data.warnings.every(p=>p?.season===season&&p.matchday===data.day&&p.status==='one_away'&&
      /^[a-z0-9-]+$/.test(p.team||'')&&/^[a-z0-9-]+$/.test(p.player_id||'')&&
      !seen.has(p.player_id)&&seen.add(p.player_id)&&Number.isInteger(p.cycle)&&p.cycle>0&&p.cycle<=8&&
      Array.isArray(p.days)&&p.days.length===4&&new Set(p.days).size===4&&p.days.every(j=>Number.isInteger(j)&&j>=1&&j<=38));
}
export async function forMatchday(day,signal){
  const feed=await readBans(signal);
  if(verified(feed)&&feed.day===day)return feed;
  const raw=feed?.history?.[day];
  if(typeof raw==='string'&&raw.length<40000&&typeof DecompressionStream==='function'){
    try{
      const bytes=Uint8Array.from(atob(raw),s=>s.charCodeAt(0));
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const previous=await new Response(stream).json();
      if(verified(previous)&&previous.day===day)return previous;
    }catch{/* No substitution from another matchday. */}
  }
  return activeBans(feed,day);
}
