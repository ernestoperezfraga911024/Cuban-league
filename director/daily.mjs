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
    first('director_daily','day,kickoff,market_at,created_at,reports,decision_basis','kickoff.asc'),
    first('director_review_status','state,checked_at,saved_at,day,kickoff,changes')
  ]);
  return {daily:report.value??null,receipt:receipt.value??null,
    dailyError:report.status==='rejected',receiptError:receipt.status==='rejected'};
}

export async function readUpdates(config,signal){
  const [bans,reviews]=await Promise.all([readBans(signal),readReviews(config,signal)]);
  return {bans,...reviews};
}

// Fast path for a review made on exactly the same sports inputs.
// No price amounts, balances, private reports or user identifiers in the signature.
export function signature(r){
  const line=r.xi||r.draft;
  const keys=r.own.map(p=>[p.id,p.team,p.position,p.mult,p.status,p.probability,p.chance,p.base.toFixed(2)].join(':')).sort();
  const values=[...keys,line?.captain?.id,line?.lineup.map(p=>p.id).sort().join(',')].join('|');
  return hash(values);
}
function hash(values){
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
// Reference only the sports choices being reviewed. Never persist a squad, name,
// price, private report or budget. The original signature still covers the batch.
const maxDrop=10, maxExtraCost=1;
const prob=p=>Number.isFinite(p?.probability)?Math.round(p.probability):-1;
const identity=p=>[p.id,p.team,p.person?.id,p.position,p.fixture?.opponent,p.fixture?.home].join('/');
function lineKey(r){
  const xi=r.xi||r.draft;
  return hash([r.participantId,xi?.captain?.id,...(xi?.lineup||[]).map(p=>p.id).sort()].join('|'));
}
function pairs(r,entry){
  return entry.exclude.map((id,i)=>({
    out:r.own.find(p=>p.id===id),
    incoming:entry.include&&r.own.find(p=>p.id===entry.include[i])
  }));
}
const pairKey=(out,incoming)=>hash(identity(out)+'|'+(incoming?identity(incoming):''));
const captainKey=p=>hash(identity(p)+'|'+p.mult);
const cents=n=>Math.round(100*Math.max(0,n));
function moves(r,entry,indices){
  return decision(r,{...entry,exclude:indices.map(i=>entry.exclude[i]),
    include:entry.include&&indices.map(i=>entry.include[i]),captain:null});
}
const indicesFor=(mask,n)=>Array.from({length:n},(_,i)=>i).filter(i=>mask&(1<<i));

// One loss per legal subset (at most seven). This handles two changes that
// only work together across positions without displacing unrelated starters.
export function decisionBasis(r,entry){
  const duels=pairs(r,entry),losses=[];
  const swaps=duels.map(({out,incoming})=>[pairKey(out,incoming),prob(out),prob(incoming),Number(incoming?.status==='doubt')]);
  let plan=r;
  for(let mask=1;mask<(1<<duels.length);mask++){
    try{
      plan=moves(r,entry,indicesFor(mask,duels.length));
      losses.push(cents(r.xi.total-plan.xi.total));
    }catch(error){
      if(mask===(1<<duels.length)-1)throw error;
      losses.push(-1);
    }
  }
  const cap=entry.captain&&plan.xi?.lineup.find(p=>p.id===entry.captain);
  // A captain named to confirm the optimizer is not a permanent override.
  const captain=cap&&cap.id!==plan.xi.captain?.id
    ?[captainKey(cap),prob(cap),cents(plan.xi.captain.extra-cap.extra)]:null;
  return {line:lineKey(r),swaps,losses,captain};
}
function worsening(p,before,direction){
  const current=prob(p);
  return current<0||before<0?current!==before:direction*(current-before)>maxDrop;
}
const available=p=>p?.supported&&p.chance>0&&!['injured','suspended'].includes(p.status);
function usableSwap(r,e,{out,incoming},saved){
  if(!out||!available(out)||!r.xi.lineup.includes(out)||e.include&&!incoming)return false;
  if(!saved||saved[0]!==pairKey(out,incoming)||worsening(out,saved[1],1))return false;
  if(!incoming)return true;
  return available(incoming)&&!r.xi.lineup.includes(incoming)&&
    !(incoming.status==='doubt'&&!saved[3])&&!worsening(incoming,saved[2],-1);
}

// Start from today's optimized XI and captain. Retain only compatible decisions
// from the original review, never a chain of yesterday's adjusted results.
function revalidate(r,e,basis){
  if(!basis||!r.xi?.captain||r.xi.lineup.length!==11||!r.scoredAt||
     !Array.isArray(e.exclude)||e.exclude.length>3||!Array.isArray(basis.swaps)||
     basis.swaps.length!==e.exclude.length||!Array.isArray(basis.losses)||
     basis.losses.length!==(1<<e.exclude.length)-1||
     (e.include!==undefined&&(!Array.isArray(e.include)||e.include.length!==e.exclude.length))||
     ((e.exclude.length||e.captain)&&!e.sources.length))return null;
  const duels=pairs(r,e);
  const usable=duels.map((pair,i)=>usableSwap(r,e,pair,basis.swaps[i]));
  let plan=r,kept=[],costlier=false;
  for(let mask=1;mask<=basis.losses.length;mask++){
    const selected=indicesFor(mask,duels.length),oldLoss=basis.losses[mask-1];
    if(selected.length<kept.length||!Number.isInteger(oldLoss)||oldLoss<0||selected.some(i=>!usable[i]))continue;
    let trial;
    try{trial=moves(r,e,selected);}catch{continue;}
    if(!trial.xi.lineup.every(available)||!trial.xi.captain?.eligible)continue;
    if(cents(r.xi.total-trial.xi.total)>oldLoss+100*maxExtraCost){costlier=true;continue;}
    if(selected.length>kept.length||trial.xi.total>plan.xi.total){plan=trial;kept=selected;}
  }
  const captain=basis.captain;
  let restored=false;
  if(captain){
    const p=plan.xi.lineup.find(p=>p.id===e.captain);
    if(available(p)&&p.eligible&&p.status!=='doubt'&&captainKey(p)===captain[0]&&
       !worsening(p,captain[1],-1)&&Number.isInteger(captain[2])&&captain[2]>=0&&
       cents(plan.xi.captain.extra-p.extra)<=captain[2]+100*maxExtraCost){
      plan=decision(r,{...e,exclude:kept.map(i=>e.exclude[i]),include:e.include&&kept.length?kept.map(i=>e.include[i]):undefined});
      restored=true;
    }
  }
  const unchanged=lineKey(r)===basis.line;
  const keep=kept.length||restored||(!duels.length&&!captain&&unchanged);
  const notes=[];
  for(const index of kept){
    const {out,incoming}=duels[index];
    notes.push(incoming?'Se mantiene a '+incoming.name+' por '+out.name+'.':out.name+' sigue fuera del once.');
  }
  if(kept.length<duels.length)notes.push(costlier?'Mantener el cambio costaría más de un punto adicional.':
    'Se ajustó el once por la disponibilidad, la titularidad o la formación actual.');
  if(!duels.length)notes.push(unchanged&&!captain?'El once y el capitán siguen coincidiendo.':'Se revisó el once con la plantilla actual.');
  if(captain&&!restored)notes.push('Se recalculó el brazalete por disponibilidad, valor o ventaja de puntos.');
  notes.push('Capitán'+(restored?' de la IA':' por cálculo')+' · '+plan.xi.captain.name+'.');
  const partial=kept.length<duels.length||!!captain&&!restored;
  return {applied:keep?plan:null,adjusted:true,note:notes.join(' '),
    label:!keep?'Recalculado':partial?'Aplicado en parte':kept.length||restored?'IA mantenida':'Sin cambios'};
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
  if(r.capturedAt>=Date.parse(batch.market_at)&&r.capturedAt<=now+300000&&now-r.capturedAt<86400000&&
     r.own.every(p=>p.price===p.value)){
    try{
      if(entry.signature===signature(r))applied=decision(r,entry);
      else{
        const basis=batch.decision_basis?.[entry.id];
        if(basis?.signature===entry.signature){
          const live=revalidate(r,entry,basis);
          if(live)return {at,entry,...live};
        }
      }
    }catch{/* An incompatible or incomplete review stays available only for consultation. */}
  }
  return {at,entry,applied};
}
