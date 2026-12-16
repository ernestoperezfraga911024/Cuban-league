const {test}=require('node:test'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite'),fs=require('node:fs');
const {upcoming}=require('../director/round.mjs');
const migration=fs.readFileSync(require.resolve('../supabase/migrations/20261214165645_director_reports.sql'),'utf8');
const hour=3600000;
const roles=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'];
const players=roles.map((position,i)=>({position,id:String(i+1),name:'Jugador '+i,value:3e6,ownerId:'4776132'}));
const xi=players.map(({id,name,position})=>({id,name,position,team:'valencia',player:'p'+id,mult:3,chance:80,extra:6,base:3}));
const pick={xi,captain:'1',alt:'2',total:39};
const sample={version:'director-v1',sha:'a'.repeat(40),day:19,stage:1,pick,model:pick,deal:null,status:'complete',
  reason:'Prueba del calendario.',risk:'Riesgo de rotación',sources:['https://www.laliga.com/']};
test('agenda privada, bloqueo de escritura, margen de saldo, ventana de cierre e idempotencia',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const q=async(sql,...args)=>(await db.query(sql,args)).rows[0];
 await db.exec(`create schema private;create role anon;create role authenticated;create role service_role;
 grant usage on schema private to authenticated;
 create table private.director_context (status text,balance bigint,display_estimate bigint,display_unit integer,
 observed_at timestamptz,market_at timestamptz,venues jsonb,venue_at timestamptz);
 alter table private.director_context enable row level security;
 create policy owner on private.director_context for select to authenticated using(current_setting('test.owner')='yes');
 grant select(status) on private.director_context to authenticated;
 create function public.get_director_context() returns jsonb language sql stable as $$
 select jsonb_build_object('status',status) from private.director_context $$;
 create table public.mister_market_public(league_id text,season text,visible boolean,payload jsonb);`);
 const clock="'2026-12-15 12:30:00+00'::timestamptz";
 await db.exec(migration.replace(/(clock_timestamp|now)\(\)/g,clock));
 const now=Date.parse('2026-12-15T12:30:00Z'),marketAt=new Date(now).toISOString();
 await q("insert into private.director_context values('rounded',null,3100000,100000,$1,$1,null,null)",marketAt);
 await q("insert into public.mister_market_public values('649733','2026-27',true,$1)",JSON.stringify({capturedAt:marketAt,players:[...players,
  {id:'20',ownerId:'2',clause:3000001},{id:'21',ownerId:'2',clause:3000000},{id:'22',ownerId:null,value:1500000}]}));
 const games=(await q('select games from private.director_calendar where day=17')).games;
 const start=hours=>new Date(Math.floor((now+hours*hour)/60000)*60000).toISOString().replace('.000','');
 // Shift the SQL test clock using synthetic fixture timestamps, never the server clock.
 const plan=async(day,h)=>{const kickoff=start(h);const rows=games.map(([a,b])=>[a,b,kickoff]);await q('select private.plan_director($1,$2)',day,JSON.stringify(rows));return kickoff;};
 await assert.rejects(q("select private.plan_director(19,'[]')"),/calendar_incomplete/);
 await assert.rejects(q("select private.plan_director(19,$1)",JSON.stringify(games.map(()=>['a','b',start(1)]))),/calendar_teams/);
 const kickoff=await plan(19,.5);
 const report={...sample,kickoff,marketAt};
 const save=async obj=>(await q('select private.save_director($1) result',JSON.stringify({...report,...obj}))).result;
 await assert.rejects(save({stage:25}),/outside_window/);
 await assert.rejects(save({deal:'21'}),/unavailable_deal/);
 await assert.rejects(save({marketAt:start(-2)}),/market_changed/);
 await assert.rejects(save({pick:{...pick,captain:'13'}}),/invalid_lineup/);
 await assert.rejects(save({pick:{...pick,xi:[...xi.slice(1),xi[1]]}}),/invalid_lineup/);
 await assert.rejects(save({pick:{...pick,xi:xi.map(p=>({...p,mult:2}))}}),/invalid_lineup/);
 await assert.rejects(save({balance:123}),/invalid_report/);
 assert.equal(await save({}),'saved');
 assert.equal(await save({reason:'Modificación posterior'}),'already_saved');
 assert.equal((await q("select report->>'reason' r from private.director_reports")).r,sample.reason);
 const k=await plan(20,24.5);
 const packet=async()=>(await q('select private.director_packet(20,25) p')).p;
 assert.deepEqual((await packet()).allowed,['21','22']);
 assert.doesNotMatch(JSON.stringify(await packet()),/3100000|estimate|balance/);
 await assert.rejects(save({day:20,kickoff:k,stage:25,deal:'20'}),/unavailable_deal/);
 assert.equal(await save({day:20,kickoff:k,stage:25,deal:'21'}),'saved');
 await db.exec("update private.director_context set observed_at=market_at-interval '12 hours'");
 assert.equal((await packet()).allowed,null);
 await plan(20,28);
 const before=await plan(21,49);
 await assert.rejects(save({day:21,kickoff:before,stage:48}),/outside_window/);
 await db.exec("update private.director_calendar set kickoff='2026-12-15T12:25Z' where day=21");
 await assert.rejects(plan(21,50),/calendar_closed/);
 await assert.rejects(save({day:21,kickoff:(await q('select kickoff from private.director_calendar where day=21')).kickoff.toISOString()}),/outside_window/);
 const read=async()=>(await q('select public.get_director_brief() as c')).c;
 for(const role of ['anon','service_role','authenticated']){
  await db.exec('set role '+role);
  await assert.rejects(save({}));
  await assert.rejects(q('delete from private.director_reports'));
  await assert.rejects(packet());
  if(role==='authenticated'){
   await db.exec("set test.owner='no'");assert.equal(await read(),null);
   assert.equal((await q('select count(*) n from private.director_reports')).n,0);
   await db.exec("set test.owner='yes'");assert.equal((await read()).reports.length,1);
  }else await assert.rejects(read());
  await db.exec('reset role');
 }
});
const {currentReports,selectXI,reconcile,assess,brief,snapshot}=require('../director/brief.mjs');
const {captainAdjustment,windowOpen,compose}=require('../scripts/director-report.cjs');
const {JSDOM}=require('jsdom');
const round=upcoming([],Date.parse('2026-12-14')),time=round.start-46*hour;
const iso=t=>new Date(t).toISOString();
const packet={day:17,stage:48,kickoff:iso(round.start),marketAt:iso(time-hour)};
const live=()=>{
 const own=xi.map(p=>({...p,person:{id:p.player},eligible:true,supported:true,price:3e6,value:3e6,chance:.8,probability:80}));
 const result={round,own,shapes:new Map([['4-4-2',[1,4,4,2]]]),capturedAt:time-hour};
 result.xi=selectXI(result);return result;
};
const buildReport=(result=live())=>({...compose({result,deals:[]},packet,{...sample,captain:'2'},sample.sha,time),createdAt:iso(time)});
test('las dos fases respetan el límite exacto de cada ventana y los cambios de hora',()=>{
 for(const [stage,end] of [[48,25],[25,24]]){
   const start=round.start-stage*hour,last=round.start-end*hour;
   assert.deepEqual([start-1,start,last-1,last].map(t=>windowOpen({...packet,stage},t)),[false,true,true,false]);
 }
 assert.equal(windowOpen({...packet,stage:1},round.start-1800000),false);
 assert.equal(windowOpen({kickoff:'2027-03-14T17:00:00Z',stage:48},Date.parse('2027-03-12T17:00:00Z')),true);
});
test('ningún informe se presenta fuera de temporada, adelantado, duplicado por otro horario o cerrado',()=>{
 const r=buildReport();
 assert.equal(currentReports([r,{...r,kickoff:iso(time+hour)},{...r,day:18},{...r,createdAt:iso(time+500)}],round,time).length,1);
 assert.equal(currentReports([r],round,round.start).length,0);
 assert.throws(()=>compose({result:live(),deals:[]},{...packet,done:true},sample,sample.sha,time),/closed/);
 assert.throws(()=>compose({result:live(),deals:[]},packet,{...sample,deal:'23'},sample.sha,time),/unavailable_deal/);
});
test('el informe elige otro capitán elegible sin alterar la base, se retira con datos incompatibles',()=>{
 const result=live(),r=buildReport(result);
 assert.equal(reconcile(result,r,time).xi.captain.id,'2');
 assert.equal(result.xi.captain.id,'1');
 assert.equal(r.model.captain,'1');assert.equal(r.pick.total,39);
 for(const fields of [{chance:0},{eligible:false},{probability:52},{price:4500000},{mult:2},{team:'celta-vigo'}]){
   const data=live();Object.assign(data.own[1],fields);
   assert.equal(reconcile(data,r,time),null);
 }
 assert.throws(()=>selectXI(result,['999']),/unknown/);
 assert.throws(()=>selectXI(result,[],'999'),/ineligible/);
 assert.throws(()=>selectXI(result,['2']),/no_complete/);
 const data=live();data.own[0].probability=null;
 assert.equal(buildReport(data).status,'partial');
});
test('medición honesta de titulares, Brier, extra negativo y diferencia contra el modelo congelado',()=>{
 const r=buildReport();
 const model={playersByMisterId:new Map(xi.map((p,i)=>[p.id,{matchdays:[{matchday:17,points:i===1?-1:2}]}]))};
 const past=[{status:'evaluated',matchday:17,team:'valencia',official_starters:xi.map(x=>({id:x.player}))}];
 const a=assess(r,model,past);
 assert.equal(a.seen,11);assert.equal(a.starts,11);assert.equal(a.extra,-2);assert.equal(a.modelExtra,4);
 assert.equal(a.delta,-6);assert.equal(a.total,17);assert.ok(Math.abs(a.brier-.04)<1e-6);
 model.playersByMisterId.get('2').matchdays[0].provisional=true;
 const b=assess(r,model,[]);
 assert.equal(b.seen,0);assert.equal(b.scored,10);assert.equal(b.total,null);assert.equal(b.delta,null);assert.equal(b.extra,null);
});
test('la interfaz no ejecuta texto externo, separa fechas, historial y barras en el perfil',()=>{
 const report={...buildReport(),reason:'<img src=x onerror=alert(1)>',sources:['javascript:alert(1)','https://www.laliga.com/']};
 const dom=new JSDOM(brief({reports:[report],round,now:time,history:[],applied:true,
   escape:v=>String(v).replace(/</g,'&lt;').replace(/"/g,'&quot;')}));
 const doc=dom.window.document;
 assert.equal(doc.querySelectorAll('img').length,0);assert.equal(doc.querySelectorAll('a').length,1);
 assert.equal(doc.querySelectorAll('meter').length,2);assert.equal(doc.querySelectorAll('.dd-step').length,2);
 assert.match(doc.body.textContent,/Aplicado al once/);dom.window.close();
});
test('el cálculo de puntos de la tarea y la aplicación coincide en redondeos y valores dudosos',()=>{
 const src=fs.readFileSync(require.resolve('../app.js'),'utf8');
 const target={};
 for(const fn of ['matchdayLineupNumericValue','leagueNoBonusCaptainAdjustment']){
   const start=src.indexOf('function '+fn+'(');require('node:vm').runInNewContext(src.slice(start,src.indexOf('\n}',start)+2),target);
 }
 for(const m of [null,1,1.5,2,3,'1,5',4])for(const v of [null,'',false,-7,-1,0,1,2,3,'4,5',5,21,31.995,32,999]){
   const row={captain_multiplier:m,displayed_points:v};
   assert.equal(captainAdjustment(row),target.leagueNoBonusCaptainAdjustment(row));
 }
});
test('agenda confirmada cambia la fecha del piloto y mantiene el bloqueo del primer encuentro',()=>{
 const games=JSON.parse(migration.match(/values\(17,'[^']+','([^']+)'/)[1]);
 games[0][2]='2026-12-18T20:00:00Z';
 const entry={day:17,kickoff:games[0][2],games};
 const start=Date.parse(entry.kickoff);
 assert.equal(upcoming([],start-1,[entry]).start,start);
 assert.equal(upcoming([],start,[entry]).day,18);
 assert.equal(upcoming([],start-1,[{...entry,games:games.slice(1)}]).start,round.start);
});
test('un jugador en el tramo de 10 M conserva ×2 y solo la previa incluye la lección anterior',()=>{
 const result=live();
 const report=compose({result,deals:[]},{...packet,stage:48},{...sample,lesson:'Revisar dudas al cierre'},sample.sha,round.start-47*hour);
 assert.equal(report.lesson,'Revisar dudas al cierre');
 assert.equal(report.stage,48);
 assert.equal(compose({result,deals:[]},{...packet,stage:25},{...sample,lesson:'invisible'},sample.sha,round.start-25*hour).lesson,undefined);
 assert.equal(require('../director/core.mjs').factor(10000000),2);
});
