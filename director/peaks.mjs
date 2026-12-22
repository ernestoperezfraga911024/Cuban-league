// Classification is rebuilt from the eligible appearances at the decision
// cutoff. A later goal or a second high score can restore weight automatically.
function median(sorted){
  return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;
}
function evidence(played,events){
  if(!events||typeof events!=='object'||Array.isArray(events))return null;
  const flags=played.map(g=>Object.hasOwn(events,g.day)?events[g.day]:'');
  return flags.every(s=>typeof s==='string'&&/^[gpas]{0,11}$/.test(s))?flags:null;
}
function savesSpike(rows,day){
  const peak=rows.find(r=>r.day===day)?.metrics.saves;
  const other=rows.filter(r=>r.day!==day&&r.role==='s'&&r.metrics.minutes>=60)
    .map(r=>r.metrics.saves).filter(Number.isFinite).sort((a,b)=>a-b);
  return peak>=6&&other.length>=3&&peak>=median(other)+3&&peak>other.at(-1);
}
export function classifyPeak(played,events,position,profile,observed){
  const n=played.length;
  if(n<8)return {kind:'pending',n};
  const sorted=played.map(g=>g.base).sort((a,b)=>a-b);
  const score=sorted.pop(),second=sorted.at(-1),usual=median(sorted);
  if(score<10||score-usual<6)return {kind:'normal',n};
  if(score-second<5)return {kind:'repeat',n,score,second};
  const i=played.findIndex(g=>g.base===score),day=played[i].day;
  const flags=evidence(played,events),at=flags?.[i]||'';
  const role=profile?.role||position;
  const stats=profile?.n>=6?profile.stats:null;
  const goals=flags?.filter(f=>/[gp]/.test(f)).length;
  const assists=flags?.filter(f=>f.includes('a')).length;
  const stops=flags?.filter(f=>f.includes('s')).length;
  // Regular attacking involvement is counter-evidence even for a single
  // scoring day. Never infer a goal, assist or penalty from a high mark.
  const threat=stats?.target>=1;
  const creative=stats?.keypasses>=2;
  let reason='score';
  if(position==='PT'&&at.includes('s')&&stops===1)reason='penaltySave';
  else if(position==='PT'&&savesSpike(observed?.rows||[],day))reason='saves';
  else if(/[gp]/.test(at))reason=goals>1?'goals':threat?'shots':'goal';
  else if(at.includes('a'))reason=assists>1?'assists':creative?'passes':'assist';
  const isolated=['penaltySave','saves','goal','assist'].includes(reason);
  const keep=isolated ? .25 : .75;
  return {kind:isolated?'isolated':'extraordinary',n,day,score,second,usual,role,reason,
    goals,assists,stops,keep,equivalent:usual+keep*(score-usual)};
}

// Keep a real chance of the peak. Assign the remaining mass to the usual
// score, split across integers for a half-point median. Captain rounding is
// performed on each outcome, never on an already averaged score.
export function peakOutcomes(peak){
  const {score,keep,usual}=peak,low=Math.floor(usual);
  return low===usual?[[score,keep],[low,1-keep]]:
    [[score,keep],[low,(1-keep)/2],[low+1,(1-keep)/2]];
}

// The same observation may be evaluated as a captain in an alternative XI.
export function forecastValue(peak,points,value=x=>x){
  return peak?.keep&&peak.score===points?
    peakOutcomes(peak).reduce((sum,[x,w])=>sum+w*value(x),0):value(points);
}
