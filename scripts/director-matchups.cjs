'use strict';
// Compact read-only comparison from one daily snapshot. No prices, balances,
// private reports, on-disk state or additional network requests.
const {positionContext}=require('../director/defense-context.mjs');
const {compare}=require('../director/lineups.mjs');
const {context}=require('../director/staff.mjs');

const roles=['PT','DF','MC','DL'];
const round=x=>Number.isFinite(x)?+x.toFixed(2):null;
const pct=x=>Number.isFinite(x)?Math.round(100*x):null;
const stat=x=>x?[x.mean,x.n,x.games,x.zeroOrLess,x.negative]:null;
const star=p=>[p.name,p.probability,p.status??null];
const roleKey=pos=>pos==='DL'?'back':pos==='MC'?'middle':'attack';

function profile(t,pool,cache,clubs){
  const r=t.result,line=r.xi||r.draft;
  const starting=new Set((line?.lineup||[]).map(p=>p.id));
  const byId=new Map();
  for(const pos of roles){
    for(const row of positionContext(r,pos,cache)){
      byId.set(row.id,row);
      const club=clubs[row.opponent]??={home:!row.home,stars:{},roles:{}};
      const block=roleKey(pos);
      club.stars[block]??={main:row.primary.map(star),support:row.support.map(star)};
      const twin=row.paired;
      club.roles[pos]??={against:stat(row.against),rest:stat(row.rest),
        same:twin?[twin.n,twin.worse,twin.against,twin.rest]:null,
        full:stat(row.full),rotation:stat(row.rotation),team:stat(row.team)};
    }
  }
  const roster=r.own.map(p=>{
    const row=byId.get(p.id);
    const slot=p.id===line?.captain?.id?'C':starting.has(p.id)?'T':'B';
    return [p.id,p.name,p.position,slot,row?.opponent??p.fixture?.opponent??null,
      p.probability??null,p.status??null,stat(row?.personal),p.supported?round(p.base):null,
      p.eligible?round(p.extra):null,pct(p.scenarios?.unused)];
  });
  const {plans}=compare(r,pool,[],true);
  const scenarios=plans.map(({plan,incoming,outgoing,mean,low,high,missing})=>[
    incoming.map(p=>p.id),outgoing.map(p=>p.id),plan.formation,plan.captain.id,
    round(plan.total),round(mean),pct(low),pct(high),pct(missing)]);
  return {id:t.participant.id,gaps:r.draft?.gaps||[],roster,scenarios};
}
function matchups(group,snapshot){
  const {data,feed}=snapshot;
  const shared=context(group.teams[0].result,data.forecasts,feed,data.at);
  const cache=new Map(),clubs=Object.create(null);
  const profiles=group.teams.map(t=>profile(t,shared.pool,cache,clubs));
  const totals=profiles.reduce((n,t)=>{
    n.players+=t.roster.length;
    n.bench+=t.roster.filter(row=>row[3]==='B').length;
    n.missing+=t.roster.filter(row=>!clubs[row[4]]?.roles[row[2]]?.against).length;
    n.scenarios+=t.scenarios.length;
    n.single+=new Set(t.scenarios.filter(s=>s[0].length===1&&s[1].length===1)
      .map(s=>s[0][0]+'/'+s[1][0])).size;
    return n;
  },{profiles:profiles.length,players:0,bench:0,missing:0,scenarios:0,single:0});
  return {day:group.day,kickoff:group.kickoff,at:data.at,totals,clubs,profiles};
}
// A reviewed ID alone used to allow the generic draft to be published. The
// daily CLI now requires the editor's explanation even for unchanged teams.
function checkCoverage(group,editor){
  const entries=Array.isArray(editor?.changes)?editor.changes:[];
  const missing=group.teams.map(t=>t.participant.id).filter(id=>!entries.some(e=>
    e?.id===id&&e.reason?.trim?.()&&e.risk?.trim?.()&&Array.isArray(e.sources)&&e.sources.length));
  if(missing.length)throw Error('missing_matchup_reports_'+missing.join('_'));
}
module.exports={matchups,profile,checkCoverage};
