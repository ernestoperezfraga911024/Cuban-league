'use strict';
// A separate job, never a side effect of a transfer-market or points run.
const {fail, MarketError}=require('./core.cjs');
const {readFixtures, officialDates}=require('./matchday-fixtures.cjs');
const {readMatchday}=require('./matchday-reader.cjs');
const {normalizeMatchday}=require('./matchday-normalize.cjs');
const {scopedGames,provisionalSnapshot}=require('./matchday-hour.cjs');
const miami = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});
const localDate=at=>miami.format(new Date(at));
const dayMs=86400000;
function plan(target,games,at,test=false){
  const {day,phase,played,confirmedOn}=target;
  if(!Number.isInteger(day)||!officialDates[day]||games.length!==10 ||
    new Set(games.flatMap(g=>[g.home,g.away])).size!==20)fail('incomplete_round');
  // Keep the original contract during rollout and on the historical pilots.
  const timed=!test&&Array.isArray(target.eligible);
  if(timed)games=scopedGames(games,target.eligible);
  const allowed=timed?['finished','scheduled','postponed','live','cooling']:['finished','scheduled','postponed'];
  const completed=games.filter(g=>g.status==='finished');
  if(completed.length<played || games.some(g=>!allowed.includes(g.status)
    || (['finished','live','cooling'].includes(g.status)&&(!g.kickoff || Date.parse(g.kickoff)>Date.parse(at)))
    || (g.status==='scheduled'&&g.kickoff&&(timed?Date.parse(g.kickoff)<=Date.parse(at):localDate(g.kickoff)<=localDate(at)))))return {day,games,phase:'retry'};
  const count=completed.length;
  const offset=(Date.parse(localDate(at))-Date.parse(officialDates[day]))/dayMs;
  const future=games.some(g=>g.status==='scheduled'&&g.kickoff&&Date.parse(localDate(g.kickoff))>Date.parse(officialDates[day])+3*dayMs);
  const phaseNow=count===10 ? 'verifying' : count===0 ? 'waiting' :
    offset < -4 ? 'advanced' : (offset>3 || future || games.some(g=>g.status==='postponed'))?'postponed':'playing';
  // Only a fresh run on the following Miami date can prepare a final capture.
  const final=count===10 && (test || (confirmedOn && confirmedOn<localDate(at) &&
    completed.every(g=>localDate(g.kickoff)<localDate(at))));
  const review=timed&&target.review===true&&count>0;
  return {day,games,phase:phaseNow,final:!!final,read:!!(test||final||review||count>played||(count&&phase!==phaseNow))};
}

async function runMatchday({request,mode,dispatchId,fixtures=readFixtures,read=readMatchday,normalize=normalizeMatchday,launch}){
  if(!/^matchday-[0-9a-f-]{36}$/.test(dispatchId)||!['test','sync'].includes(mode))fail('bad_matchday_dispatch');
  const matchJob=dispatchId.slice(9);
  const state=await request('begin',{matchJob,mode});
  if(state.skipped)return {skipped:true};
  let browser,day=null;
  try{
    if(!state.targets?.length||state.targets.length>22||state.test!==(mode==='test')||!Number.isFinite(Date.parse(state.at)))
      fail('matchday_plan_rejected');
    const reports=[];
    // The daily inventory uses the public calendar only, up to two pages at once.
    for(let i=0;i<state.targets.length;i+=2){
      reports.push(...await Promise.all(state.targets.slice(i,i+2).map(async t=>{
        try{return plan(t,await fixtures(t.day),state.at,state.test);}
        catch(e){if(state.test)fail('matchday_calendar_failed');return {day:t.day,phase:'retry'};}
      })));
    }
    const task=reports.find(r=>r.read);
    if(state.test&&!task)fail('matchday_pilot_unavailable');
    let capture=null;
    if(task){
      day=task.day;
      const launcher=launch||(()=>require('playwright').chromium.launch({headless:true}));
      browser=await launcher();
      const context=await browser.newContext({storageState:state.storageState,locale:'es-ES',timezoneId:'America/New_York',viewport:{width:1280,height:900}});
      delete state.storageState;
      const includeActions=task.final&&!state.test;
      const {eligible}=state.targets.find(t=>t.day===day);
      const timedAdvance=!state.test&&!task.final&&Array.isArray(eligible);
      const {actionDetails,...payload}=await read(await context.newPage(),{matchday:task.day,includeActions,
        ...(timedAdvance?{provisionalGames:task.games}:{})});
      if(task.final&&(!payload.officialXi||payload.provisional))fail('matchday_not_final');
      const catalog=normalize===normalizeMatchday?await require('./catalog-sync.cjs').liveCatalog():null;
      capture=await normalize(payload,{catalog,matchday:task.day,managers:state.managers,provisional:!task.final});
      if(timedAdvance){
        capture=provisionalSnapshot(capture,payload,task.games);
      }
      if(!Object.keys(capture.playerGoals.players).length)fail('matchday_no_played_slots');
      // Discard a mixed snapshot if another fixture started or finished during capture.
      const after=await fixtures(task.day);
      if(JSON.stringify(!state.test&&Array.isArray(eligible)?scopedGames(after,eligible):after)!==JSON.stringify(task.games))fail('matchday_fixtures_changed');
      // Keep optional details outside the official capture and its double-read digest.
      if(includeActions&&actionDetails&&Object.keys(actionDetails).length)task.actionDetails=actionDetails;
    }
    const result=await request('finish',{matchJob,reports,day:task?.day??null,capture});
    console.log(JSON.stringify({phase:'matchday',checked:reports.length,read:!!task,aiCalls:0}));
    return result;
  }catch(e){
    const code=e instanceof MarketError?e.code:'matchday_worker_failed';
    try{await request('fail',{matchJob,code,day});}catch{}
    fail(code);
  }finally{if(browser)await browser.close().catch(()=>{});}
}
module.exports={plan,runMatchday};
