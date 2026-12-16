'use strict';
// Node 22.13+. Read only. Private input and generated SQL stay outside the repo.
const fs=require('node:fs'),{execFileSync}=require('node:child_process');
const {prepare,analyze}=require('../director/core.mjs');
const {simulate,trials}=require('../director/simulate.mjs');
const {upcoming}=require('../director/round.mjs');
const {snapshot,selectXI,assess}=require('../director/brief.mjs');
const {hour,venueContext,matchup}=require('../director/advice.mjs');
const {build}=require('../player-points.js');
const {readBans,activeBans}=require('../director/suspensions.mjs');
const raw=require('../catalog/players.json');
const people=raw.players.map(p=>({id:p.id,clubId:p.club_id,misterId:p.mister_id}));
const catalog={players:people,clubsById:new Map(raw.clubs.map(c=>[c.id,c])),playersById:new Map(people.map(p=>[p.id,p]))};
function check(ok,reason){if(!ok)throw Error(reason);}
// Same base points as leagueNoBonusCaptainAdjustment. Comparisons in tests.
function captainAdjustment(p){
  const read=x=>x==null||x===''||typeof x==='boolean'?NaN:Number(String(x).replace(',','.'));
  const stored=read(p.displayed_points),m=read(p.captain_multiplier);
  if(!Number.isFinite(stored)||![1,1.5,2,3].includes(m))return null;
  if(m===1)return 0;
  const n=Math.abs(stored-Math.round(stored))<=.0051?Math.round(stored):stored;
  const base=Math.round(n/m);
  if(Number.isInteger(n)?Math.round(base*m)!==n:Math.abs(base*m-n)>.000001)return null;
  return n-base;
}
function gameModel(rows){
  return build({rows,catalog,participants:require('../data.json').participants,captainAdjustment,
    isEmpty:p=>p.player_id?.startsWith('empty-slot-')||p.player_name?.trim().toLowerCase()==='posición vacía'});
}
async function readSources(){
  global.window={};require('../supabase-config.js');
  const config=window.CUBAN_LEAGUE_SUPABASE;
  async function get(table,select,filters={}){
    const url=new URL(config.url+'/rest/v1/'+table);
    url.search=new URLSearchParams({select,...filters});
    const r=await fetch(url,{headers:{apikey:config.publishableKey},cache:'no-store',signal:AbortSignal.timeout(35000)});
    check(r.ok,table+'_'+r.status);
    const data=await r.json();check(Array.isArray(data),table+'_invalid');return data;
  }
  const [rows,[market],forecasts,health,past,bans]=await Promise.all([
    get('matchday_stats','participant_name,matchday,points,negative_balance_no_score,has_postponed_matches,lineup,updated_at',
      {season:'eq.2026/27',published:'eq.true',order:'matchday.asc,participant_name.asc'}),
    get('mister_market_public','payload',{league_id:'eq.649733',season:'eq.2026-27',limit:1}),
    get('forecast_season_public','team,status,matchday:payload->matchday,home:payload->>home,away:payload->>away,season:payload->>season,kickoff_at:payload->>kickoff_at,players:payload->players,candidates:payload->candidates',{limit:20}),
    get('forecast_health_public','team,player_id,matchday:payload->matchday,season:payload->>season,status:payload->>status'),
    get('forecast_history_public','matchday,team,home,away,kickoff_at,status,official_starters',
      {season:'eq.2026-27',status:'eq.evaluated',order:'kickoff_at.desc',limit:120}),readBans()
  ]);
  check(market?.payload.season==='2026-27'&&rows.length,'no_market_or_points');
  return {rows,market:market.payload,forecasts,health,past,bans,at:Date.now()};
}
function windowOpen({kickoff,stage},now){
  const until=Date.parse(kickoff)-now;
  return [48,25,1].includes(stage)&&until<=stage*hour&&until>({48:25,25:24,1:0})[stage]*hour;
}
function calculate(data,packet,now){
  const {rows,market,forecasts,health,past}=data;
  const round=upcoming(forecasts,now,[packet]);
  check(round?.day===packet.day&&round.start===Date.parse(packet.kickoff),'calendar_mismatch');
  check(Date.parse(market.capturedAt)===Date.parse(packet.marketAt),'market_changed');
  const model=gameModel(rows);
  const result=analyze(prepare({market,model,catalog,round,health:[...health,...(activeBans(data.bans,round.day,now)?.rows||[])],past,rows,now,scoring:packet.scoring,calendar:packet.calendar,
    includeReference:packet.stage===1&&round.day>=17&&round.day<=21}));
  check(result.capturedAt>now-24*hour&&result.capturedAt<=now+300000,'stale_market');
  const allowed=new Set(Array.isArray(packet.allowed)?packet.allowed:[]);
  const venues=venueContext(packet,now);
  const deals=packet.stage!==1&&now<round.cutoff?result.deals.filter(p=>allowed.has(p.id)&&p.gain>=1&&
    p.scores.length>=2&&p.probability!==null&&p.chance>=.7&&!['injured','doubt','suspended'].includes(p.status)):[];
  const risks=simulate(result).map(({p,win,high,low})=>({id:p.id,bestExtra:+win.toFixed(3),
    above15:+high.toFixed(3),atMostZero:+low.toFixed(3),unused:+p.scenarios.unused.toFixed(3)}));
  const detail=p=>({id:p.id,name:p.name,role:p.position,club:p.team,opponent:p.rival,home:p.fixture?.home,
    status:p.status,probability:p.probability,starts:[p.starts,p.games],base:+p.base.toFixed(2),scores:p.scores.slice(-5),
    ...(p.parts?{mean:+p.average.toFixed(2),n:p.scores.length,...(p.byRole?
        {byRole:true,...(p.unlistedBy?{unlistedBy:p.unlistedBy}:{}),startEstimate:p.chance,
          sub:+p.scenarios.sub.toFixed(3),unused:+p.scenarios.unused.toFixed(3)}:
        {venueN:p.parts[2].n,vsN:p.parts[3].n}),
      contributions:Object.fromEntries(p.parts.map(a=>[a.key,+(a.value*a.weight/100).toFixed(2)]))}:{}),
    extra:+p.extra.toFixed(2),mult:p.mult,value:p.value,eligible:p.eligible,match:matchup(p,venues)});
  const shortlist=[false,true].flatMap(free=>deals.filter(p=>p.free===free).slice(0,3)).map(p=>({...detail(p),
    cost:p.cost,free:p.free,gain:+p.gain.toFixed(1),replaces:p.replaced?.name}));
  return {result,deals,summary:{day:round.day,stage:packet.stage,marketAt:market.capturedAt,window:windowOpen(packet,now),
    captain:result.xi?.captain?.id,xi:result.xi?.lineup.map(p=>p.id),points:result.xi?.total.toFixed(1),
    scoresAt:result.scoredAt?new Date(result.scoredAt).toISOString():null,
    simulations:risks.length?trials:0,risks,roster:result.own.map(detail),budgetChecked:Array.isArray(packet.allowed),shortlist,
    reviews:(packet.previous||[]).slice(0,5).map(r=>assess(r,model,past,packet.scoring,packet.calendar)).filter(Boolean)}};
}
function compose({result,deals},packet,editor,sha,now){
  check(!packet.done&&windowOpen(packet,now),'closed_or_already_saved');
  check(packet.day===result.round.day&&Date.parse(packet.kickoff)===result.round.start,'calendar_mismatch');
  const model=snapshot(result.xi),pick=snapshot(selectXI(result,editor.exclude,editor.captain));
  const deal=editor.deal??null;
  check(!deal||deals.some(p=>p.id===deal),'unavailable_deal');
  check(Array.isArray(editor.sources)&&editor.sources.length>0&&editor.sources.every(s=>/^https:\/\/[a-z0-9.-]+\//i.test(s)),'sources_required');
  check(['complete','partial'].includes(editor.status)&&typeof editor.reason==='string'&&typeof editor.risk==='string','bad_editor');
  const partial=!result.scoredAt||pick.xi.some(p=>p.chance===null)||packet.stage===25&&!Array.isArray(packet.allowed);
  return {version:'director-v1',day:packet.day,stage:packet.stage,kickoff:packet.kickoff,marketAt:packet.marketAt,sha,
    ...(packet.stage===48&&editor.lesson?{lesson:editor.lesson}:{}),
    model,pick,deal,status:partial?'partial':editor.status,reason:editor.reason,risk:editor.risk,sources:editor.sources};
}
async function main(){
  const [mode,file,cache,editorPath]=process.argv.slice(2);
  check(['preview','prepare','finish'].includes(mode)&&file,'expected preview|prepare|finish packet.json [cache.json] [editor.json]');
  const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
  const packet=read(file);
  if(mode!=='preview')check(windowOpen(packet,Date.now())&&!packet.done,'closed_or_already_saved');
  const data=mode==='finish'?read(cache):await readSources();
  check(Math.abs(Date.now()-data.at)<15*60000,'refresh_input');
  const computed=calculate(data,packet,Date.now());
  if(mode==='finish'){
    const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:__dirname,encoding:'utf8'}).trim();
    const report=compose(computed,packet,read(editorPath),sha,Date.now());
    if(packet.stage===1){
      // One receipt. Keep the challenge out of the AI summary and private report.
      try{report.challenge=require('./director-challenge.cjs').freeze(computed.result,data.market,data.rows);}
      catch{report.challenge=[];} // Keep the private receipt and flag zero coverage.
    }
    const payload=Buffer.from(JSON.stringify(report)).toString('base64');
    console.log("select private.save_director(convert_from(decode('"+payload+"','base64'),'UTF8')::jsonb) as receipt;");
  }else{
    if(mode==='prepare')fs.writeFileSync(cache,JSON.stringify(data),{flag:'wx',mode:0o600});
    console.log(JSON.stringify(computed.summary));
  }
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={compose,calculate,windowOpen,captainAdjustment,gameModel,readSources,catalog};
