import {closedActions,playerActions} from './action-history.mjs?v=321';
import {actionProfile,currentProfile,moved} from './actions.mjs?v=344';
import {classifyPeak,peakOutcomes} from './peaks.mjs?v=344';
import {clubByCode,timeline} from './fixtures.mjs?v=276';

export const weights=Object.freeze({season:25,recent:15,venue:15,opponent:20,typical:20,starter:5});
// Internal ceiling, never a published probability. See docs/automation/director.md.
export const unlistedStartCap=.10;
export const starterThreshold=.70;
const hour=3600000;
const mean=a=>a.reduce((n,x)=>n+x,0)/a.length;
function observe(buckets,key,score){
  if(!buckets.has(key))buckets.set(key,[]);
  buckets.get(key).push(score);
}
function distribution(values){
  const counts=new Map();
  for(const x of values)counts.set(x,(counts.get(x)||0)+1);
  return Array.from(counts,([x,n])=>[x,n/values.length]);
}
function mix(parts){
  const weights=new Map();
  for(const [d,mass] of parts)for(const [x,w] of d)if(w*mass>0)weights.set(x,(weights.get(x)||0)+w*mass);
  return [...weights].sort((a,b)=>a[0]-b[0]);
}
const expected=(d,fn=x=>x)=>d.reduce((sum,[x,w])=>sum+w*fn(x),0);
function shrink(values,prior,strength,peak){
  if(peak?.keep&&values.includes(peak.score)){
    // Only a unique personal maximum qualifies. Leave the observed pool,
    // sample size, absence probability and real match history untouched.
    const other=values.filter(x=>x!==peak.score),total=values.length+strength;
    return mix([[distribution(other),other.length/total],[peakOutcomes(peak),1/total],[prior,strength/total]]);
  }
  const share=values.length/(values.length+strength);
  return mix([[distribution(values),share],[prior,1-share]]);
}

// Compact sports-only history. Explicit zero and negative results are scores.
// Missing bars, other competitions, mismatched fixtures and live games are not.
export function decode(card,team,games,cutoff,day,unavailable){
  if(typeof card!=='string')return [];
  const rows=[],seen=new Set();
  for(const token of card.split(',')){
    const m=/^(\d{1,2}):(-?\d{1,2}[bs]?|x|u):(\d{1,6})$/.exec(token);
    if(!m)continue;
    const d=+m[1],game=games.get(team+'/'+d);
    if(!game||d===day||game.at+2*hour>=cutoff||game.opponent!==clubByCode(m[3]))continue;
    if(seen.has(d))return [];
    seen.add(d);
    const role=m[2].match(/[bsxu]$/)?.[0];
    const row={...game,role,base:role==='x'||role==='u'?null:parseInt(m[2],10)};
    // Keep the actual role for settlement, reserve scores and return windows.
    if(role==='x'&&Array.isArray(unavailable)&&unavailable.includes(d))row.forced=true;
    rows.push(row);
  }
  return rows.sort((a,b)=>a.at-b.at);
}

