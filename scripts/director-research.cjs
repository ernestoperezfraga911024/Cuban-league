'use strict';
// Daily research only. These scenarios never update forecasts, health or the saved XI.
const {project,starterThreshold}=require('../director/projection.mjs');
const {bestXI,reprice}=require('../director/core.mjs');
const {compare}=require('../director/lineups.mjs');
const {validSource}=require('../director/daily.mjs');

function triggers({p,time},form){
  if(p.status==='suspended')return [];
  const reasons=[];
  if(['injured','doubt'].includes(p.status))reasons.push(p.status);
  if(time.injury)reasons.push('injury_exit');
  const usual=form?.usual||(p.games>=3&&p.starts>=3);
  if(usual&&(p.probability==null||p.probability<100*starterThreshold))reasons.push('usual_low');
  return reasons;
}

// Project once with the same league priors. Only swap the single player under
// study in each hypothetical XI. Never assume that two recoveries coincide.
function starters(result,{data,packet}){
  if(!packet?.scoring)return new Map();
  const players=result.players.map(p=>p.status==='suspended'?p:
    {...p,status:'available',chance:1,probability:100,unlistedBy:0});
  const simulated=project(players,{scoring:packet.scoring,calendar:packet.calendar,
    past:data.past,now:data.at,market:data.market,round:result.round});
  return new Map((simulated?.players||[]).filter(p=>p.supported).map(p=>[p.id,p]));
}
function scenario(r,own,pool){
  if(!r.xi)return null;
  const xi=bestXI(own,r.shapes);
  if(!xi?.captain||xi.lineup.length!==11)return null;
  const names=(a,b)=>a.lineup.filter(p=>!b.lineup.some(q=>q.id===p.id)).map(p=>p.name);
  const plan=compare({...r,own,xi},pool).plans[0];
  return {formation:xi.formation,captain:xi.captain.name,in:names(xi,r.xi),out:names(r.xi,xi),
    mean:plan?Math.round(plan.mean*10)/10:null,below50:plan?Math.round(plan.low*100):null};
}
function individual(teams,shared,snapshot){
  const forecasts=new Map(snapshot.data.forecasts.map(f=>[f.team,f.published_at]));
  const projected=starters(teams[0].result,snapshot);
  const cases=[];
  for(const {participant,result:r,audit} of teams){
    for(const d of audit.details){
      const {p,inXI,yes,votes}=d,form=shared.form.get(p.id);
      const reasons=triggers(d,form);
      if(!reasons.length)continue;
      const key=[participant.id,p.team,p.id].join('/');
      const start=projected.get(p.id);
      const ifStarts=start&&start.team===p.team?
        scenario(r,r.own.map(q=>q.id===p.id?reprice(start,q.value):q),shared.pool):null;
      const ifOut=inXI?scenario(r,r.own.filter(q=>q.id!==p.id),shared.pool):null;
      cases.push({key,name:p.name,position:p.position,inXI,reasons,opponent:p.fixture?.opponent,
        probability:p.probability??null,forecastAt:forecasts.get(p.team)??null,votes:[yes,votes],
        recent:[p.starts,p.games],season:form?[form.starts,form.n]:null,ifStarts,ifOut});
    }
  }
  return cases;
}

const norm=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function targeted(queries,{key,name}){
  if(!Array.isArray(queries)||queries.length!==2||queries.some(q=>typeof q!=='string'||q.length>400))return false;
  const [health,returning]=queries.map(norm);
  const player=norm(name.replace(/^\p{L}\.\s*/u,''));
  const club=norm(key.split('/')[1]).split(' ').filter(w=>w.length>=4&&w!=='real'&&w!=='club');
  return player&&health!==returning&&[health,returning].every(q=>(' '+q+' ').includes(' '+player+' ')&&
    (!club.length||club.some(w=>q.split(' ').includes(w))))&&
    /lesion|molestia|parte medico|duda|baja|convoc|titular|ausen|rotaci/.test(health)&&
    /entren|reincorpor|regres|vuelv|recuper|alta medica|grupo/.test(returning);
}
function validateResearch(batch,research,changes,now=Date.now()){
  const cases=batch.individual;
  if(!cases.length&&!research)return;
  if(research?.token!==batch.token||!Array.isArray(research.checks)||research.checks.length!==cases.length)
    throw Error('require_individual_research');
  const pending=new Map(cases.map(c=>[c.key,c]));
  const visible=new Map();
  for(const check of research.checks){
    const c=pending.get(check?.key);
    if(!c)throw Error('unknown_or_duplicate_player');
    pending.delete(c.key);
    if(!targeted(check.queries,c))throw Error('individual_queries_'+c.key);
    const {finding,at,url,contrast,decision}=check;
    if(check.forecast!==c.probability||
      !['sin_novedad','confirma','regreso','baja','limitado','discrepancia'].includes(finding)||
      [contrast,decision].some(x=>typeof x!=='string'||x.trim().length<12||x.length>420))
      throw Error('individual_assessment_'+c.key);
    if(finding==='sin_novedad'&&url==null&&at==null)continue;
    if(!validSource(url)||typeof at!=='string'||!/^\d{4}-\d{2}-\d{2}(T.*(Z|[+-]\d\d:\d\d))?$/.test(at)||
      !(Date.parse(at)<=now+300000))throw Error('individual_evidence_'+c.key);
    if(finding!=='sin_novedad'&&finding!=='confirma'&&Date.parse(at)<Date.parse('2026-07-01'))
      throw Error('individual_season_'+c.key);
    if(finding==='confirma'||finding==='sin_novedad')continue;
    const id=Number(c.key.split('/')[0]);
    if(!visible.has(id))visible.set(id,[]);
    visible.get(id).push({name:c.name,url});
  }
  if(pending.size)throw Error('require_individual_research');
  for(const [id,rows] of visible){
    const e=changes.find(x=>x.id===id);
    const evidence=new Set(rows.map(x=>x.url));
    const linked=rows.filter(x=>e?.sources?.includes(x.url)&&
      (e.reason+' '+e.risk).includes(x.name));
    // The existing public report accepts at most three links per participant.
    if(new Set(linked.map(x=>x.url)).size<Math.min(3,evidence.size)||
      (evidence.size<=3&&linked.length!==rows.length))throw Error('individual_report_'+id);
  }
}

module.exports={individual,validateResearch};
