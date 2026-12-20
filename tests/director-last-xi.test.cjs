'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite'),fs=require('node:fs');
const {deployment}=require('../scripts/director-last-package.cjs');
const {leagueFormations}=require('../director/core.mjs');
const roles=['PT','DF','DF','DF','MC','MC','MC','MC','MC','DL','DL'];
const managers=Array.from({length:19},(_,i)=>({participantId:i+1,id:i?String(i):'4776132',name:i?'M'+i:'Ernesto'}));
const players=managers.flatMap((m,i)=>roles.map((position,j)=>({ownerId:m.id,position,id:String(i*11+j+1),value:4e6})));
const history=managers.map(({id,participantId})=>{
  const ids=players.filter(p=>p.ownerId===id).map(p=>p.id);
  return {id:participantId,model:[ids[0],...ids],pick:[ids[1],...ids],
    info:Object.fromEntries(ids.map(i=>[i,['p'+i,75]])),clubs:Object.fromEntries(ids.map(i=>[i,'sevilla']))};
});
test('todos usan los esquemas completos de los activos, sin futuros, negativos ni jornadas aplazadas',()=>{
  const row=(name,n,extra={})=>({participant_name:name,matchday:16,lineup:roles.map((r,i)=>({position:i>3&&i<4+n?'DF':r})),...extra});
  const rows=[row('M1',0),row('Ernesto',1),row('Ex',2),row('M9',2,{matchday:17}),row('M7',2,{published:false}),
    row('M12',2,{has_postponed_matches:true}),row('M14',2,{negative_balance_no_score:true}),row('M17',2,{lineup:[]})];
  const gap=row('M5',2);gap.lineup[2].player_id='empty-slot-2';rows.push(gap);
  const twice=row('M4',2);twice.lineup[2].player_id=twice.lineup[3].player_id='abc';rows.push(twice);
  assert.deepEqual([...leagueFormations(rows,17,[...managers,{participantId:20,name:'Ex'}]).keys()],['3-5-2','4-4-2']);
  const files=deployment();
  assert.ok(files.some(f=>f.name==='director/last-xi.mjs')&&files.some(f=>f.name==='director/projection.mjs'));
  assert.ok(files.every(f=>!f.content.includes('.mjs?v=')));
  assert.ok(!files.some(f=>f.name==='director/brief.mjs'));
});
test('cierre independiente y atómico, permisos, reintentos, mercado nuevo, cambio de horario y límite estricto',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const q=async(sql,...args)=>(await db.query(sql,args)).rows[0];
  const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
  const migration=read('supabase/migrations/20261216014223_director_history.sql');
  await db.exec(`
    create schema private;create role anon;create role authenticated;create role service_role;
    grant usage on schema private to authenticated;
    create schema net; create function net.http_post(url text,body jsonb,timeout_milliseconds int)
      returns bigint language sql as $$ select 42::bigint $$;
    create schema cron; create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
    create table private.director_calendar(day int,kickoff timestamptz);
    alter table private.director_calendar enable row level security;
    create policy owner on private.director_calendar for select to authenticated using(current_setting('test.owner')='yes');
    grant select on private.director_calendar to authenticated;
    create table private.director_reports(day int,kickoff timestamptz,stage int,created_at timestamptz,report jsonb);
    create table public.director_daily(day int,kickoff timestamptz,season text);
    create table public.mister_market_public(league_id text,season text,visible boolean,payload jsonb);
    create table public.matchday_stats(season text,matchday integer,published boolean,participant_name text,
      lineup jsonb,has_postponed_matches bool,negative_balance_no_score bool);
    create table public.forecast_season_public(team text,status text,payload jsonb);
    create table public.forecast_health_public(team text,player_id text,payload jsonb);
    create table public.forecast_history_public(matchday int,team text,home text,away text,kickoff_at timestamptz,
      status text,official_starters jsonb,visible bool,season text);
    create table public.director_league_sports(season text,calendar jsonb,scoring jsonb);
    grant select on public.director_league_sports to anon,authenticated;
    insert into private.director_calendar values(17,'2026-12-19T13:00Z');
    insert into public.director_league_sports values('2026-27','[{"day":17,"kickoff":"2026-12-19T13:00Z"}]','{}');
    set test.clock='2026-12-19T12:00Z';`);
  await db.exec(migration.slice(migration.indexOf('create function private.director_history_xi'),migration.indexOf('alter function private.save')));
  await db.exec(read('docs/automation/director-last-xi.sql').replace(/(clock_timestamp|now)\(\)/g,"current_setting('test.clock')::timestamptz"));
  await q("insert into public.mister_market_public values('649733','2026-27',true,$1)",{managers,players});
  await db.exec(`
    alter table private.director_calendar add column games jsonb;
    create table private.director_scoring(packet jsonb);
    insert into private.director_scoring values('{"season":"2026-27"}');
    grant select on private.director_scoring to authenticated;
    create function public.get_director_context() returns jsonb language sql stable as $$
      select case when current_setting('test.owner')='yes' then '{"balance":123}'::jsonb end $$;
    insert into private.director_reports select 17,kickoff,48,now(),'{"reason":"retired"}' from private.director_calendar;
    insert into public.director_daily values(17,'2026-12-19T13:00Z','2026-27');
  `);
  await db.exec(read('docs/automation/director-shared.sql'));
  await db.exec("set role authenticated;set test.owner='yes'");
  const profile=async()=>(await q("select public.get_director_brief() v")).v;
  const result=await profile();
  assert.deepEqual(Object.keys(result).sort(),['balance','calendar','scoring']);
  assert.equal(result.calendar[0].day,17);assert.equal(result.balance,123);
  assert.equal(result.scoring.season,'2026-27');
  await db.exec("set test.owner='no'");assert.equal(await profile(),null);
  await db.exec('set role anon');await assert.rejects(profile(),/permission denied/);
  await db.exec('reset role');
  assert.equal((await q('select count(*) n from private.director_reports')).n,1);
  const patch=read('supabase/migrations/20261220172057_director_challenge_live.sql');
  await db.exec(patch.split('-- Wake the existing')[0].replace(/(clock_timestamp|now)\(\)/g,"current_setting('test.clock')::timestamptz"));
  const queue=async(dry=false)=>(await q('select private.director_queue_last($1) v',dry)).v;
  const claim=async id=>(await q('select public.director_lock_claim($1) v',id)).v;
  const finish=async(id,data=history)=>(await q('select public.director_lock_finish($1,$2::jsonb) v',id,JSON.stringify(data))).v;
  const count=async()=>(await q('select count(*) n from public.director_last_xi')).n;
  async function start(time,dry=false){
    await db.exec("set test.clock='2026-12-19T"+time+"Z'");
    assert.equal(await queue(dry),42);
    const {id}=await q('select id from private.director_lock_jobs order by requested_at desc limit 1');
    const packet=await claim(id);
    assert.equal(packet.day,17);
    assert.equal(packet.data.daily.day,17);
    assert.ok(!('preview' in packet.data));
    assert.equal(await claim(id),null);
    return id;
  }
  assert.equal(await queue(),null);
  assert.equal(await finish(await start('12:01',true)),19);
  assert.equal(await count(),0);
  const early=await start('12:45');
  assert.equal(await queue(),null);
  const invalid=structuredClone(history);
  invalid[18].pick[3]='1';
  await assert.rejects(finish(early,invalid),/invalid_squad_identity/);
  assert.equal(await count(),0);
  assert.equal(await finish(early),19);
  await assert.rejects(finish(early),/lock_expired/);
  const changed=await start('12:55');
  await db.exec("update public.mister_market_public set payload=payload||'{\"capturedAt\":\"2026-12-19T12:55Z\"}'");
  await assert.rejects(finish(changed),/inputs_changed/);
  const latest=await start('12:58');
  history[0].pick[0]='3';
  for(const record of history){record.safe=record.model;record.bold=record.pick;}
  const wrong=structuredClone(history);
  wrong[0].safe=wrong[1].safe;
  await assert.rejects(finish(latest,wrong),/invalid_squad_identity/);
  assert.equal(await finish(latest),19);
  assert.equal((await q("select count(*) n from public.director_last_xi where daily ? 'safe' and daily ? 'bold'")).n,19);
  assert.equal((await q("select daily->'pick'->>'captain' c from public.director_last_xi where participant_id=1")).c,'3');
  const late=await start('12:59:40');
  await db.exec("set role anon");
  assert.equal(await count(),0);
  await assert.rejects(claim(late),/permission denied/);
  await assert.rejects(finish(late),/permission denied/);
  await db.exec("reset role;set test.clock='2026-12-19T13:00Z'");
  await assert.rejects(finish(late),/lock_expired/);
  assert.equal(await queue(),null);
  await db.exec('set role anon');
  assert.equal(await count(),18);
  await db.exec("set role authenticated;set test.owner='no'");
  assert.equal(await count(),18);
  await db.exec("set test.owner='yes'");
  assert.equal(await count(),19);
  await assert.rejects(db.exec('delete from public.director_last_xi'),/permission denied/);
  await db.exec("reset role;update private.director_calendar set kickoff=kickoff+interval '1 hour';update public.director_league_sports set calendar='[]';set role authenticated");
  assert.equal(await count(),0);
});

