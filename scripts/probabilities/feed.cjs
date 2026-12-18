'use strict';
const {people,season,hash,prepare,squadSignal,check}=require('./model.cjs');
const {simulate}=require('./simulate.cjs');
const RUNS=100000,MODEL='2026-27.1';
// Set these eight participant IDs in QF bracket order only after the draw.
// An empty bracket is never interpreted as the previous champion.
const quarterFinalIds=[];
const draw=quarterFinalIds.length?{quarters:quarterFinalIds.map(id=>people.findIndex(p=>p.id===id))}:null;
const config={};
require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../../supabase-config.js'),'utf8'),{window:config});
const {url,publishableKey}=config.CUBAN_LEAGUE_SUPABASE;
async function read(table,params){
 const res=await fetch(url+'/rest/v1/'+table+'?'+new URLSearchParams(params),{
  headers:{apikey:publishableKey},signal:AbortSignal.timeout(25000)});
 if(!res.ok)throw Error(table+' HTTP '+res.status);
 const rows=await res.json();
 check(Array.isArray(rows)&&rows.length<1000,'Paginación inesperada');
 return rows;
}
const filters={season:'eq.'+season,published:'eq.true',order:'matchday.asc,participant_name.asc'};
const columns='participant_name,matchday,points,goals,clean_sheets,negative_balance_no_score,has_postponed_matches,updated_at';
const readStats=()=>read('matchday_stats',{...filters,select:columns+',lineup'});
const marketFilter={league_id:'eq.649733',season:'eq.2026-27',limit:'1'};
const historyOf=rows=>rows.map(r=>[r.points,r.goals,r.clean_sheets,r.negative_balance_no_score,r.lineup?.map(p=>[p.player_id,p.displayed_points,p.captain_multiplier,p.is_captain])]);
function snapshot(input){
 return [...input.byDay.keys()].sort((a,b)=>a-b).map(d=>[d,...input.byDay.get(d).map(r=>
  [r.points,r.goals,r.clean_sheets,+r.negative_balance_no_score,+r.has_postponed_matches,r.updated_at])]);
}
function build({rows,market,forecasts,health,now=Date.now(),previous=null,runs=RUNS,draw=null}){
 const input=prepare(rows),{closed,partial,byDay}=input;
 const squad=squadSignal(closed.map(d=>byDay.get(d)),market,forecasts,health,now);
 const revision=hash(snapshot(input)),fingerprint=hash([MODEL,revision,squad,draw,runs]);
 if(previous?.model===MODEL&&previous?.fingerprint===fingerprint)return previous;
 const history=[];
 const reusable=previous?.model===MODEL&&previous.runs===runs?previous.history:[];
 // Reconstruct only complete rounds; never leak today's roster, later XIs or
 // advance fixtures into an earlier projection. Preserve actual stored forecasts.
 for(let i=3;i<closed.length;i++){
  const dates=closed.slice(0,i+1),day=dates.at(-1);
  const key=hash([dates,dates.map(d=>historyOf(byDay.get(d)))]);
  const saved=reusable?.find(h=>h.key===key&&h.day===day);
  if(i<closed.length-1&&saved){history.push(saved);continue;}
  const current=i===closed.length-1;
  const data=current?input:{closed:dates,partial:[],byDay:new Map(dates.map(d=>[d,byDay.get(d)]))};
  const values=simulate(data,{squad:current?squad:null,runs,draw:current?draw:null});
  history.push({day,key,rebuilt:!current,values:values.map(r=>[r.title,r.podium,r.down])});
  if(current)return {model:MODEL,season,revision,fingerprint,closed,partial,runs,generated:new Date(now).toISOString(),
   market:squad?market.capturedAt:null,predicted:squad?.predicted||0,health:squad?.health||0,draw:!!draw,teams:values,history};
 }
}
function validate(p){
 check(p?.season===season&&p.model===MODEL&&p.runs===RUNS&&p.teams.length===people.length&&
  p.teams.every((r,i)=>r.id===people[i].id&&r.title<=r.podium&&r.podium+r.down<=RUNS),'Proyección incompatible');
 for(const h of p.history){
  check(h.values.length===people.length&&h.values.every(row=>row.length===3&&row.every(n=>Number.isInteger(n)&&n>=0&&n<=RUNS)),'Serie inválida');
  [1,3,4].forEach((n,k)=>check(h.values.reduce((a,r)=>a+r[k],0)===n*RUNS,'Totales inválidos'));
 }
 check(p.teams.every((r,i)=>['title','podium','down'].every((k,j)=>r[k]===p.history.at(-1).values[i][j])),'Proyección incoherente');
 return p;
}
async function collect(previous=null){
 // Small freshness check first. Fetch bulky XI and market payloads on changes only.
 if(!draw&&!previous?.draw&&previous?.model===MODEL&&Date.now()-Date.parse(previous.generated)<6*3600000){
  const [stats,m]=await Promise.all([read('matchday_stats',{...filters,select:columns}),
   read('mister_market_public',{...marketFilter,select:'stamp:payload->>capturedAt'})]);
  if(previous.revision===hash(snapshot(prepare(stats)))&&previous.market===m[0]?.stamp)return validate(previous);
 }
 const [rows,m,forecasts,health]=await Promise.all([readStats(),read('mister_market_public',{...marketFilter,select:'payload'}),
  read('forecast_season_public',{select:'team,payload,published_at,status',limit:'20'}),
  read('forecast_health_public',{select:'team,player_id,payload,published_at'})]);
 check(m.length===1&&m[0].payload,'Mercado no disponible');
 const result=build({rows,market:m[0].payload,forecasts,health,previous,draw});
 if(result!==previous){
  const latest=prepare(await read('matchday_stats',{...filters,select:columns}));
  check(result.revision===hash(snapshot(latest)),'Cambios detectados durante el cálculo');
 }
 return validate(result);
}
module.exports={build,collect,validate,snapshot,readStats,read,MODEL};
if(require.main===module)collect().then(result=>process.stdout.write(JSON.stringify(result)+'\n'));
