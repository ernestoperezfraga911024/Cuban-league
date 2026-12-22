import {forecastValue,peakOutcomes} from './peaks.mjs?v=344';
import {bestXI} from './core.mjs?v=293';
import {trials} from './simulate.mjs?v=276';

// For the stress test only. Leave the 70% baseline and its control untouched.
// Resample games jointly by club. If two starters played identical dates, the
// same real match supplies both scores. Otherwise only shared dates correlate.
function random(key){
  let state=2166136261;
  for(const c of String(key))state=Math.imul(state^c.charCodeAt(0),16777619);
  return ()=>{
    let t=state=state+0x6D2B79F5|0;
    t=Math.imul(t^(t>>>15),t|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
const value=(v,m)=>Math.round(v*m);
const avg=(values,m,peak)=>values.reduce((n,v)=>n+forecastValue(peak,v.base,x=>value(x,m)),0)/values.length;
function distribution(p,pool){
  const {start,sub,unused}=p.scenarios||{};
  if(![start,sub,unused].every(x=>x>=0&&x<=1)||Math.abs(start+sub+unused-1)>1e-6)return null;
  const [first,later]=['s','b'].map(role=>{
    const games=p.history.filter(g=>g.role===role&&Number.isFinite(g.base));
    const prior=pool.get(p.position+'/'+role)||[];
    const share=prior.length?games.length/(games.length+3):1;
    return {games,prior,share,mean:m=>share*(games.length?avg(games,m,p.peak):0)+(1-share)*(prior.length?avg(prior,m):0)};
  });
  if(!first.games.length&&!first.prior.length||sub>0&&!later.games.length&&!later.prior.length)return null;
  return {start,sub,unused,first,later};
}
function conditional(dist,mult){
  const starter=dist.first.mean(mult),cameo=dist.later.mean(mult);
  const reserve=dist.sub+dist.unused?cameo*dist.sub/(dist.sub+dist.unused):null;
  return {starter,reserve,mean:starter*dist.start+cameo*dist.sub};
}
export function crossing(whenIn,whenOut,alternative){
  if(![whenIn,whenOut,alternative].every(Number.isFinite))return null;
  const gain=whenIn-whenOut;
  if(Math.abs(gain)<1e-9)return null;
  const at=(alternative-whenOut)/gain;
  if(at<0||at>1)return null;
  return {at,above:gain>0};
}
function samples(p,dist,day,shared){
  const rng=random(day+'/role/'+p.id),values=new Int16Array(trials),absent=new Uint8Array(trials);
  const prepare=d=>d.games.map(g=>{
    const key=day+'/'+p.team+'/'+g.at;
    if(!shared.has(key))shared.set(key,Float64Array.from({length:trials},random(key)));
    return {base:g.base,weights:shared.get(key)};
  });
  const first=prepare(dist.first),later=prepare(dist.later);
  // Separate randomness keeps the joint draw of teammates' dates intact.
  const peak=p.peak?.keep?p.peak:null;
  const alternatives=peak&&peakOutcomes(peak),draw=random(day+'/peak/'+p.id);
  for(let i=0;i<trials;i++){
    const u=rng();
    if(u>=dist.start+dist.sub){absent[i]=1;continue;}
    const starting=u<dist.start,d=starting?dist.first:dist.later;
    if(rng()>=d.share){
      values[i]=d.prior[Math.floor(rng()*d.prior.length)].base;
    }else{
      let highest=-1;
      for(const g of starting?first:later){
        if(g.weights[i]>highest){highest=g.weights[i];values[i]=g.base;}
      }
      if(peak&&values[i]===peak.score){
        let sample=draw();
        for(const [score,w] of alternatives)if((sample-=w)<0){values[i]=score;break;}
      }
    }
  }
  return {values,absent};
}
function exposures(plan){
  const teams=new Map();
  for(const p of plan.lineup){
    const row=teams.get(p.team)||{team:p.team,n:0,defense:0,players:[]};
    row.n++;row.players.push(p.name);
    if(['PT','DF'].includes(p.position))row.defense++;
    teams.set(p.team,row);
  }
  return [...teams.values()].filter(t=>t.n>=3||t.defense>=2).sort((a,b)=>b.defense-a.defense||b.n-a.n);
}
function metrics(plan,draws,stats){
  const group=plan.lineup.map(p=>draws.get(p.id));
  const captain=plan.captain;
  const lead=draws.get(captain.id);
  const mean=plan.lineup.reduce((n,p)=>n+stats.get(p.id)[p.id===captain.id?'captain':'normal'].mean,0);
  let low=0,high=0,missing=0;
  for(let i=0;i<trials;i++){
    let score=value(lead.values[i],captain.mult)-lead.values[i],dnp=0;
    for(const x of group){score+=x.values[i];dnp|=x.absent[i];}
    if(score<50)low++;
    if(score>75)high++;
    missing+=dnp;
  }
  return {plan,mean,low:low/trials,high:high/trials,missing:missing/trials,exposure:exposures(plan)};
}
export function compare(r,pool,excluded=[],exploreSwaps=false){
  const xi=r.xi;
  const empty={plans:[],limits:new Map(),exposure:exposures(xi||r.draft||{lineup:[]})};
  if(!xi?.captain||xi.lineup.length!==11||!r.scoredAt)return empty;
  const players=r.own.filter(p=>p.supported&&p.chance>0&&!excluded.includes(p.id));
  const draws=new Map(),stats=new Map(),shared=new Map();
  for(const p of players){
    const dist=distribution(p,pool);
    if(!dist)continue;
    stats.set(p.id,{dist,normal:conditional(dist,1),captain:conditional(dist,p.mult)});
    draws.set(p.id,samples(p,dist,r.round.day,shared));
  }
  const plans=[],byKey=new Map(),limits=new Map();
  function run(plan){
    if(!plan?.captain||plan.lineup.length!==11||plan.lineup.some(p=>!draws.has(p.id)))return null;
    const key=plan.lineup.map(p=>p.id).sort().join(',')+'/'+plan.captain.id;
    if(!byKey.has(key)){
      const row=metrics(plan,draws,stats);
      row.incoming=plan.lineup.filter(p=>!xi.lineup.some(q=>p.id===q.id));
      row.outgoing=xi.lineup.filter(p=>!plan.lineup.some(q=>p.id===q.id));
      plans.push(row);byKey.set(key,row);
    }
    return byKey.get(key);
  }
  const current=run(xi);
  if(!current)return empty;
  for(const shape of r.shapes)run(bestXI(players,[shape]));
  for(const captain of xi.lineup.filter(p=>p.eligible))run({...xi,captain,total:xi.total-xi.captain.extra+captain.extra});
  for(const p of xi.lineup){
    const alternative=run(bestXI(players.filter(q=>q.id!==p.id),r.shapes));
    if(!alternative)continue;
    const s=stats.get(p.id),v=s[xi.captain.id===p.id?'captain':'normal'];
    const rest=current.mean-v.mean;
    const observed=p.history.filter(g=>g.role==='b'||g.role==='x').length;
    const threshold=s.dist.first.games.length>=2&&observed>=2&&
      (!s.dist.sub||s.dist.later.games.length)?crossing(rest+v.starter,v.reserve===null?null:rest+v.reserve,alternative.mean):null;
    limits.set(p.id,{alternative,threshold,delta:current.mean-alternative.mean});
  }
  // Only requested by the daily opponent report. Reuse the very same draws,
  // including the captain bonus, and leave the default optimizer untouched.
  if(exploreSwaps){
    const ids=new Set(xi.lineup.map(p=>p.id));
    for(const sub of players.filter(p=>!ids.has(p.id))){
      let asCaptain=null;
      for(const out of xi.lineup){
        const chosen=xi.lineup.map(p=>p.id===out.id?sub:p);
        const plan=bestXI(chosen,r.shapes);
        if(plan?.lineup.length!==11)continue;
        run(plan);
        if(sub.eligible&&plan.captain){
          const total=plan.total-plan.captain.extra+sub.extra;
          if(!asCaptain||total>asCaptain.total)asCaptain={...plan,total,captain:sub};
        }
      }
      if(asCaptain)run(asCaptain);
    }
  }
  // Compare low-score risk against a less concentrated, legal team.
  const safer=plans.filter(x=>x!==current&&x.low<current.low&&x.exposure.length<current.exposure.length)
    .sort((a,b)=>a.low-b.low||b.mean-a.mean)[0];
  return {plans,limits,exposure:current.exposure,safer};
}
