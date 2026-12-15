'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {weeklySlot,publish}=require('../scripts/probabilities/publish.cjs');
const data=require('../data/probabilities.json');
const read=f=>readFileSync(require.resolve('../'+f),'utf8');
const sha='d'.repeat(40);
const at=Date.parse('2026-12-22T20:00:00Z');
const min=60000;

test('una sola hora local los martes, incluidos los dos cambios de horario',()=>{
 const dates=['2026-10-27T19','2026-11-03T20','2026-12-15T20','2027-03-09T20','2027-03-16T19','2027-06-29T19'];
 for(const date of dates){
  const time=Date.parse(date+':00:00Z');
  for(const offset of [-1440,-60,-1,60,1440])assert.equal(weeklySlot(time+offset*min),null);
  for(const offset of [0,4,30])assert.equal(weeklySlot(time+offset*min),date.slice(0,10));
 }
 assert.equal(weeklySlot(Date.parse('2027-07-06T19:00:00Z')),null);
 assert.equal(weeklySlot(NaN),null);
});
test('el PR solo verifica, sin push ni cadencia de media hora, y la publicación se serializa',()=>{
 const y=read('.github/workflows/probabilities.yml');
 assert.deepEqual(y.match(/- cron: .+/g),["- cron: '0 15 * * 2'"]);
 assert.match(y,/timezone: 'America\/New_York'/);
 assert.doesNotMatch(y,/^\s*push:/m);
 assert.match(y,/workflow_dispatch:/);
 assert.match(y,/group: probabilities-.*'publication'/);
 assert.match(y,/cancel-in-progress: false/);
 assert.match(y,/github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'/);
 assert.match(y,/github\.ref == 'refs\/heads\/main'/);
});
function repo(){
 let stored=structuredClone(data),writes=0;
 const api=async(method,path,body)=>{
  if(method==='GET'){
   assert.equal(path,'contents/probabilities.json?ref=probabilities-feed');
   return {sha,content:Buffer.from(JSON.stringify(stored)).toString('base64')};
  }
  assert.equal(method,'PUT');assert.equal(path,'contents/probabilities.json');
  assert.equal(body.branch,'probabilities-feed');assert.equal(body.sha,sha);
  stored=JSON.parse(Buffer.from(body.content,'base64').toString());writes++;
 };
 return {api,snapshot:()=>stored,writes:()=>writes};
}
test('un retraso fuera de turno se descarta antes de leer, simular o escribir',async()=>{
 const fail=()=>assert.fail('No se debe tocar ninguna fuente');
 for(const t of [at-1,at+60*min,at+1440*min,NaN])
  assert.match(await publish(fail,sha,fail,t),/Fuera del turno/);
});
test('dos avisos del mismo martes producen una sola comprobación, con o sin cambios',async()=>{
 for(const changed of [true,false]){
  const r=repo();let calls=0;
  const build=async old=>{calls++;return changed?{...old,fingerprint:'c'.repeat(64)}:old;};
  await publish(r.api,sha,build,at);
  assert.match(await publish(r.api,sha,build,at+21*min),/ya comprobado/);
  assert.equal(calls,1);assert.equal(r.writes(),1);
  assert.equal(r.snapshot().checkedAt,new Date(at).toISOString());
  assert.equal(r.snapshot().generated,data.generated);
  assert.deepEqual(r.snapshot().history,data.history);
  await publish(r.api,sha,build,at+7*1440*min);
  assert.equal(calls,2);
 }
});
test('el fallo del primer intento permite recuperar el mismo turno y la J16 de la mañana no lo bloquea',async()=>{
 const r=repo(),sameDay=Date.parse('2026-12-15T20:00:00Z');
 await assert.rejects(publish(r.api,sha,async()=>{throw Error('incompleto');},sameDay),/incompleto/);
 assert.equal(r.writes(),0);
 await publish(r.api,sha,async old=>old,sameDay+min);
 assert.equal(r.writes(),1);
});
test('el reloj SQL solo solicita el flujo de Primera en main a las 15:00 de Miami',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec("create schema cron;create schema net;create schema vault;"+
  "create table vault.decrypted_secrets(name text,decrypted_secret text);"+
  "insert into vault.decrypted_secrets values ('mister_market_github_dispatch_token','dummy');"+
  "create table scheduled(name text primary key,spec text,command text);"+
  "create function cron.schedule(text,text,text) returns void language sql as $$ insert into scheduled values ($1,$2,$3) on conflict(name) do update set command=excluded.command $$;"+
  "create table requests(url text,body jsonb);"+
  "create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds int) returns bigint language plpgsql as $$ begin insert into requests values ($1,$2);return 1;end; $$;");
 const sql=read('scripts/probabilities/schedule.sql');
 await db.exec(sql);await db.exec(sql);
 const {rows}=await db.query('select * from scheduled');
 assert.equal(rows.length,1);assert.equal(rows[0].spec,'0 19,20 * * 2');
 assert.equal(rows[0].name,'cuban-league-probabilities-weekly');
 for(const [ts,count] of [['2026-12-15 19:00',0],['2026-12-15 20:00',1],['2026-12-15 20:01',1],
  ['2026-12-16 20:00',1],['2027-03-16 19:00',2],['2027-03-16 20:00',2],['2027-07-06 19:00',2]]){
  await db.exec(rows[0].command.replaceAll('now()', "timestamptz '"+ts+"+00'"));
  const req=(await db.query('select * from requests')).rows;
  assert.equal(req.length,count,ts);
  for(const x of req){
   assert.equal(x.url,'https://api.github.com/repos/ernestoperezfraga911024/Cuban-league/actions/workflows/probabilities.yml/dispatches');
   assert.deepEqual(x.body,{ref:'main'});
  }
 }
});
