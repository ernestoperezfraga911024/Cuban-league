import {selectXI} from './core.mjs?v=293';
import {readBans} from './suspensions.mjs?v=293';

export async function readReviews(config,signal){
  // Both requests run in parallel within the panel's 15-second deadline.
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
  async function first(table,select,order){
    const url=new URL(config.url+'/rest/v1/'+table);
    url.search=new URLSearchParams({select,season:'eq.2026-27',...(order?{order}:{}),limit:'1'});
    const r=await fetch(url,{headers:{apikey:config.publishableKey},credentials:'omit',cache:'no-store',
      signal:deadline});
    if(!r.ok)throw Error('review_read_failed');
    const rows=await r.json();
    if(!Array.isArray(rows))throw Error('invalid_review_response');
    return rows[0]??null;
  }
  const [report,receipt]=await Promise.allSettled([
    first('director_daily','day,kickoff,market_at,created_at,reports','kickoff.asc'),
    first('director_review_status','state,checked_at,saved_at,day,kickoff,changes')
  ]);
  return {daily:report.value??null,receipt:receipt.value??null,
    dailyError:report.status==='rejected',receiptError:receipt.status==='rejected'};
}

export async function readUpdates(config,signal){
  const [bans,reviews]=await Promise.all([readBans(signal),readReviews(config,signal)]);
  return {bans,...reviews};
}

// Invalidate a tactical decision if the squad, availability, multiplier or baseline changes.
// No price amounts, balances, private reports or user identifiers in the signature.
export function signature(r){
  const line=r.xi||r.draft;
  const keys=r.own.map(p=>[p.id,p.team,p.position,p.mult,p.status,p.probability,p.chance,p.base.toFixed(2)].join(':')).sort();
  const values=[...keys,line?.captain?.id,line?.lineup.map(p=>p.id).sort().join(',')].join('|');
  let hash=2166136261;
  for(const c of values)hash=Math.imul(hash^c.charCodeAt(0),16777619);
  return (hash>>>0).toString(16).padStart(8,'0');
}
export function validSource(value){
  try{
    const u=new URL(value);
    return typeof value==='string'&&value.length<=400&&u.protocol==='https:'&&!u.username&&!u.password;
  }catch{return false;}
}
export function decision(r,entry){
  const {exclude,captain,include}=entry;
  if(!Array.isArray(exclude)||exclude.length>3||new Set(exclude).size!==exclude.length||
    exclude.some(id=>!r.xi?.lineup.some(p=>p.id===id)))throw Error('invalid_exclusion');
  let pool=r;
  if(include!==undefined){
    if(!Array.isArray(include)||!include.length||include.length!==exclude.length||
      new Set(include).size!==include.length||!entry.sources?.length||!entry.sources.every(validSource)||
      include.some(id=>typeof id!=='string'||r.xi.lineup.some(p=>p.id===id)||
        !r.own.some(p=>p.id===id&&p.supported&&p.chance>0&&!['injured','suspended'].includes(p.status))))
      throw Error('invalid_inclusion');
    // Lock all untouched starters. The normal optimizer still has to find a
    // legal shape and eligible captain among exactly these eleven players.
    const ids=new Set([...r.xi.lineup.map(p=>p.id),...include]);
    pool={...r,own:r.own.filter(p=>ids.has(p.id))};
    if(pool.own.length!==11+include.length)throw Error('invalid_squad');
  }
  if(!exclude.length&&captain===null)return r;
  if(!r.xi||captain!==null&&!r.own.some(p=>p.id===captain&&p.eligible))throw Error('invalid_choice');
  const xi=selectXI(pool,exclude,captain);
  if(include&&(xi.lineup.length!==11||include.some(id=>!xi.lineup.some(p=>p.id===id))))throw Error('invalid_swap');
  return {...r,xi,captains:xi.lineup.filter(p=>p.eligible).sort((a,b)=>b.extra-a.extra||b.chance-a.chance)};
}
export function dailyReview(r,batch,now){
  if(!batch||batch.day!==r.round.day||Date.parse(batch.kickoff)!==r.round.start||r.round.start<=now||
     !Array.isArray(batch.reports)||batch.reports.length!==19||
     new Set(batch.reports.map(e=>e?.id)).size!==19||
     batch.reports.some(e=>!Number.isInteger(e?.id)||e.id<1||e.id>19))return null;
  const at=Date.parse(batch.created_at);
  if(!(at<=now+300000&&now-at<96*3600000))return null;
  const entry=batch.reports.find(e=>e?.id===r.participantId);
  if(!entry||!Array.isArray(entry.sources)||!entry.sources.every(validSource)||
    typeof entry.reason!=='string'||typeof entry.risk!=='string')return null;
  let applied=null;
  if(r.capturedAt>=Date.parse(batch.market_at)&&now-r.capturedAt<86400000&&r.own.every(p=>p.price===p.value)&&
     entry.signature===signature(r)){
    try{applied=decision(r,entry);}catch{/* An obsolete decision must not override the live XI. */}
  }
  return {at,entry,applied};
}
