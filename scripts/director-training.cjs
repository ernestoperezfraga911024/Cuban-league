'use strict';
// Same pre-match six-factor inputs as project(). No roster, ownership, cash or AI reports.
const {timeline,clubByCode}=require('../director/fixtures.mjs');
const {project}=require('../director/projection.mjs');
const {players:catalog}=require('../catalog/players.json');
const additions=require('./director-identities.json')
  .filter(([,,id])=>!catalog.some(p=>p.mister_id===id))
  .map(([club_id,,mister_id,position])=>({club_id,mister_id,position}));
const season='2026-27';
function manifest(sports,at=Date.now()){
  const {scoring,calendar}=sports;
  const feed=scoring?.actionHistory,completed=feed?.closed||[];
  const latest=feed?.rounds?.at(-1);
  if(!latest||latest.day<17||!(Date.parse(latest.at)<=at)||season!==scoring.season)throw Error('missing_closure');
  const future=calendar.filter(c=>Date.parse(c.kickoff)>at).sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff))[0];
  const games=timeline([],calendar.concat(completed));
  const fixtures=[];
  for(const [key,g] of games)if(g.home&&g.at+10800000<at){
    const team=key.split('/')[0];
    if(g.day>16&&!(g.day===23&&g.at<Date.UTC(2026,11,10))&&!completed.some(c=>c.day===g.day))continue;
    fixtures.push([g.day,team,g.opponent,g.at/1000]);
  }
  fixtures.sort((a,b)=>a[3]-b[3]);
  const codes=Object.fromEntries(Array.from({length:1500},(_,i)=>[clubByCode(i),i]).filter(([s])=>s));
  const roster=catalog.concat(additions).filter(p=>p.mister_id&&scoring.cards[p.mister_id]&&codes[p.club_id])
    .map(p=>({id:p.mister_id,team:p.club_id,position:p.position,chance:1,probability:100}));
  if(new Set(roster.map(x=>x.id)).size!==roster.length)throw Error('ambiguous_identity');
  const blocks=[];
  for(const [day,h,a,t] of fixtures){
    const last=blocks.at(-1);
    if(!last||last.day!==day||t-last.cut>5*86400)blocks.push({day,cut:t,teams:[]});
    blocks.at(-1).teams.push(h,a);
  }
  const run=(day,teams,cut,now)=>{
    const input=roster.map(p=>({...p,fixture:games.get(p.team+'/'+day)}));
    const adjusted={...scoring,at:new Date(Math.min(now,Date.parse(scoring.at))).toISOString()};
    const out=project(input,{market:{season},round:{day,start:cut*1000},scoring:adjusted,now,
      calendar:calendar.concat(completed),skipActions:true});
    if(!out)throw Error('invalid_scores');
    return out.players.filter(p=>p.fixture&&teams.includes(p.team)).map(p=>({mid:p.id,club:p.team,opp:p.fixture.opponent,
      pos:p.position,home:p.fixture.home,base:p.supported?p.base:null,day,cut,at:p.fixture.at/1000,madeAt:now}));
  };
  const past=blocks.flatMap(({day,teams,cut},bi)=>run(day,teams,cut,cut*1000-1).map(p=>({...p,bi})));
  const candidates=future?run(future.day,Object.keys(codes),Date.parse(future.kickoff)/1000,at).filter(p=>p.at>=p.cut):[];
  const cards=Object.fromEntries(roster.map(p=>[p.id,scoring.cards[p.id]]));
  const recent=feed.rounds.filter(r=>r.day>=17).map(r=>[r.day,r.players]);
  return {batch:feed.batch,sha:process.env.GITHUB_SHA,recent,past,candidates,codes,cards,fixtures,day:latest.day,stamp:latest.at,season,at};
}
async function read(){
  global.window={};require('../supabase-config.js');
  return require('../director/league.mjs').sports(window.CUBAN_LEAGUE_SUPABASE,AbortSignal.timeout(30000));
}
async function main(){
  const fs=require('node:fs'),[dest,local]=process.argv.slice(2);
  const sports=local?JSON.parse(fs.readFileSync(local)):await read();
  const feed=sports.scoring.actionHistory,day=feed?.rounds?.at(-1)?.day;
  const target=sports.calendar.filter(c=>Date.parse(c.kickoff)>Date.now()).sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff))[0];
  if(!local&&(!day||day<17||feed.trained===day&&(!target||feed.model))){
    console.log('No new completed round to train');return;
  }
  fs.writeFileSync(dest,JSON.stringify(manifest(sports)),{mode:0o600,flag:'wx'});
}
module.exports={manifest};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
