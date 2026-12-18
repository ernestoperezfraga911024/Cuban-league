'use strict';
// No access to the private director. All 19 decisions use one public snapshot.
const fs=require('node:fs');
const {readSources,catalog,gameModel}=require('./director-report.cjs');
const {sports}=require('../director/league.mjs');
const {upcoming}=require('../director/round.mjs');
const {prepare,analyze}=require('../director/core.mjs');
const {activeBans}=require('../director/suspensions.mjs');
const {review,brief,details,resolve}=require('./director-review.cjs');
const {readFeed}=require('../director/evidence.mjs');
const {refresh}=require('./director-evidence.cjs');
const {signature,decision,validSource,decisionBasis,readReviews}=require('../director/daily.mjs');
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
function compose({teams,...timing},entries){
  check(Array.isArray(entries)&&entries.length===19&&teams.length===19,'require_19');
  const reports=teams.map(({result:r,participant:{id}})=>{
    const e=entries.find(x=>x?.id===id);
    check(e&&['captain,exclude,id,reason,risk,sources','captain,exclude,id,include,reason,risk,sources']
      .includes(Object.keys(e).sort().join(',')),'fields_'+id);
    const {reason,risk,sources,exclude,captain,include}=e;
    check([reason,risk].every(t=>typeof t==='string'&&t.trim().length>=12&&t.length<=420&&!/[<>]/.test(t)),'text_'+id);
    check(Array.isArray(sources)&&sources.length<=3&&sources.every(validSource),'sources_'+id);
    check(sources.length||(!exclude?.length&&captain===null),'evidence_'+id);
    decision(r,e);
    return {id,reason,risk,sources,exclude,captain,...(include?{include}:{}),signature:signature(r)};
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
    const entry=batch.reports.find(e=>e.id===id);
    return {...frozen,info,model,pick,basis:decisionBasis(r,entry)};
  });
  return batch;
}
async function main([action,file,editor,output,researchFile]){
  if(action==='prepare'&&file){
    const data=await readSources();
    const packet=await sports(window.CUBAN_LEAGUE_SUPABASE,AbortSignal.timeout(30000));
    const past=packet.calendar.filter(c=>Date.parse(c.kickoff)<=data.at);
    const records=past.length?await readPublished(window.CUBAN_LEAGUE_SUPABASE,AbortSignal.timeout(30000),past.sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff)).slice(0,5)):[];
    const payload={data,packet,records};
    const group=league(payload,Date.now());
    // Context only. A prior review never becomes an input to the points model.
    const prior=await readReviews(window.CUBAN_LEAGUE_SUPABASE,AbortSignal.timeout(10000));
    if(prior.dailyError)payload.previousUnavailable=true;
    else if(prior.daily?.day===group.day&&Date.parse(prior.daily.kickoff)===Date.parse(group.kickoff)&&
      Date.parse(prior.daily.created_at)<=data.at)payload.previous=prior.daily;
    let feed=await readFeed(undefined,data.at);
    if(!feed||data.at-feed.at>24*3600000||data.past.some(g=>Date.parse(g.kickoff_at)>feed.at)){
      // Repair a missed refresh once, never once per roster.
      feed=await refresh(window.CUBAN_LEAGUE_SUPABASE,data.at).catch(()=>feed);
    }
    payload.feed=feed;
    const report=brief(review(group,payload));
    fs.writeFileSync(file,JSON.stringify(payload),{mode:0o600,flag:'wx'});
    console.log(JSON.stringify(report));
  }else if(action==='resync'&&file&&editor){
    // Keep the initial snapshot and evidence intact. Recompute the 19 choices
    // with the actual public forecasts and health, never a local preview.
    const initial=JSON.parse(fs.readFileSync(file,'utf8'));
    const first=league(initial,Date.now());
    check(!initial.focusStart,'use_initial_snapshot');
    const data=await readSources();
    const payload={...initial,data,focusStart:{
      token:review(first,initial).token,at:initial.data.at,
      published:Object.fromEntries(initial.data.forecasts.map(f=>[f.team,f.published_at]))
    }};
    const group=league(payload,Date.now());
    check(group.day===first.day&&group.kickoff===first.kickoff&&group.market_at===first.market_at,
      'reprepare_changed_round_or_market');
    const report=brief(review(group,payload));
    fs.writeFileSync(editor,JSON.stringify(payload),{mode:0o600,flag:'wx'});
    console.log(JSON.stringify(report));
  }else if(action==='matchups'&&file){
    const snapshot=JSON.parse(fs.readFileSync(file,'utf8'));
    const {matchups}=require('./director-matchups.cjs');
    console.log(JSON.stringify(matchups(league(snapshot,Date.now()),snapshot)));
  }else if(action==='detail'&&file&&editor){
    const snapshot=JSON.parse(fs.readFileSync(file,'utf8'));
    const batch=review(league(snapshot,Date.now()),snapshot);
    console.log(JSON.stringify(editor.split(',').map(id=>details(batch,Number(id)))));
  }else if(action==='finish'&&file&&editor&&output){
    const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
    const snapshot=read(file);
    const group=league(snapshot,Date.now());
    const reviewed=review(group,snapshot);
    const research=researchFile?read(researchFile):null;
    const decisions=read(editor);
    require('./director-matchups.cjs').checkCoverage(group,decisions);
    const entries=resolve(reviewed,decisions,research);
    const named=entries.filter(e=>e.include);
    if(named.length||research?.focus?.clubs?.length){
      const focus=research?.focus;
      check(focus?.summary&&Array.isArray(focus.clubs)&&read(focus.summary).token===reviewed.token,'require_focus');
      const {contrast}=require('./director-focus.cjs');
      const compared=contrast(snapshot,focus.summary,focus.clubs,named,league);
      for(const e of named){
        const affected=compared.changes.some(x=>x.id===e.id&&[...e.include,...e.exclude].includes(x.player));
        check(affected&&compared.plans.find(x=>x.id===e.id)?.choice,'unverified_swap_'+e.id);
      }
    }
    const batch=publication(group,entries,snapshot.data);
    const json=Buffer.from(JSON.stringify(batch)).toString('base64');
    const sql="select private.save_director_daily(convert_from(decode('"+json+"','base64'),'UTF8')::jsonb) as published;";
    fs.writeFileSync(output,sql,{mode:0o600,flag:'wx'});
    console.log(JSON.stringify({day:batch.day,coverage:batch.reports.length,history:batch.history.length,
      individual:reviewed.individual.length,changes:batch.reports.filter(e=>e.captain||e.exclude.length).map(e=>e.id)}));
  }else throw Error('prepare SNAPSHOT | resync INITIAL FRESH | matchups SNAPSHOT | detail SNAPSHOT 1,2 | finish SNAPSHOT DECISIONS OUTPUT_SQL RESEARCH');
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={league,compose,publication};
