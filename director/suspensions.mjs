import seed from './suspensions-seed.mjs?v=293';
export const suspensionURL='https://raw.githubusercontent.com/ernestoperezfraga911024/Cuban-league/director-bans-feed/suspensions.json';
const season='2026-27';
export function verified(data,now=Date.now()){
  const seen=new Set();
  return data?.season===season&&Number.isInteger(data.day)&&data.day>=17&&data.day<=38&&
    Date.parse(data.at)<=now+300000&&Array.isArray(data.rows)&&data.rows.length<=120&&Array.isArray(data.unmatched)&&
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
      if(verified(next)&&Date.parse(next.at)>=Date.parse(last.at))last=next;
    }
  }catch{/* Keep the last verified list for its own matchday only. */}
  return last;
}
export function activeBans(data,day,now=Date.now()){
  return [data,last,seed].find(b=>verified(b,now)&&b.day===day)??null;
}
