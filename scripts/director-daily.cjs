'use strict';
// No access to the private director. All 19 decisions use one public snapshot.
const fs=require('node:fs');
const {readSources,catalog,gameModel}=require('./director-report.cjs');
const {sports}=require('../director/league.mjs');
const {upcoming}=require('../director/round.mjs');
const {prepare,analyze}=require('../director/core.mjs');
const {activeBans}=require('../director/suspensions.mjs');
const {simulate}=require('../director/simulate.mjs');
const {signature,decision,validSource}=require('../director/daily.mjs');
const {freeze}=require('./director-challenge.cjs');
const {recordsFor,readPublished}=require('../director/history.mjs');
const {participants}=require('../data.json');
function check(ok,error){if(!ok)throw Error(error);}
function league({data,packet,records=[]},now){
  const {market,forecasts,health,past,rows,bans}=data;
  const round=upcoming(forecasts,now,packet.calendar);
  check(round&&packet.calendar.some(c=>c.day===round.day&&Date.parse(c.kickoff)===round.start),'no_confirmed_round');
  check(now-data.at<2*3600000&&data.at<=now+300000&&market.season==='2026-27'&&
    Date.parse(market.capturedAt)>now-86400000&&Date.parse(market.capturedAt)<=now+300000,'stale_capture');
  check(round.clubs.size===20&&[...round.clubs.values()].every(c=>c.odds.size>=11),'forecast_coverage');
  const confirmed=activeBans(bans,round.day,now);
  check(confirmed&&now-Date.parse(confirmed.at)<86400000&&!confirmed.unmatched.length,'suspension_coverage');
  const model=gameModel(rows);
  const teams=Array.from({length:19},(_,i)=>{
    const participant=participants.find(p=>p.id===i+1);
    check(participant&&participant.active!==false,'missing_participant');
    const result=analyze(prepare({market,round,model,catalog,health:[...health,...confirmed.rows],past,rows,now,
      scoring:packet.scoring,calendar:packet.calendar,includeReference:round.day<=21,participant:i?participant:undefined}));
    check(result.scoredAt&&result.own.length,'missing_squad_'+participant.id);
    const recent=recordsFor({id:i+1,records,model,past,scoring:packet.scoring,calendar:packet.calendar,now}).filter(r=>r.recent);
    return {participant,result,recent};
  });
  return {day:round.day,kickoff:new Date(round.start).toISOString(),market_at:market.capturedAt,teams};
}
function summary({teams,...timing}){
  return {...timing,teams:teams.map(({participant:{id,name},result:r,recent})=>{
    const plan=r.xi||r.draft;
    return {id,name,recent:recent.map(({day,starts,seen,extra,total,delta,misses})=>({day,starts,seen,extra,total,delta,misses})),formation:plan?.formation,gaps:r.draft?.gaps,captain:plan?.captain?.id,xi:plan?.lineup.map(p=>p.id),
      risks:simulate(r).map(({p,win,low})=>({id:p.id,best:+win.toFixed(3),zeroOrLess:+low.toFixed(3)})),
      squad:r.own.map(p=>({id:p.id,name:p.name,club:p.team,position:p.position,opponent:p.rival,home:p.fixture?.home,
        status:p.status,probability:p.probability,unlistedBy:p.unlistedBy||undefined,starts:[p.starts,p.games],
        points:+p.base.toFixed(2),bonus:+p.extra.toFixed(2),eligible:p.eligible,mult:p.mult}))};
  })};
}
function compose({teams,...timing},entries){
  check(Array.isArray(entries)&&entries.length===19&&teams.length===19,'require_19');
  const reports=teams.map(({result:r,participant:{id}})=>{
    const e=entries.find(x=>x?.id===id);
    check(e&&Object.keys(e).sort().join(',')==='captain,exclude,id,reason,risk,sources','fields_'+id);
    const {reason,risk,sources,exclude,captain}=e;
    check([reason,risk].every(t=>typeof t==='string'&&t.trim().length>=12&&t.length<=420&&!/[<>]/.test(t)),'text_'+id);
    check(Array.isArray(sources)&&sources.length<=3&&sources.every(validSource),'sources_'+id);
    check(sources.length||(!exclude?.length&&captain===null),'evidence_'+id);
    decision(r,e);
    return {id,reason,risk,sources,exclude,captain,signature:signature(r)};
  });
  check(new Set(reports.map(e=>e.reason)).size===19,'duplicate_analysis');
  return {...timing,reports};
}
// Package the very same baseline, AI choice and historical control. No new model call.
function publication({teams,...timing},entries,data){
  const batch=compose({teams,...timing},entries);
  const plans=freeze(teams[0].result,data.market,data.rows);
  const pack=r=>{
    const line=r.xi||r.draft;
    return [line?.captain?.id??null,...(line?.lineup||[]).map(p=>p.id)];
  };
  batch.history=teams.map(({result:r,participant:{id}})=>{
    const frozen=plans.find(t=>t.id===id);
    const model=pack(r),pick=pack(decision(r,batch.reports.find(e=>e.id===id)));
    check(frozen&&(!r.xi||JSON.stringify(model)===JSON.stringify(frozen.plans.balanced)),'inconsistent_team_'+id);
    const info=Object.fromEntries(r.own.filter(p=>p.person).map(p=>[p.id,[p.person.id,p.probability]]));
    return {...frozen,info,model,pick};
  });
  return batch;
}
async function main([action,file,editor,output]){
  if(action==='prepare'&&file){
    const data=await readSources();
    const packet=await sports(window.CUBAN_LEAGUE_SUPABASE,AbortSignal.timeout(30000));
    const past=packet.calendar.filter(c=>Date.parse(c.kickoff)<=data.at);
    const records=past.length?await readPublished(window.CUBAN_LEAGUE_SUPABASE,AbortSignal.timeout(30000),past.sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff)).slice(0,5)):[];
    const payload={data,packet,records};
    const report=summary(league(payload,Date.now()));
    fs.writeFileSync(file,JSON.stringify(payload),{mode:0o600,flag:'wx'});
    console.log(JSON.stringify(report));
  }else if(action==='finish'&&file&&editor&&output){
    const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
    const snapshot=read(file);
    const batch=publication(league(snapshot,Date.now()),read(editor),snapshot.data);
    const json=Buffer.from(JSON.stringify(batch)).toString('base64');
    const sql="select private.save_director_daily(convert_from(decode('"+json+"','base64'),'UTF8')::jsonb) as published;";
    fs.writeFileSync(output,sql,{mode:0o600,flag:'wx'});
    console.log(JSON.stringify({day:batch.day,coverage:batch.reports.length,history:batch.history.length,changes:batch.reports.filter(e=>e.captain||e.exclude.length).map(e=>e.id)}));
  }else throw Error('prepare SNAPSHOT | finish SNAPSHOT DECISIONS OUTPUT_SQL');
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={league,summary,compose,publication};
