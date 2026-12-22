'use strict';
const {createHash}=require('node:crypto');
const {context,analyzeTeam}=require('../director/staff.mjs');
const {defenseContext}=require('../director/defense-context.mjs');
const {signature,decision,validSource}=require('../director/daily.mjs');
const {evaluation}=require('../director/history.mjs');
const {individual,validateResearch}=require('./director-research.cjs');
const pct=n=>Math.round(100*n);
const number=n=>String(Math.round(10*n)/10).replace('.',',');
const score=n=>Math.round(10*n)/10;
function history(recent){
  const {count,starts,seen,net}=evaluation(recent);
  const countLoss=key=>recent.filter(r=>r[key]<0).length;
  const sum=key=>recent.reduce((n,r)=>n+(r[key]?.length||0),0);
  return count?{count,starts,seen,net,losses:countLoss('delta'),captainLosses:countLoss('captainDelta'),
    lineupLosses:countLoss('lineupDelta'),unused:sum('unused'),subs:sum('subs'),low:sum('low')}:null;
}
function planInfo(x){
  if(!x)return null;
  return [x.plan.formation,x.plan.captain.name,score(x.mean),pct(x.low),pct(x.high),pct(x.missing),
    x.incoming.map(p=>p.name),x.outgoing.map(p=>p.name)];
}
function line({p,flags,time,matchup,accuracy,relation,limit,pieces,yes,votes,inXI}){
  const alternative=limit?.alternative;
  return {id:p.id,name:p.name,team:p.team,position:p.position,inXI,opponent:p.fixture?.opponent,
    home:p.fixture?.home,status:p.status,probability:p.probability,effective:pct(p.chance),votes:[yes,votes],
    starts:[p.starts,p.games],flags,time,matchup,accuracy,relation,pieces,points:score(p.base),
    ...(p.peak?.keep?{peak:p.peak}:{}),
    ...(p.actionProfile?{performance:{sourceDay:p.actionProfile.sourceDay,n:p.actionProfile.n,
      role:p.actionProfile.role,change:score(p.actionProfile.delta),context:score(p.actionProfile.contextDelta),
      actions:score(p.actionProfile.actionDelta),signal:p.actionProfile.signal,
      clean:[p.actionProfile.cleanAvg,p.actionProfile.cleanN],five:p.actionProfile.five}}:{}),
    eligible:p.eligible,bonus:score(p.extra),mult:p.mult,threshold:limit?.threshold,alternative:planInfo(alternative)};
}
function previousDecision(t,group,snapshot){
  const before=snapshot.previous;
  if(!before||before.day!==group.day||Date.parse(before.kickoff)!==Date.parse(group.kickoff)||
    !(Date.parse(before.created_at)<=snapshot.data.at)||!Array.isArray(before.reports))return null;
  const rows=before.reports.filter(e=>e?.id===t.participant.id);
  if(rows.length!==1||!Array.isArray(rows[0].exclude)||rows[0].include!=null&&!Array.isArray(rows[0].include))return null;
  const {reason,risk,include,exclude,captain}=rows[0];
  const name=id=>t.result.players.find(p=>p.id===id)?.name??null;
  return {at:before.created_at,reason,risk,excluded:exclude.map(name),included:(include||[]).map(name),
    captainOverride:captain?name(captain):null};
}
function review(group,snapshot){
  const {feed,data}=snapshot;
  const shared=context(group.teams[0].result,data.forecasts,feed,data.at);
  const cache=new Map();
  const teams=group.teams.map(t=>({...t,audit:analyzeTeam(t.result,shared,t.recent),results:history(t.recent),
    previous:previousDecision(t,group,snapshot),defenders:defenseContext(t.result,cache)}));
  const token=createHash('sha256').update(JSON.stringify([group.day,group.kickoff,group.market_at,data.at,
    feed?.at,teams.map(t=>signature(t.result)),snapshot.previous?.created_at])).digest('hex').slice(0,16);
  return {teams,token,shared,individual:individual(teams,shared,snapshot),day:group.day,kickoff:group.kickoff,market_at:group.market_at,
    coverage:{games:feed?.games.length||0,bands:Object.keys(feed?.groups||{}).length,pieces:!!feed?.pieces,
      previousUnavailable:!!snapshot.previousUnavailable}};
}
function details(batch,id){
  const t=batch.teams.find(t=>t.participant.id===id);
  if(!t)throw Error('unknown_profile');
  return {id,recent:t.recent,previous:t.previous,defenders:t.defenders,plans:t.audit.plans.map(planInfo),players:t.audit.details.map(line)};
}
function brief(batch){
  const {teams,token,day,kickoff,market_at,coverage}=batch;
  const clubs={};
  const profiles=teams.map(({result:r,participant:{id},audit:a,results,previous,defenders=[]})=>{
    const plan=r.xi||r.draft;
    for(const d of a.details){
      const {p,inXI,flags,time,limit}=d;
      if(!p.team||p.status==='suspended'||!inXI&&!flags.length&&!p.eligible&&!p.peak?.keep)continue;
      const club=clubs[p.team]??=[];
      const row=[id,p.id,p.name,inXI?p.id===plan?.captain?.id?'C':'T':'B',p.probability];
      if(flags.length||inXI&&p.chance<.7){
        row.push(flags,time.starting,time.later);
        if(limit)row.push(limit.threshold?[pct(limit.threshold.at),limit.threshold.above?'mín':'máx']:null,
          limit.alternative.incoming.map(q=>q.name),score(limit.delta));
      }
      const focus=[];
      if(p.peak?.keep){
        const x=p.peak;
        focus.push('J'+x.day+' · '+(x.kind==='isolated'?'aislada':'extraordinaria')+' · '+x.score+
          ' pts, mediana '+x.usual+', siguiente '+x.second+' · ya se conserva el '+pct(x.keep)+' % del exceso');
      }
      if(d.pieces.length)focus.push(d.pieces.join(', '));
      if(time.pen)focus.push('lanzó penalti');
      if(d.accuracy?.gap<=-10)focus.push('sesgo '+d.accuracy.gap+' pp');
      const m=d.matchup?.points;
      if(m&&Math.abs(m.value-m.league)>=1)focus.push('posición vs rival '+m.value+' vs '+m.league);
      if(focus.length)row.push({focus});
      club.push(row);
    }
    const next=a.plans.slice(1).sort((x,y)=>y.mean-x.mean)[0];
    return {id,xi:planInfo(a.plans[0]),gaps:r.draft?.gaps,base:plan?[plan.formation,plan.captain?.name,score(plan.total)]:null,
      plans:a.plans.length,alternative:planInfo(next),previousOverride:previous&&
        [previous.excluded,previous.included,previous.captainOverride],
      defense: defenders.filter(d=>d.against&&d.rest).map(d=>[d.name,d.rival,d.home,d.against.mean,d.rest.mean,d.against.games]),
      exposure:a.exposure.map(t=>t.players),safer:planInfo(a.safer),recent:results};
  });
  return {token,day,kickoff,market_at,coverage,profiles,clubs,individual:batch.individual};
}
// Generate fact-based prose only. Never infer a press quote, a medical update or
// an automatic substitution. The editor must acknowledge every reviewed profile.
function draft(t){
  const {result:r,audit:a,results:h,participant:{id}}=t;
  const plan=r.xi||r.draft,cap=plan?.captain;
  const current=a.plans[0],watch=a.details.find(x=>x.inXI);
  const change=watch?.limit,other=change?.alternative;
  const reason=[],risk=[];
  if(r.draft)reason.push('Hay '+plan.lineup.length+' plazas cubiertas en el '+plan.formation+'. Vacantes · '+plan.gaps.join(', ')+'.');
  else if(plan)reason.push('Mantengo el '+plan.formation+' con '+number(plan.total)+' puntos previstos.');
  else reason.push('Faltan futbolistas con datos suficientes para completar la alineación del equipo '+id+'.');
  if(cap)reason.push(cap.name+' es mi capitán por su bono estimado de '+number(cap.extra)+' puntos (×'+number(cap.mult)+').');
  if(current)reason.push('En 10.000 simulaciones, el once baja de 50 puntos el '+pct(current.low)+' % de las veces y supera 75 el '+pct(current.high)+' %.');
  if(watch){
    const {p,time,flags}=watch;
    const note=flags[0]||(p.probability!==null?p.probability+' % de titularidad':'Sin pronóstico individual');
    risk.push(p.name+' · '+note+'.');
    if(time.starting!==null)risk.push('Si sale de inicio, se estiman '+time.starting+' min según '+time.starts+' titularidades recientes.');
    if(other){
      const names=other.incoming.map(q=>q.name).join(' y ');
      const cut=change.threshold;
      risk.push('Alternativa con '+names+' en '+other.plan.formation+'.');
      if(cut)risk.push('Para preferir el once actual, la titularidad de '+p.name+' tendría que estar '+(cut.above?'por encima':'por debajo')+' del '+pct(cut.at)+' % en este modelo.');
    }
  }
  if(a.exposure.length)risk.push('Comparten club '+a.exposure[0].players.join(', ')+'.');
  if(current)risk.push('En el '+pct(current.missing)+' % de escenarios al menos uno no juega.');
  if(h?.seen)risk.push('Historial reciente · '+h.starts+' de '+h.seen+' titularidades acertadas.');
  if(!risk.length)risk.push('Sin cobertura suficiente para comparar onces completos.');
  const fit=list=>list.reduce((s,v)=>s.length+v.length+1<=420?(s+' '+v).trim():s,'');
  return {id,reason:fit(reason),risk:fit(risk),sources:[],exclude:[],captain:null};
}
function resolve(batch,input,research){
  if(!input||input.token!==batch.token||!Array.isArray(input.reviewed)||input.reviewed.length!==19||
     !batch.teams.every(t=>input.reviewed.includes(t.participant.id))||!Array.isArray(input.changes)||
     new Set(input.changes.map(x=>x.id)).size!==input.changes.length||
     !input.changes.every(x=>input.reviewed.includes(x.id)))throw Error('require_reviewed_19');
  validateResearch(batch,research,input.changes);
  return batch.teams.map(t=>{
    const original=draft(t);
    const entry=input.changes.find(x=>x.id===original.id);
    if(!entry)return original;
    if(!Array.isArray(entry.sources)||!entry.sources.length||!entry.sources.every(validSource))throw Error('evidence_'+entry.id);
    // Never mix an edited XI with figures computed for the original plan.
    const edited=decision(t.result,entry);
    if(edited!==t.result){
      const a=analyzeTeam(edited,batch.shared,t.recent,entry.exclude);
      if(!a.plans.length||!entry.reason?.includes(edited.xi.captain.name))throw Error('verify_changed_xi_'+entry.id);
      if(entry.include&&[...entry.include,...entry.exclude].some(id=>
        !(entry.reason+' '+entry.risk).includes(t.result.own.find(p=>p.id===id).name)))throw Error('name_swap_'+entry.id);
    }
    return entry;
  });
}
module.exports={review,brief,details,resolve,draft};