test('el cierre reproduce el once y el capitán de los 19, respeta sanciones y exige datos vigentes',()=>{
  const {lastXI}=require('../director/last-xi.mjs');
  const {upcoming}=require('../director/round.mjs');
  const {prepare,analyze}=require('../director/core.mjs');
  const {signature}=require('../director/daily.mjs');
  const at='2026-12-19T12:59Z',kickoff='2026-12-19T13:00Z',season='2026-27',now=Date.parse(at);
  const clubs=upcoming([],now).clubs;
  const games=[...clubs].filter(([,f])=>f.home).map(([team,f])=>[team,f.opponent,kickoff]);
  const catalog={clubsById:new Map(),players:players.map(p=>({id:'p'+p.id,clubId:'villarreal',misterId:p.id}))};
  const forecasts=[...clubs].map(([team,f])=>({team,home:f.home?team:f.opponent,away:f.home?f.opponent:team,
    matchday:17,kickoff_at:kickoff,status:'published',season,
    players:catalog.players.slice(0,11).map(p=>({id:p.id,probability:90})),
    candidates:catalog.players.slice(11).map(p=>({id:p.id,probability:90}))}));
  const data={past:[],health:[],market:{players,managers,season,capturedAt:at},forecasts,
    calendar:[{day:17,kickoff,games}],scoring:{season,at,
      cards:Object.fromEntries(players.map(p=>[p.id,'1:7s:1490,2:5s:2,3:6s:48,4:8s:6']))},
    rows:[{participant_name:'M1',matchday:16,lineup:roles.map(position=>({position}))}]};
  const bans={at,season,day:17,unmatched:[],rows:[]};
  const args={day:17,kickoff,at,data};
  const teams=managers.map(m=>analyze(prepare({...data,round:upcoming(forecasts,now,data.calendar),now,catalog,
    model:{playersByMisterId:new Map()},participant:m.participantId>1?{id:m.participantId,name:m.name}:undefined})));
  data.daily={day:17,kickoff,created_at:at,market_at:at,reports:teams.map(r=>({
    id:r.participantId,exclude:[],captain:r.own.find(p=>p.eligible&&p!==r.xi.captain).id,reason:'cambio',
    risk:'riesgo',sources:['https://example.org/'],signature:signature(r)}))};
  const snapshot=require('../director/brief.mjs').snapshot(teams[0].xi);
  data.preview={version:'director-v1',stage:48,day:17,kickoff,marketAt:at,createdAt:at,status:'complete',
    model:snapshot,pick:snapshot};
  const batch=lastXI(args,catalog,bans);
  for(const [i,r] of teams.entries()){
    for(const key of ['safe','bold']){
      const choice=require('../director/coach.mjs').coach(r,key).xi;
      assert.deepEqual(batch[i][key],[choice.captain.id,...choice.lineup.map(p=>p.id)]);
    }
    assert.equal(batch[i].model[0],r.xi.captain.id);
    assert.equal(batch[i].pick[0],data.daily.reports[i].captain);
    assert.deepEqual(batch[i].pick.slice(1),r.xi.lineup.map(p=>p.id));
  }
  const id=batch[1].pick[0];
  bans.rows=[{team:'villarreal',player_id:'p'+id,season,status:'suspended',matchday:17,reason:'roja'}];
  const updated=lastXI(args,catalog,bans);
  assert.ok(!updated[1].pick.includes(id));assert.equal(updated[1].pick.length,11);
  assert.deepEqual(batch[0],updated[0]);
  assert.throws(()=>lastXI({...args,at:kickoff},catalog,bans),/invalid_round/);
  data.market.capturedAt='2026-12-17T08:00Z';
  assert.throws(()=>lastXI(args,catalog,bans),/stale_market/);
});

