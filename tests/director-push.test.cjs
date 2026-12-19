'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite'),fs=require('node:fs');
const {evaluate,kinds,owner,marketKinds}=require('../director/alerts.mjs');
const {subscription,preferences}=require('../director/push-validation.mjs');
const {deployment}=require('../scripts/director-last-package.cjs');

function team(){
  const own=Array.from({length:12},(_,i)=>({id:String(i),name:'Player'+i,probability:85}));
  return {round:{day:17},own,participantId:1,scoredAt:1,xi:{lineup:own.slice(0,11),captain:own[0]}};
}
const event={from:owner,playerId:'9',to:'2',amount:100,date:'2026-12-17',name:'Nueve'};
const packet={date:'2026-12-17',events:[event]};
const start=evaluate(null,packet,team(),kinds);

test('six alerts together, no older activity or repeats, order independent',()=>{
  assert.equal(start.lines.length,0);
  const t=team();
  t.xi.lineup.reverse();
  assert.deepEqual(evaluate(start.state,packet,t,kinds).lines,[]);
  t.own[0].status='injured';t.own[1].status='suspended';t.own[2].probability=65;
  t.xi.lineup[10]=t.own[11];t.xi.captain=t.own[3];
  const news={...packet,events:[{...event,reference:'changed'},{...event,amount:200},
    {...event,from:'2',to:owner},{...event,date:'2026-12-10'}]};
  const result=evaluate(start.state,news,t,kinds);
  assert.equal(result.lines.length,6);
  assert.match(result.lines.join(' '),/Sale Player0. Entra Player11/);
  for(const key of kinds)assert.equal(evaluate(start.state,news,t,[key]).lines.length,marketKinds.includes(key)?0:1);
  assert.deepEqual(evaluate(result.state,news,t,kinds).lines,[]);
  const gap=evaluate(result.state,{...news,events:[]},null,kinds);
  assert.deepEqual(evaluate(gap.state,news,t,kinds).lines,[]);
});
test('ignore incomplete signals, a different matchday, bench, small dips, invalid owner and settings',()=>{
  const t=team();t.own[11].status='injured';t.own[1].probability=66;t.own[0].probability=null;
  const interim=evaluate(start.state,packet,t,kinds);
  assert.deepEqual(interim.lines,[]);
  t.own[0].probability=65;
  assert.equal(evaluate(interim.state,packet,t,kinds).lines.length,1);
  t.round.day++;t.xi.captain=t.own[6];t.xi.lineup[2]=t.own[11];
  assert.deepEqual(evaluate(start.state,packet,t,kinds).lines,[]);
  t.participantId=2;
  assert.throws(()=>evaluate(start.state,packet,t,kinds));
  for(const bad of [[],['balance'],['matchday'],['xi','xi'],null])assert.equal(preferences(bad),false);
  assert.equal(preferences(kinds),true);
});
test('subscriptions are limited to web push services and the package uses the real model',()=>{
  const keys={auth:'a'.repeat(22),p256dh:'b'.repeat(87)};
  for(const endpoint of ['http://web.push.apple.com/device','https://example.org/device',
      'https://web.push.apple.com.example.org/device','https://user@fcm.googleapis.com/device'])
    assert.equal(subscription({endpoint,keys}),null);
  assert.ok(subscription({endpoint:'https://web.push.apple.com/device',keys}));
  const files=deployment('director-push');
  assert.ok(files.some(f=>f.name==='director/projection.mjs'));
  assert.ok(files.some(f=>f.name==='director/market-notices.mjs'));
  assert.ok(files.some(f=>f.name==='director/strategy.mjs'));
  assert.ok(files.every(f=>!f.content.includes('.mjs?v=')));
});
async function database(t){
  const db=new PGlite();t.after(()=>db.close());
  await db.exec(`
    create role anon;create role authenticated;create role service_role;
    create schema private;create schema net;create schema cron;
    create table private.league_admins(user_id uuid);
    insert into private.league_admins values(gen_random_uuid());
    create table private.director_calendar(day int,kickoff timestamptz);
    create function private.director_lock_inputs(int,timestamptz) returns jsonb language sql as $$select null::jsonb$$;
    create function net.http_post(url text,body jsonb,timeout_milliseconds int) returns bigint language sql as $$select 42::bigint$$;
    create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
    create table public.director_daily(created_at timestamptz);
    create table public.forecast_season_public(published_at timestamptz);
    create table public.forecast_health_public(published_at timestamptz,team text,player_id text,payload jsonb);
    create table public.director_price_days(day date,captured_at timestamptz,prices jsonb);
    create table private.director_context(singleton boolean,owner_id uuid,balance bigint,display_estimate bigint,
      display_unit bigint,market_at timestamptz,observed_at timestamptz,status text);
    create table public.director_league_sports(venue_at timestamptz);
    create table public.mister_market_public(league_id text,season text,visible boolean,published_at timestamptz,captured_at timestamptz,payload jsonb);
    insert into public.mister_market_public values('649733','2026-27',true,now(),now(),
      '{"managers":[{"participantId":1,"id":"4776132","name":"Ernesto"}],"history":{"reconciliation":"minimum_confirmed","events":[]},"players":[]}');
  `);
  await db.exec(fs.readFileSync(require.resolve('../supabase/migrations/20261218012750_director_push_pilot.sql'),'utf8'));
  await db.exec(fs.readFileSync(require.resolve('../supabase/migrations/20261218022706_director_push_market.sql'),'utf8'));
  await db.exec(`
    insert into private.director_context
      select true,gen_random_uuid(),9000000,null,null,captured_at,now(),'ok' from public.mister_market_public;
    update public.mister_market_public set payload=jsonb_set(jsonb_set(payload,'{players}',
      '[{"id":"17","name":"Jugador","photo":"example","position":"MC","ownerId":"2","clause":5000000}]'),
      '{history,events}',jsonb_build_array(jsonb_build_object('playerId','17','date',(now() at time zone 'Europe/Madrid')::date,
      'from','2','to','3','amount',21000000,'reference','old'),jsonb_build_object('date','2025-02-03')));
  `);
  const q=async(sql,...args)=>(await db.query(sql,args)).rows[0]?.v;
  return {db,q};
}
test('private pilot: service only, pinned administrator, one-use ticket, revision, disable and idle timer',async t=>{
  const {db,q}=await database(t);
  const call=(action,args)=>q('select public.director_push_io($1,$2) v',action,JSON.stringify(args));
  const uid=await q('select user_id v from private.league_admins');
  assert.equal(await q('select director_notify.queue() v'),null);
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(call('account',{uid}),/permission denied/);
    await assert.rejects(q('select * from director_notify.pilot'),/permission denied/);
    await db.exec('reset role');
  }
  await db.exec('insert into private.league_admins values(gen_random_uuid())');
  const other=await q('select user_id v from private.league_admins where user_id<>$1',uid);
  await db.exec('set role service_role');
  assert.equal(await call('account',{uid:other}),null);
  const config=await call('account',{uid,keys:{test:true},inputs:true});
  assert.deepEqual(config.packet.events,[]);
  assert.equal(config.packet.board.funds,null);
  assert.equal(config.packet.board.events.length,1);
  assert.equal(config.packet.board.events[0].reference,undefined);
  assert.equal(config.packet.board.players[0].photo,undefined);
  assert.equal(config.packet.board.players[0].clause,5000000);
  const args={uid,rev:config.rev,enabled:kinds,device:{test:true},baseline:start.state,at:config.packet.at};
  assert.equal(await call('activate',args),true);
  assert.equal(await call('activate',args),null);
  await db.exec('reset role');
  await db.query('update private.director_context set owner_id=$1',[uid]);
  assert.equal((await call('account',{uid,inputs:true})).packet.board.funds.balance,9000000);
  assert.equal(await q('select director_notify.queue() v'),null);
  await db.exec('insert into public.director_daily values(now())');
  assert.equal(await q('select director_notify.queue() v'),42);
  const ticket=await q('select token v from director_notify.pilot');
  assert.equal(await call('claim',{ticket:'wrong'}),null);
  const claim=await call('claim',{ticket});
  assert.ok(claim.device);
  assert.equal(await call('claim',{ticket}),null);
  assert.equal(await call('disable',{uid,rev:claim.rev}),true);
  assert.equal(await call('commit',{...args,rev:claim.rev}),null);
  assert.equal((await call('account',{uid})).device,null);
  assert.equal(await q('select director_notify.queue() v'),null);
});
test('Primera: device secret, opt-in, isolated pilot, single use queue, revisions and stop',async t=>{
  const {db,q}=await database(t);
  await db.exec(fs.readFileSync(require.resolve('../supabase/migrations/20261219205744_director_league_push.sql'),'utf8'));
  await db.exec(`
    update director_notify.pilot set device='{"endpoint":"old"}';
    update public.mister_market_public set payload=jsonb_set(payload,'{managers}',
      (select jsonb_agg(jsonb_build_object('participantId',i,'id',i::text,'name','Equipo '||i))
        from generate_series(2,19) i));
  `);
  const call=(op,args)=>q('select public.director_league_push_io($1,$2) v',op,JSON.stringify(args));
  const args={id:2,device:{endpoint:'new',keys:{auth:'proof'}},enabled:kinds,limit:5000000};
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    await assert.rejects(call('status',args),/permission denied/);
    await assert.rejects(q('select device from director_notify.league_devices'),/permission denied/);
    await db.exec('reset role');
  }
  await db.exec('set role service_role');
  const info=await call('status',{id:2,keys:{publicKey:'key',privateKey:'secret'}});
  assert.equal(info.active,false);assert.equal(info.publicKey,'key');assert.ok(!JSON.stringify(info).includes('secret'));
  for(const id of [1,20])assert.equal(await call('activate',{...args,id}),null);
  assert.equal(await call('activate',{...args,device:{endpoint:'old'}}),null);
  const pending=await call('activate',args);
  assert.ok(pending.rev);
  assert.equal((await call('status',args)).active,false);
  await db.exec('reset role');
  assert.equal(await q('select director_notify.league_queue() v'),0);
  assert.equal(await call('confirm',pending),true);
  assert.equal(await call('confirm',pending),false);
  assert.equal((await call('status',args)).same,true);
  assert.equal((await call('status',{id:2})).active,false);
  assert.equal((await call('test',args)).wait,true);
  const other=await call('status',{...args,id:3});
  assert.equal(other.other,2);assert.equal(other.enabled,null);assert.equal(other.limit,null);
  for(const op of ['disable','test','settings','activate']){
    assert.equal(await call(op,{...args,id:3}),null);
    assert.equal(await call(op,{...args,device:{endpoint:'new'}}),null);
  }
  assert.equal(await q('select director_notify.league_queue() v'),1);
  const ticket=await q('select token v from director_notify.league_jobs where bucket=0');
  const batch=await call('claim',{ticket});
  assert.equal(await call('claim',{ticket}),null);
  assert.equal(batch.devices.length,1);assert.equal(batch.devices[0].managerId,'2');
  assert.equal(batch.packet.events[0].name,'Jugador');
  assert.doesNotMatch(JSON.stringify(batch.packet),/funds|balance|9000000|preview/);
  const {rev}=batch.devices[0];
  assert.equal(await call('current',{rev}),true);
  assert.equal(await call('commit',{rev,baseline:{managerId:'3'},at:batch.packet.at}),false);
  assert.equal(await call('commit',{rev,baseline:{managerId:'2'},at:batch.packet.at}),true);
  assert.equal(await call('current',{rev}),false);
  assert.equal(await call('settings',{...args,enabled:['xi'],limit:null}),true);
  assert.deepEqual((await call('status',args)).enabled,['xi']);
  await db.exec('update director_notify.league_jobs set queued_at=null');
  assert.equal(await q('select director_notify.league_queue(true) v'),6);
  const dry=await call('claim',{ticket:await q('select token v from director_notify.league_jobs where bucket=0')});
  assert.equal(dry.dry,true);assert.deepEqual(dry.devices,[]);
  assert.equal(await call('disable',args),true);
  assert.equal((await call('status',args)).active,false);
  assert.equal(await call('expire',await call('activate',args)),true);
  assert.equal(await q("select device->>'endpoint' v from director_notify.pilot"),'old');
});
