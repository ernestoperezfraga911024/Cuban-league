'use strict';
// Read-only comparison. Targeted publication is separate in director-refresh.
const fs=require('node:fs'),path=require('node:path');
const {isDeepStrictEqual:same}=require('node:util');
const {ReadSession}=require('./forecast/read-session.cjs');
const {TeamCollector}=require('./forecast/collect-team.cjs');
const {evidenceStore}=require('./forecast/evidence-store.cjs');
const {inspectReview}=require('./forecast/inspect-review.cjs');
const {identityReference}=require('./forecast/identity-reference.cjs');
const {observedShape}=require('./forecast/dynamic-formation.cjs');
const {reviewPreflight}=require('./forecast/review-preflight.cjs');
const {compile,fixtureOf}=require('./forecast/editorial-producer.cjs');
const {literal}=require('./forecast/season-gateway.cjs');
const {forecastSignals}=require('../director/round.mjs');
const {decision}=require('../director/daily.mjs');
const {compare}=require('../director/lineups.mjs');
const {context}=require('../director/staff.mjs');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const save=(f,v)=>fs.writeFileSync(f,JSON.stringify(v),{flag:'wx',mode:0o600});
const print=x=>console.log(typeof x==='string'?x:JSON.stringify(x));
function check(ok,message){if(!ok)throw Error(message);}
const valid=t=>typeof t==='string'&&/^[a-z0-9-]+$/.test(t);
const sources=['futbolfantasy','jornadaperfecta','comuniate'];
function plan(summary,requested){
  const teams=[...new Set(requested)];
  check(teams.length&&teams.every(t=>valid(t)&&Object.hasOwn(summary.clubs,t))&&
    Number.isInteger(summary.day)&&Date.parse(summary.kickoff)>Date.now(),'invalid_focus');
  return `select t.team, to_jsonb(f)-'checks' as fixture,t.source_urls->>'comuniate' as comuniate_team_url,
    p.published_at, (select jsonb_build_object('url',s->>'url','fixture_key',f.key,'team',t.team)
      from jsonb_array_elements(p.payload->'sources') s where s->>'id'='predicted11'
      and s->>'status' in ('read','pending') limit 1) as predicted11_locator,
    (select jsonb_agg(jsonb_build_object('id',r.id,'team',r.team,'name',r.name) order by r.id)
      from forecast_league.roster r where r.team=t.team) as roster
    from forecast_league.teams t join forecast_season.drafts d using(team)
    join public.forecast_season_public p using(team)
    join forecast_season.fixtures f on f.key=p.payload->>'fixture_key' and t.team in(f.home,f.away)
    where t.team in (${teams.map(literal).join(',')}) and not d.paused and p.status='published'
      and f.season='2026-27' and f.matchday=${summary.day} and f.kickoff_at>now()
      and (select mode from forecast_season.control)='automatic'
      and now()<${literal(summary.kickoff)}::timestamptz
      and extract(isodow from now() at time zone 'America/New_York') between 2 and 5
      and f.kickoff_at>=${literal(summary.kickoff)}::timestamptz
    order by t.team;`;
}
function draft(request){
  const {packet:p,roster}=request,fixture=p.expected_fixture;
  const index=inspectReview(request);
  check(!index.errors.some(e=>e.kind==='inspection_error'),'body_changed');
  const evidence={},names=new Set();
  for(const id of sources){
    const body=id==='comuniate'?'comuniate_team':id;
    const pairs=index.sources.find(s=>s.source===body)?.alternative_pairs;
    check(p.docs[id]&&pairs&&p.observations[id]?.length===11,'missing_'+id);
    check(!pairs.some(a=>a.probability_ambiguous),'conflicting_probabilities');
    const alternatives=pairs.map(({alternative:name,probability})=>({name,probability}));
    evidence[id]={season:fixture.season,observed_fixture:fixtureOf(fixture),fixture_sha256:p.docs[id].sha256,
      lineup_sha256:p.docs[body].sha256,forecast:true,alternatives_complete:true,alternatives};
    for(const player of [...p.observations[id],...alternatives])names.add(player.name);
  }
  for(const b of index.ballots)if(b.status==='complete_unvalidated')b.names.forEach(n=>names.add(n));
  const refs=identityReference(p.team,roster,[...names]);
  const identities=Object.create(null);
  for(const name of names){
    const ids=new Set(refs.candidates.filter(c=>c.observed_name===name).map(c=>c.id));
    if(ids.size===1)identities[name]=[...ids][0];
  }
  const predicted11=p.docs.p11match&&p.rankings.length?
    {fixture_verified:true,fixture_sha256:p.docs.p11match.sha256,season:fixture.season,observed_fixture:fixtureOf(fixture)}:
    {fixture_verified:false,reason:''};
  return {fixture,identities,sources:evidence,predicted11,verified:false,
    pending:[...names].filter(n=>!identities[n])};
}
async function collect(summary,rows,dir){
  const start=Date.now(),end=Math.min(start+7200000,Date.parse(summary.kickoff));
  const window={notBefore:new Date(start).toISOString(),expiresAt:new Date(end).toISOString()};
  check(rows.length&&new Set(rows.map(r=>r.team)).size===rows.length,'duplicate_or_empty');
  const reader=new ReadSession({runKey:'director-'+summary.token,...window});
  const collector=new TeamCollector(reader,evidenceStore(dir));
  for(const item of rows){
    const {team,fixture,roster,published_at}=item;
    check(valid(team)&&Object.hasOwn(summary.clubs,team)&&fixture.season==='2026-27'&&
      fixture.matchday===summary.day&&[fixture.home,fixture.away].includes(team)&&
      Date.parse(fixture.kickoff_at)>=Date.parse(summary.kickoff)&&Date.parse(published_at)<=start+300000,'wrong_fixture');
    const file=path.join(dir,team);
    check(!fs.existsSync(file+'.json'),'already_read');
    const packet=await collector.collect(item);
    const request={token:summary.token,packet,roster,window,published_at};
    save(file+'.json',request);
    try{
      const review=draft(request);
      save(file+'.review.json',review);
      print({team,pending:review.pending,p11:packet.predictions.map(p=>p.status),errors:packet.errors});
    }catch(e){print({team,issue:e.message,errors:packet.errors});}
  }
  print(reader.metrics);
}
function build(request,review){
  const {packet:p,roster,window}=request;
  check(review.verified===true&&same(p.expected_fixture,review.fixture)&&Date.now()<Date.parse(window.expiresAt),'verify_fixture_first');
  const fresh=draft(request);
  check(same(review.sources,fresh.sources)&&(!fresh.predicted11.fixture_verified||same(review.predicted11,fresh.predicted11)),'observation_changed');
  const resolve=n=>review.identities[n];
  if(!review.selection){
    for(const id of sources){
      const draw=observedShape(p,id,p.observations[id].map(x=>resolve(x.name)),resolve);
      if(!draw)continue;
      review.selection={formation:draw.formation,layout:draw.layout,players:draw.ids.map(id=>({id}))};
      break;
    }
  }
  const issues=reviewPreflight(p,review,roster);
  check(!issues.length,JSON.stringify(issues));
  return compile(p,review,roster,{...window,observedAt:new Date().toISOString()});
}
function validateSQL({payload},published){
  return `select forecast_season.build_team(${literal(payload)}::jsonb,interval '2 hours') as projection
    from public.forecast_season_public p join forecast_season.drafts d using(team)
    where p.team=${literal(payload.team)} and p.status='published' and not d.paused
      and p.published_at=${literal(published)}::timestamptz and p.payload->>'fixture_key'=${literal(payload.fixture_key)}
      and now()<${literal(payload.kickoff_at)}::timestamptz;`;
}
function movement(before,after){
  if(before==null||after==null)return 'sin comparación';
  return after===before?'igual':after>before?'sube':'baja';
}
function verify({payload:b},projection){
  const {players,candidates,formation}=b.proposal;
  check(projection?.team===b.team&&projection.fixture_key===b.fixture_key&&projection.formation===formation&&
    same(projection.players.map(p=>p.id),players.map(p=>p.id))&&forecastSignals(projection).sourceCount>=3,'invalid_projection');
  const all=[...projection.players,...projection.candidates];
  check(all.length===players.length+candidates.length&&[...players,...candidates].every(p=>
    all.some(q=>q.id===p.id&&q.probability===p.probability&&q.alternative?.id===p.alternative?.id)),'different_scores');
}
function summarize(r,pool,entry){
  if(!r.xi)return null;
  const applied=entry?decision(r,entry):r;
  const row=compare(applied,pool,entry?.exclude).plans[0];
  check(row,'missing_simulation');
  const {lineup,captain,formation,total}=applied.xi;
  return {formation,captain:captain.name,xi:lineup.map(p=>p.name),formula:+total.toFixed(2),
    mean:+row.mean.toFixed(2),low:Math.round(row.low*100),high:Math.round(row.high*100),missing:Math.round(row.missing*100)};
}
// After a resync, reuse evidence only for the same capture and match. A
// changed public row must match the validated projection, including reserves.
function currentFocus(snapshot,summary,req,row,projection){
  if(!row||req.packet.team!==row.team||row.status!=='published'||
    row.matchday!==summary.day||row.season!==projection.season||
    row.home!==projection.home||row.away!==projection.away||
    Date.parse(row.kickoff_at)!==Date.parse(projection.kickoff_at))return false;
  const origin=req.token===summary.token?null:snapshot.focusStart;
  const start=origin?.at??snapshot.data.at;
  if(req.token!==(origin?.token??summary.token)||!(Date.parse(req.window.notBefore)>=start))return false;
  const before=Date.parse(req.published_at),after=Date.parse(row.published_at);
  if(origin&&Date.parse(origin.published[row.team])!==before)return false;
  return after===before||!!origin&&after>before&&same(row.players,projection.players)&&same(row.candidates,projection.candidates);
}
// During daily CLI startup the caller is still loading. Pass its league
// function directly instead of importing the partially initialized module.
function contrast(snapshot,record,clubs,trials,league){
  const group=league(snapshot,Date.now()),updates=new Map(),movementRows=[];
  const dir=path.dirname(record),summary=read(record);
  for(const team of new Set(clubs)){
    check(valid(team),'invalid_team');
    const file=path.join(dir,team),req=read(file+'.json'),projection=read(file+'.projection.json');
    const original=snapshot.data.forecasts.find(f=>f.team===team);
    check(group.day===summary.day&&group.kickoff===summary.kickoff&&
      currentFocus(snapshot,summary,req,original,projection),'stale_comparison');
    verify(build(req,read(file+'.review.json')),projection);
    const row={...original,players:projection.players,candidates:projection.candidates};
    updates.set(team,row);
    const after=forecastSignals(row).odds;
    for(const t of group.teams)for(const p of t.result.own.filter(p=>p.team===team&&p.status!=='suspended')){
      const next=after.get(p.person?.id)??null;
      const source=[...row.players,...row.candidates].find(x=>x.id===p.person?.id)?.source_summary||[];
      const votes=source.filter(s=>s.prediction==='starter'||s.votes>0).length;
      movementRows.push({team,id:t.participant.id,player:p.id,name:p.name,before:p.probability,after:next,
        direction:movement(p.probability,next),starter:row.players.some(x=>x.id===p.person?.id),
        votes:[votes,forecastSignals(row).sourceCount],at:projection.evidence_at});
    }
  }
  // Isolated what-if, retaining health, bans, captain eligibility, true vacancies and baseline controls.
  const data={...snapshot.data,forecasts:snapshot.data.forecasts.map(r=>updates.get(r.team)||r)};
  const scenario=league({...snapshot,data},Date.now());
  const pool=context(group.teams[0].result,snapshot.data.forecasts,snapshot.feed,data.at).pool;
  const plans=trials.map(e=>{
    const r=group.teams.find(t=>t.participant.id===e.id)?.result;
    const newer=scenario.teams.find(t=>t.participant.id===e.id)?.result;
    check(r&&newer,'unknown_participant');
    const proposed=e.exclude?.length||e.captain?e:null;
    let alternative=null;
    if(proposed&&newer.xi){
      // Compare the identical named XI, even if the new optimizer changed its baseline.
      const actual=decision(r,e).xi,ids=new Set(actual.lineup.map(x=>x.id));
      const {selectXI}=require('../director/core.mjs');
      try{
        const xi=selectXI({...newer,own:newer.own.filter(p=>ids.has(p.id))},[],actual.captain.id);
        alternative=summarize({...newer,xi},pool);
      }catch{/* New odds can invalidate a captain or a complete XI. */}
    }
    return {id:e.id,base:summarize(r,pool),choice:proposed?summarize(r,pool,e):null,
      refreshed:summarize(newer,pool),refreshedChoice:alternative};
  });
  return {token:summary.token,changes:movementRows,plans};
}
async function main([action,file,arg,extra]){
  if(action==='plan')return print(plan(read(file),arg.split(',')));
  if(action==='collect')return collect(read(file),read(arg),path.dirname(file));
  if(action==='preview'){
    const req=read(file+'.json'),review=read(file+'.review.json'),built=build(req,review);
    const b=built.payload;
    print({club:b.team,formation:b.proposal.formation,comparison:built.layout.comparison,pairs:b.j17_pairs,
      eleven:b.proposal.players.map(p=>[p.name,p.probability,p.alternative?.name]),missing:b.proposal.players.filter(p=>p.unavailable_options).map(p=>p.id)});
    fs.writeFileSync(file+'.sql',validateSQL(built,req.published_at),{mode:0o600});
    return;
  }
  if(action==='compare'&&extra){
    const {clubs,trials}=read(extra);
    return print(contrast(read(file),arg,clubs,trials,require('./director-daily.cjs').league));
  }
  throw Error('plan SUMMARY CLUBS | collect SUMMARY INPUT | preview CLUB_PATH | compare SNAPSHOT SUMMARY TRIALS');
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message,JSON.stringify(e.issues||[]));process.exitCode=1;});
module.exports={plan,movement,verify,build,contrast,summarize,currentFocus};
