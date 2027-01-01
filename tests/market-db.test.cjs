'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{gzipSync}=require('node:zlib'),{createHash}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite'),fixture=require('./helpers/market-fixture.cjs');
test('Market DB: immutable archive, private staging, atomic revisions, read-only publication',async()=>{
 const db=new PGlite(),q=async(sql,args=[])=>(await db.query(sql,args)).rows[0];
 try{
  await db.exec('create role anon;create role authenticated;create role service_role;create table public.sporting_results(id int primary key,points int);insert into public.sporting_results values(1,77)');
  const migration=fs.readdirSync(path.join(__dirname,'../supabase/migrations')).find(x=>x.endsWith('_mister_market_archive.sql'));
  await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations',migration),'utf8'));
  const raw=Buffer.from('{"test":"archive"}'),compressed=gzipSync(raw),sha=createHash('sha256').update(raw).digest('hex');
  const stage=(p,expected=null)=>q('select mister_market.stage($1,$2,$3,$4::jsonb,$5) r',[compressed,sha,raw.length,JSON.stringify(p),expected]);
  const p=fixture(),first=(await stage(p)).r;assert.equal(first.visible,false);
  assert.equal((await stage(p)).r.outcome,'unchanged');assert.equal((await q('select count(*)::int n from mister_market.archives')).n,1);
  await assert.rejects(q('update mister_market.archives set raw_bytes=raw_bytes'));await assert.rejects(q('delete from mister_market.archives'));
  for(const role of ['anon','authenticated','service_role']){
   await db.exec('set role '+role);
   await assert.rejects(q('select * from mister_market.archives'));await assert.rejects(stage(p));await assert.rejects(q('select mister_market.publish($1)',[first.revision]));await assert.rejects(q('delete from public.mister_market_public'));
   if(role!=='service_role')assert.equal((await q('select count(*)::int n from public.mister_market_public')).n,0);
   await db.exec('reset role');
  }
  await assert.rejects(q('select mister_market.publish($1)',['wrong']));await q('select mister_market.publish($1)',[first.revision]);
  await db.exec('set role anon');assert.equal((await q('select count(*)::int n from public.mister_market_public')).n,1);await db.exec('reset role');
  const changed=fixture();changed.players[0].value++;
  await assert.rejects(stage(changed));assert.equal((await q('select visible from public.mister_market_public')).visible,true);
  for(const mutate of [x=>x.players[0].ownerId='unknown',x=>x.players.push(x.players[0]),x=>x.managers[1].participantId=1,x=>x.players[0].value=null,x=>x.history.events.push(x.history.events[0]),x=>x.history.completeSeason=true,x=>x.capturedAt='2020-01-01T00:00:00Z']){const x=fixture();mutate(x);await assert.rejects(stage(x,first.revision));}
  const second=(await stage(changed,first.revision)).r;assert.equal(second.visible,false);assert.notEqual(second.revision,first.revision);
  assert.equal((await q('select points from public.sporting_results where id=1')).points,77);
  assert.ok((await db.query("select prosecdef from pg_proc where pronamespace='mister_market'::regnamespace")).rows.every(x=>x.prosecdef===false));
 }finally{await db.close();}
});

test('Stage accepts only previously free, exact historical identities and protects every transfer',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon;create role authenticated;create role service_role;
  create schema cl_monitor;create schema private;
  create table private.catalog_checks(revision text,captured timestamptz,pending jsonb,status text,players int,applied int);
  create table private.catalog_ledger(revision text,kind text,mid text,item jsonb);
  create table mister_runs(mode text,status text,started_at timestamptz,error_code text,revision text,metrics jsonb);`);
 const load=suffix=>db.exec(fs.readFileSync(path.join(__dirname,'../supabase/migrations/',suffix),'utf8'));
 await load('20261115193913_mister_market_archive.sql');
 await db.exec('alter table mister_runs set schema mister_market;alter table mister_market.mister_runs rename to worker_runs');
 await load('20261231212000_mister_market_history.sql');
 await load('20270101184500_mister_market_feed_copies.sql');
 const raw=Buffer.from('{}'),sha=createHash('sha256').update(raw).digest('hex');
 const stage=async(p,ref=null)=>(await db.query('select mister_market.stage($1,$2,2,$3::jsonb,$4) r',[gzipSync(raw),sha,JSON.stringify(p),ref])).rows[0].r.revision;
 const p=fixture();p.schemaVersion=2;Object.assign(p.history,{source:'reconciled',reconciliation:'minimum_confirmed'});
 p.players.push({...p.players.at(-1),id:'71138',name:'R. Sato',club:'Valencia'});
 for(const i of [0,1])p.history.events.push({reference:'71138:row:'+i,playerId:'71138',from:'1',to:'2',date:'2026-08-15',amount:7031500});
 const first=await stage(p);await db.query('select mister_market.publish($1)',[first]);
 const current=structuredClone(p),{ownerId,clause,value,...identity}=current.players.pop();
 current.history.archivedPlayers=[identity];
 for(const change of [
  x=>x.history.archivedPlayers[0].name='Unverified',x=>x.history.archivedPlayers[0].value=1,
  x=>x.history.archivedPlayers.push(identity),x=>x.history.archivedPlayers=[],
  x=>x.history.events.pop(),x=>x.history.events[0].date='2026-08-12',x=>x.history.events[0].amount++,
  x=>{const {ownerId,clause,value,...owned}=x.players.shift();x.players.push({...p.players.at(-1),id:'999'});x.history.archivedPlayers.push(owned)}
 ]){
  const x=structuredClone(current);change(x);await assert.rejects(stage(x,first),/invalid_archived|invalid_clause_evidence|historical_clause_loss/);
 }
 const second=await stage(current,first);await db.query('select mister_market.publish($1)',[second]);
 const report=async()=>(await db.query("select cl_monitor.catalog_summary()->'protection' as summary")).rows[0].summary;
 assert.deepEqual((await report()).archived,[['71138','R. Sato','Valencia',2]]);
 assert.equal((await report()).feedCopies,null);
 await db.query(`insert into mister_market.worker_runs values
  ('sync','published',now()-interval '1 minute',null,$1,'{"ignoredFeedCards":2,"ignoredFeedRows":0}'),
  ('sync','published',now(),null,$2,'{"ignoredFeedCards":9,"ignoredFeedRows":7}'),
  ('sync','failed',now()-interval '1 hour','duplicate_feed_card',null,null)`,[second,first]);
 assert.deepEqual((await report()).feedCopies,[2,0]);
 assert.deepEqual((await report()).feedIssue.slice(1),['legacy',false]);
 await db.exec("insert into mister_market.worker_runs values ('sync','failed',now()+interval '1 second','feed_card_conflict',null,null)");
 assert.deepEqual((await report()).feedIssue.slice(1),['conflict',true]);
 assert.deepEqual((await report()).feedCopies,[2,0]);
 current.players[2].value++;const third=await stage(current,second);
 const back=await stage(p,third);await db.query('select mister_market.publish($1)',[back]);
 assert.deepEqual((await report()).archived,[]);
});