test('el lector de fichas requiere una publicación nueva de los 19, respeta el cierre y limita los reintentos',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const migration=fs.readFileSync('supabase/migrations/20261220172057_director_challenge_live.sql','utf8');
  const run=async()=> (await db.query('select private.dispatch_challenge_cards() as req')).rows[0].req;
  await db.exec(`
    create schema private;create role anon;create role authenticated;create role service_role;
    create schema cron;create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
    create table private.matchday_settings(enabled bool);
    insert into private.matchday_settings values(true);
    create table private.matchday_watch(day int, phase text, played int,revision uuid,generation uuid);
    insert into private.matchday_watch values(17,'playing',5,gen_random_uuid(),gen_random_uuid());
    create table private.matchday_write_state as select day matchday,'2026/27' as season,revision write_revision from private.matchday_watch;
    create table private.league_backup_state as select 'league' state_key,generation restore_generation from private.matchday_watch;
    create table public.matchday_stats(season text,matchday int,published bool,has_postponed_matches bool,updated_at timestamptz);
    create table private.director_calendar(day int,kickoff timestamptz);
    insert into private.director_calendar values(17,'2026-12-19T13:00Z');
    create table public.director_last_xi as select *,kickoff-interval '1 minute' as frozen_at,
      '{"pick":{"xi":[{"id":"1"}]}}'::jsonb daily from private.director_calendar;
    create function private.dispatch_director_scores() returns bigint language sql as $$select 88::bigint$$;
    create function private.director_due_regular_cards() returns jsonb language sql as $$select current_setting('test.due')::jsonb$$;
    set test.due='["1"]';
    insert into public.matchday_stats select '2026/27',17,true,true,'2026-12-20T16:10Z' from generate_series(1,18);
  `);
  await db.exec(migration.slice(migration.indexOf('-- Wake the existing')).replace(/now\(\)/g,"'2026-12-20T16:20Z'::timestamptz"));
  assert.equal(await run(),null);
  await db.exec("insert into public.matchday_stats select * from public.matchday_stats limit 1;set test.due='[\"2\"]'");
  assert.equal(await run(),null);
  await db.exec("set test.due='[\"1\"]'");
  for(const expected of [88,88,88,null]){
    assert.equal(Number(await run())||null,expected);
    assert.equal(await run(),null);
    await db.exec("update private.challenge_card_runs set requested_at=requested_at-interval '15 minutes'");
  }
  await db.exec("update public.matchday_stats set updated_at=updated_at+interval '3 minutes';update private.matchday_settings set enabled=false");
  assert.equal(await run(),null);
  await db.exec('update private.matchday_settings set enabled=true');
  assert.equal(Number(await run()),88);
  await db.exec("update private.matchday_watch set phase='closed';update private.challenge_card_runs set requested_at=requested_at-interval '15 minutes'");
  assert.equal(await run(),null);
});