export function project(players,{scoring,calendar=[],past=[],round,now,market,includeReference=false,skipActions=false}){
  const at=Date.parse(scoring?.at);
  if(scoring?.season!=='2026-27'||market.season!==scoring.season||!scoring.cards||
     !Number.isFinite(at)||at>now+300000)return null;
  const cutoff=Math.min(at,now,round.start);
  const games=timeline(past,calendar),starters=new Map(),pool=new Map();
  for(const r of past){
    const ids=new Set(r.official_starters?.map(p=>p.id));
    if(r.status==='evaluated'&&ids.size===11&&!ids.has(undefined)&&Date.parse(r.kickoff_at)+2*hour<cutoff)
      starters.set(r.team+'/'+r.matchday,ids);
  }
  const byClub=new Map();
  for(const p of players)if(p.team)byClub.set(p.club,byClub.has(p.club)&&byClub.get(p.club)!==p.team?null:p.team);
  const inputs=players.map(p=>{
    const history=decode(scoring.cards[p.id],p.team||byClub.get(p.club),games,cutoff,round.day,scoring.unavailable?.[p.id]);
    const starts=[],subs=[],played=[];
    for(const g of history){
      const ids=starters.get(p.team+'/'+g.day);
      if(g.role==='s'||(!g.role&&ids?.has(p.person?.id))){
        if(g.base!==null)starts.push(g.base);
      }else if(g.role==='b'||g.role==='x'||(!g.role&&ids)){
        subs.push(g.base??0);
        observe(pool,p.position+'/bench',g.base??0);
        observe(pool,p.position+'/absence',Number(g.base===null));
      }
      if(g.base===null)continue;
      played.push(g);
      observe(pool,p.position,g.base);
      observe(pool,p.position+'/'+g.opponent,g.base);
    }
    return {history,played,starts,subs};
  });
  const priors=new Map([...pool].map(([k,v])=>[k,distribution(v)]));
  const batches=skipActions?[]:closedActions(scoring,round,now);
  const trained=scoring.actionHistory?.model;
  const model=trained?.model?.teams&&trained.players&&trained.generatedAt<=now&&trained.cut<=round.start?trained:undefined;
  const projected=players.map((p,i)=>{
    const {history,played,starts,subs}=inputs[i];
    const scores=played.map(g=>g.base),recent=played.slice(-5);
    // Select four opportunities, in kickoff order. With only forced absences,
    // use the neutral prior instead of re-counting them via the club's last XI.
    const last=history.filter(g=>g.role&&g.role!=='u'&&!g.forced).slice(-4);
    const starterCount=last.filter(g=>g.role==='s').length;
    const hasRoles=last.length>0||history.some(g=>g.forced);
    const availability=hasRoles?{starts:starterCount,games:last.length}:{};
    if(hasRoles&&p.probability===null&&!p.unlistedBy&&p.chance>0)
      availability.chance=Math.min(p.status==='doubt' ? .5 : 1,(starterCount+1)/(last.length+2));
    const bare={...p,...availability,scores,recent,history,adjustment:0};
    const observed=playerActions(batches,p,played);
    if(observed)bare.closedActions=observed;
    else delete bare.closedActions;
    const tactical=skipActions?null:currentProfile(bare,round,now,market.season,model);
    const peak=classifyPeak(played,scoring.highlights?.[p.id],p.position,tactical,observed);
    bare.peak=peak;
    if(p.status==='suspended')return {...bare,supported:false,base:0,premiums:{3:0,2:0,1.5:0},
      ...(includeReference?{previousBase:0}:{})};
    if(!p.fixture||!scores.length)return {...bare,supported:false,base:0,premiums:{3:0,2:0,1.5:0}};
    const role=priors.get(p.position);
    const season=shrink(scores,role,3,peak);
    const venue=played.filter(g=>g.home===p.fixture.home).map(g=>g.base);
    const rival=pool.get(p.position+'/'+p.fixture.opponent)||[];
    const sorted=[...scores].sort((a,b)=>a-b);
    const middle=sorted.slice(Math.floor((scores.length-1)/2),Math.floor(scores.length/2)+1);
    // The normal six factors keep the starting component at 5%.
    const starting=shrink(starts,season,3,peak);
    const reserve=shrink(subs,priors.get(p.position+'/bench')||season,3,peak);
    // The reserve distribution already includes confirmed absences at zero.
    // Separate those from substitute appearances for the risk explanation.
    const absences=history.filter(g=>g.role==='x').length;
    const priorAbsence=expected(priors.get(p.position+'/absence')||[[0,1]]);
    const unused=(1-bare.chance)*(absences+3*priorAbsence)/(subs.length+3);
    const scenarios={start:bare.chance,sub:Math.max(0,1-bare.chance-unused),unused,
      outcomes:mix([[starting,bare.chance],[reserve,1-bare.chance]])};
    // From J17 on, use the effective start chance after medical restrictions
    // or the historical fallback. The reserve distribution already includes zeros.
    const byRole=!!bare.unlistedBy||(round.day>=17&&bare.chance<starterThreshold);
    const components={
      season,recent:shrink(recent.map(g=>g.base),season,3,peak),venue:shrink(venue,season,4,peak),
      opponent:shrink(rival,season,24),typical:shrink(middle,season,2),starter:scenarios.outcomes
    };
    const counts=[scores.length,recent.length,venue.length,rival.length,scores.length,starts.length+subs.length];
    const parts=byRole?[
      {key:'startRole',n:starts.length,weight:100*bare.chance,value:expected(starting)},
      {key:'reserveRole',n:subs.length,weight:100*(1-bare.chance),value:expected(reserve)}
    ]:Object.entries(components).map(([key,d],i)=>({key,n:counts[i],weight:weights[key],value:expected(d)}));
    const weighted=mix(Object.entries(components).map(([key,d])=>[d,weights[key]/100]));
    let outcomes=byRole?scenarios.outcomes:weighted;
    const before=expected(outcomes);
    const startBase=expected(weighted)+weights.starter/100*(expected(starting)-expected(scenarios.outcomes));
    const profile=!skipActions&&actionProfile(bare,round,now,market.season,before,startBase,model);
    if(profile){
      // Leave all substitute and unused probability mass alone.
      const improved=moved(starting,profile.delta/bare.chance);
      scenarios.outcomes=mix([[improved,bare.chance],[reserve,1-bare.chance]]);
      if(byRole)outcomes=scenarios.outcomes;
      else{
        const other=1-weights.starter/100;
        const active=other+bare.chance*weights.starter/100;
        const change=profile.delta/active;
        const main=Object.entries(components).filter(([key])=>key!=='starter').map(
          ([key,d])=>[d,weights[key]/100]);
        const playing=mix([...main,[starting,bare.chance*weights.starter/100]]);
        outcomes=mix([[moved(playing,change),1],[reserve,(1-bare.chance)*weights.starter/100]]);
      }
    }
    const base=expected(outcomes);
    // Only the private final report requests the comparison. Preserve the
    // previous exception for a complete forecast omitting this player.
    const reference=includeReference?{previousBase:byRole&&!bare.unlistedBy?expected(weighted)+(profile?.delta||0):base}:{};
    const premiums={3:2*base,2:base,1.5:expected(outcomes,x=>Math.round(1.5*x)-x)};
    return {...bare,...reference,...(profile?{actionProfile:profile}:{}),byRole,parts,scenarios,average:mean(scores),outcomes,base,premiums,supported:bare.chance>0};
  });
  return {players:projected,scoredAt:at};
}
