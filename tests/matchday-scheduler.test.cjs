'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {gzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const marketFixture=require('./helpers/market-fixture.cjs');
const {officialDates}=require('../scripts/mister-market/matchday-fixtures.cjs');
const {participants}=require('../data.json');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replaceAll('\r\n','\n');
const migrations='supabase/migrations/';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const ids='4776132 4776436 4987333 5003988 5004779 5014980 7070583 7070670 8622570 8622640 10309333 10341686 12110346 12110474 13314107 13316533 14549388 14549454 15362521 15362531'.split(' ');
const managers=ids.map((id,i)=>({id,participantId:i+1,name:participants.find(p=>p.id===i+1).name}));

function packet(day,final,rev=0){
  const context={season:'2026/27',leagueId:'649733',matchday:day,gameweekId:4041+day};
  const playerGoals={...context,players:{}};
  const rows=managers.slice(0,19).map(({id,name},i)=>{
    const lineup='PT DF DF DF DF MC MC MC DL DL DL'.split(' ').map((position,k)=>{
      const number=i*11+k,player_id='player-'+number;
      const played=day!==23||final||number<44;
      if(played)playerGoals.players[player_id]=k===9?1:0;
      return {slot_number:k+1,player_id,player_name:'Test '+number,club_id:'club',club_name:'Club',position,
        displayed_points:played?(k===9?10:5):0,is_captain:k===9,captain_multiplier:k===9?2:1};
    });
    return {participant_name:name,season:context.season,matchday:day,published:true,
      misterManagerId:id,mister_rank:i+1,points:lineup.reduce((sum,p)=>sum+p.displayed_points,0),
      goals:lineup[9].displayed_points?1:0,red_cards:i===0?rev:0,clean_sheets:lineup[0].displayed_points?1:0,
      negative_balance_no_score:false,has_postponed_matches:!final,lineup};
  });
  const officialXi=final?{...context,players:rows[0].lineup.map((p,k)=>({
    playerId:p.player_id,misterPlayerId:String(k+1),playerName:p.player_name,points:5,position:p.position
  }))}:null;
  const capture={rows,playerGoals,officialXi,pending:final?0:day===23?165:0};
  return {...capture,digest:sha(JSON.stringify(capture))};
}

function report(day,done,phase,final=false){
  const date=day===23 && done===2?'2026-12-02':day===17?'2026-12-21':officialDates[day];
  const games=Array.from({length:10},(_,i)=>({home:'home'+i,away:'away'+i,
    kickoff:i<done?date+'T20:00:00Z':null,
    status:i<done?'finished':phase==='postponed'?'postponed':'scheduled'}));
  return {day,phase,final,games,read:done>0};
}

function reading(day,final,rev=0){
  return {day,capture:packet(day,final,rev),reports:[report(day,10,'verifying',final)]};
}

async function setup(db){
  const q=async(sql,args=[])=>(await db.query(sql,args)).rows[0];
  const clock=async at=>q("select set_config('tests.miami_time',$1,false)",[at]);
  const at=async offset=>q("select set_config('tests.miami_time',(private.test_now()+$1::interval)::text,false)",[offset]);
  const rpc=async(action,run,data,hash='a'.repeat(40))=>
    (await q('select public.mister_market_worker($1,$2,$3,$4) result',[action,run,hash,JSON.stringify(data)])).result;
  const process=async(days,data)=>(await q('select private.process_matchday_reports($1::integer[],$2::jsonb) result',
    [days,JSON.stringify(data)])).result;
  // No network, real calendar or credentials. Only these external services are stubs.
  const email=read('supabase-setup.sql').match(/[a-z0-9.]+@gmail\.com/i)[0];
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema extensions; create schema vault; create schema cron; create schema net;
    create table auth.users(id uuid primary key default gen_random_uuid(),email text);
    insert into auth.users(email) values('${email}');
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
    create function extensions.digest(bytea,text) returns bytea language sql as $$select sha256($1)$$;
    create table public.forecast_history_public(team text,season text,status text,kickoff_at timestamptz);
    create table vault.decrypted_secrets(id uuid default gen_random_uuid(),name text,decrypted_secret text);
    insert into vault.decrypted_secrets(name,decrypted_secret) values ('session','test-only'),
      ('mister_market_github_dispatch_token','fake-dispatch-credential-not-valid');
    create table net.sent(id bigserial primary key,url text,body jsonb,headers jsonb);
    create table net._http_response(id bigint,status_code integer,timed_out boolean,error_msg text,content text);
    create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds integer default 15000)
      returns bigint language sql as $$insert into net.sent(url,body,headers) values($1,$2,$3) returning id$$;
    create table cron.job(jobid bigserial primary key,jobname text unique,schedule text,command text);
    create function cron.schedule(jobname text,schedule text,command text) returns bigint language sql as $$
      insert into cron.job(jobname,schedule,command) values($1,$2,$3) returning jobid$$;
  `);
  for(const file of ['supabase-setup.sql',
    ...[57,59,65,114,116,124].map(n=>fs.readdirSync(root).find(f=>f.startsWith('SUPABASE-V'+n+'-'))),
    'supabase-v163-negative-balance.sql','supabase-v170-cup-mister-order.sql']){
    let sql=read(file);
    if(file.startsWith('SUPABASE-V124'))sql=sql.split('do $$\ndeclare\n  existing_job record;')[0]
      .replace(/^create extension[^;]*;/gm,'')+'\ncommit;';
    await db.exec(sql);
  }
  // Substitute a database clock in this disposable database only. No production
  // endpoint receives a timestamp. Relative increments straddle midnight and 06:30.
  await db.exec(`create function private.test_now() returns timestamptz language sql stable as $$
    select current_setting('tests.miami_time')::timestamptz$$;`);
  await clock('2026-12-21T19:30:00-05:00');
  const apply=async suffix=>{
    const file=fs.readdirSync(path.join(root,migrations)).find(f=>f.endsWith('_'+suffix+'.sql'));
    assert.ok(file,suffix);
    await db.exec(read(migrations+file).replace(/^create extension .*;$/gm,'')
      .replace(/\b(?:now|clock_timestamp)\(\)/gi,'private.test_now()'));
  };
  for(const suffix of ['mister_market_archive','mister_market_automation','mister_market_scheduler',
    'mister_official_xi','official_xi_portraits','mister_player_goals',
    'mister_market_director','mister_market_director_display','director_reports','director_mister_points',
    'director_mister_scores','director_scoring_engine','director_league_sports','matchday_compare','matchday_publication'])
    await apply(suffix);
  const market=marketFixture();
  market.managers=managers;
  market.history.events=[];
  market.capturedAt='2026-12-21T23:00:00Z';
  for(const player of market.players)if(player.ownerId)player.ownerId=ids[Number(player.ownerId)-1];
  const bytes=Buffer.from('{"offline":true}'),compressed=gzipSync(bytes);
  const {revision}=(await q('select mister_market.stage($1,$2,$3,$4) result',
    [compressed,sha(bytes),bytes.length,JSON.stringify(market)])).result;
  await q('select mister_market.publish($1)',[revision]);
  await q(`update mister_market.worker_config set enabled=true,latest_archive=$1,public_key='test',
    vault_key=(select id from vault.decrypted_secrets where name='session'),sealed_session='{}'`,[sha(compressed)]);
  await db.exec("update mister_market.scheduler_config set enabled=true,dispatch_mode='sync'");
  // Seed the baseline before installing the watch. Simulate a real imported J16
  // and a previously published 2/10 J23, with 44 individual goal observations.
  for(const day of [16,23]){
    const capture=packet(day,day===16);
    await q(`insert into public.matchday_stats(season,matchday,participant_name,points,goals,clean_sheets,
      red_cards,mister_rank,lineup,has_postponed_matches,published)
      select '2026/27',$1,participant_name,points,goals,clean_sheets,red_cards,mister_rank,lineup,has_postponed_matches,true
      from jsonb_to_recordset($2) s(participant_name text,points int,goals int,clean_sheets int,
      red_cards int,mister_rank int,lineup jsonb,has_postponed_matches boolean)`,[day,JSON.stringify(capture.rows)]);
    const milestone={matchdayDate:day===23?'2026-12-04':officialDates[day],isMonthEnd:false,isYearEnd:false,
      playerGoals:capture.playerGoals.players,...(capture.officialXi?{officialXi:capture.officialXi}:{})};
    await q("insert into public.matchday_milestones(season,matchday,matchday_date) values('2026/27',$1,$2)",
      [day,milestone.matchdayDate]);
    await q(`insert into public.matchday_change_log(season,matchday,action,milestone_tracked,after_milestone,after_snapshot,created_at)
      values('2026/27',$1,'publish',true,$2,$3,'2026-12-15T12:00Z')`,
      [day,JSON.stringify(milestone),JSON.stringify(capture.rows)]);
    await q("insert into private.matchday_write_state(season,matchday) values('2026/27',$1)",[day]);
  }
  return {q,clock,at,rpc,process,apply,revision};
}

test('private matchday scheduler with the existing market clock and worker',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const {q,clock,at,rpc,process,apply,revision}=await setup(db);
  const ticket=async day=>{
    assert.equal((await q('select private.request_matchday($1) status',[day])).status,'requested');
    const {body,url}=await q('select body,url from net.sent order by id desc limit 1');
    assert.match(url,/\/actions\/workflows\/mister-market-sync\.yml\/dispatches$/);
    assert.equal(body.ref,'main');
    assert.equal(body.inputs.mode,day===null?'sync':'test');
    assert.match(body.inputs.dispatch_id,/^matchday-[0-9a-f-]{36}$/);
    return body.inputs.dispatch_id.slice(9);
  };
  const begin=(run,matchJob,mode='test')=>rpc('begin',run,{matchJob,mode,event:'workflow_dispatch'});
  const job=id=>q('select run_id,completed_at,error_code,outcome from private.matchday_jobs where id=$1',[id]);
  const watch=day=>q('select * from private.matchday_watch where day=$1',[day]);
  const stats=day=>q(`select count(*)::int n, bool_or(has_postponed_matches) pending,
    sum(red_cards)::int red,count(distinct mister_rank)::int ranks from public.matchday_stats
    where season='2026/27' and published and matchday=$1`,[day]);
  const milestones=day=>q(`select matchday_date::text as nominal,is_month_end as month,is_year_end as year
    from public.matchday_milestones where season='2026/27' and matchday=$1`,[day]);
  const phase=async day=>(await q("select public.matchday_phase(s) phase from public.matchday_stats s where matchday=$1 limit 1",[day])).phase;
  const activate=()=>q('select private.activate_matchdays() ok');
  await apply('matchday_worker');
  await apply('matchday_scheduler');
  await apply('matchday_isolation');
  await t.test('starts disabled, tracks all remaining rounds and preserves the existing early J23',async()=>{
    assert.equal((await q('select private.request_matchday() status')).status,'off');
    await assert.rejects(activate(),/pilot_required/);
    await assert.rejects(process([17],reading(17,false)),/matchday_disabled/);
    assert.equal((await q("select schedule from cron.job where jobname='cuban-league-matchdays-2627'")).schedule,'*/5 * * * *');
    assert.equal((await q('select count(*)::int n from net.sent')).n,0);
    const dates=(await db.query('select nominal::text nominal from private.matchday_watch order by day')).rows;
    assert.deepEqual(dates.map(d=>d.nominal),officialDates.slice(17));
    const early=await watch(23);
    assert.equal(early.phase,'advanced');
    assert.equal(early.played,2);
    assert.ok(early.revision);
    assert.equal((await watch(17)).revision,null);
    await assert.rejects(q('select private.request_matchday(18)'),/unsupported_pilot/);
    for(const role of ['anon','authenticated','service_role']){
      await db.exec('set role '+role);
      try {
        for(const sql of ['select private.request_matchday(16)','select private.activate_matchdays()',
          "select private.process_matchday_reports(array[17],'{}')",'select * from private.matchday_jobs',
          'select * from private.matchday_watch','update private.matchday_settings set enabled=true'])
          await assert.rejects(q(sql),/permission denied/);
        if(role!=='service_role')await assert.rejects(rpc('begin','100:1',{}),/permission denied/);
      } finally {await db.exec('reset role');}
    }
  });
  await t.test('both parity jobs compare all slots, do not publish or reuse a run, and reject wrong credentials',async()=>{
    const snapshot=await watch(23);
    for(const day of [16,23]){
      await at('1 minute');
      const run=day+':1',matchJob=await ticket(day);
      assert.equal((await q('select private.request_matchday(16) status')).status,'in_progress');
      await assert.rejects(begin(run,matchJob,'sync'),/invalid_matchday_dispatch/);
      // A native market cron arriving at 19:30 is ignored before the job gate.
      assert.equal((await rpc('begin',run,{mode:'test',matchJob,event:'schedule'})).reason,'outside_slot');
      await db.exec('set role service_role');
      try{
        const state=await begin(run,matchJob);
        assert.equal(state.test,true);
        assert.equal(state.targets[0].day,day);
        assert.equal(state.managers.length,20);
        assert.ok(!('archive' in state));
        await assert.rejects(begin('200:1',matchJob),/invalid_matchday_dispatch/);
        await assert.rejects(rpc('finish',run,{}),/wrong_job/);
        await assert.rejects(rpc('finish',run,{matchJob,day:17}),/pilot_day_mismatch/);
        await assert.rejects(rpc('finish',run,{matchJob,day},'b'.repeat(40)),/stale_matchday_worker/);
        const packetData={matchJob,day,capture:packet(day,day===16)};
        const result=await rpc('finish',run,packetData);
        assert.equal(result.matched,true,JSON.stringify(result));
        assert.equal(result.slots,209);
        assert.equal(result.playerGoals,day===16?209:44);
        assert.equal(result.officialXi,day===16?11:0);
        await assert.rejects(rpc('finish',run,packetData),/invalid_matchday_job/);
      } finally {await db.exec('reset role');}
      assert.equal((await job(matchJob)).error_code,null);
      if(day===16)await assert.rejects(activate(),/pilot_required/);
    }
    await at('1 minute');
    const matchJob=await ticket(16);
    await begin('300:1',matchJob);
    const bad=packet(16,true,1);
    const result=await rpc('finish','300:1',{matchJob,day:16,capture:bad});
    assert.equal(result.matched,false);
    assert.equal(result.redCardDiffs,1);
    assert.equal((await job(matchJob)).error_code,'pilot_mismatch');
    // An earlier success is superseded by a newer mismatch on that same day.
    await assert.rejects(activate(),/pilot_required/);
    assert.equal((await stats(16)).red,0);
    assert.deepEqual(await watch(23),snapshot);
    assert.equal((await q('select count(*)::int n from public.matchday_change_log')).n,2);
    await at('1 minute');
    const recovered=await ticket(16);
    await begin('301:1',recovered);
    await rpc('finish','301:1',{matchJob:recovered,day:16,capture:packet(16,true)});
    assert.equal((await activate()).ok,true);
    await assert.rejects(activate(),/activation_unavailable/);
  });
  await t.test('10/10 on Monday evening stays provisional across UTC midnight with no awards',async()=>{
    const matchJob=await ticket(null);
    const state=await begin('400:1',matchJob,'sync');
    assert.equal(state.test,false);
    assert.equal(state.targets.length,22);
    const data=reading(17,false);
    for(const {day} of state.targets.slice(1))data.reports.push(day===23?report(23,2,'advanced'):report(day,0,'waiting'));
    const result=await rpc('finish','400:1',{matchJob,...data});
    assert.deepEqual(result,{day:17,published:true,status:'verifying'});
    assert.deepEqual(await stats(17),{n:19,ranks:19,red:0,pending:true});
    assert.deepEqual(await milestones(17),{nominal:'2026-12-20',month:false,year:false});
    assert.equal(await phase(17),'verifying');
    assert.equal(await phase(23),'advanced');
    assert.deepEqual(await milestones(23),{nominal:'2026-12-04',month:false,year:false});
    const w=await watch(17);
    assert.equal(w.confirmed_on.toISOString().slice(0,10),'2026-12-21');
    assert.equal(w.next_at.toISOString(),'2026-12-22T11:30:00.000Z');
    await assert.rejects(process([17],reading(17,true)),/closure_not_due/);
    await assert.rejects(process([17],reading(17,false)),/stale_provisional/);
    await clock('2026-12-22T06:29:59-05:00');
    assert.equal((await q('select private.request_matchday() status')).status,'not_due');
    await assert.rejects(process([17],reading(17,true)),/closure_not_due/);
    assert.equal((await watch(17)).candidate,null);
  });
  await t.test('fresh following-day reads, kickoff checks, detail changes and full 30-minute spacing',async()=>{
    await at('1 second');
    const moved=reading(17,true);
    moved.reports[0].games[9].kickoff='2026-12-22T08:00:00Z';
    await assert.rejects(process([17],moved),/closure_not_due/);
    const matchJob=await ticket(null);
    const state=await begin('401:1',matchJob,'sync');
    assert.deepEqual(state.targets,[{day:17,phase:'verifying',played:10,confirmedOn:'2026-12-21'}]);
    const result=await rpc('finish','401:1',{matchJob,...reading(17,true)});
    assert.deepEqual(result,{day:17,published:false,status:'confirming'});
    const first=await watch(17);
    assert.equal(first.candidate_at.toISOString(),'2026-12-22T11:30:00.000Z');
    await at('29 minutes 59 seconds');
    assert.equal((await process([17],reading(17,true))).published,false);
    assert.equal((await watch(17)).candidate_at.toISOString(),first.candidate_at.toISOString());
    await at('1 second');
    // A changed red card with the very same team points must restart the clock.
    assert.equal((await process([17],reading(17,true,1))).status,'confirming');
    assert.notEqual((await watch(17)).candidate,first.candidate);
    assert.equal((await stats(17)).red,0);
    await at('29 minutes 59 seconds');
    assert.equal((await process([17],reading(17,true,1))).published,false);
    assert.equal((await milestones(17)).year,false);
    await at('1 second');
    const finalJob=await ticket(null);
    await begin('402:1',finalJob,'sync');
    assert.deepEqual(await rpc('finish','402:1',{matchJob:finalJob,...reading(17,true,1)}),
      {status:'closed',published:true,day:17});
    assert.deepEqual(await milestones(17),{nominal:'2026-12-20',month:true,year:true});
    assert.deepEqual(await stats(17),{n:19,ranks:19,red:1,pending:false});
    assert.equal(await phase(17),'closed');
    await assert.rejects(process([17],reading(17,true,1)),/round_already_closed/);
    assert.equal((await q('select count(*)::int n from public.matchday_change_log where matchday=17')).n,2);
    assert.equal((await stats(23)).pending,true);
  });
  await t.test('an incomplete calendar, wrong target and edited draft cannot publish or advance the watch',async()=>{
    await clock('2027-01-05T09:00-05:00');
    const partial={day:18,capture:packet(18,false),reports:[report(18,9,'postponed')]};
    const malformed=structuredClone(partial);
    malformed.reports[0].games.pop();
    await assert.rejects(process([18],malformed),/bad_fixtures/);
    await assert.rejects(process([18,18],partial),/invalid_round_plan/);
    await assert.rejects(process([19],partial),/invalid_round_plan/);
    await assert.rejects(process([18],{...partial,day:19}),/wrong_matchday/);
    assert.equal((await stats(18)).n,0);
    assert.equal((await process([18],partial)).status,'postponed');
    assert.equal(await phase(18),'postponed');
    const late=reading(18,false);
    late.reports[0].games[9].kickoff='2027-01-04T20:00Z';
    await db.exec("insert into public.matchday_drafts(season,matchday,participant_name,points) values ('2026/27',18,'Ernesto',99)");
    await assert.rejects(process([18],late),/manual_draft/);
    assert.equal((await watch(18)).played,9);
    await db.exec('delete from public.matchday_drafts');
    assert.equal((await process([18],late)).status,'verifying');
    // Completion first observed after the date of kickoff still requires a new day.
    const final=reading(18,true);
    final.reports[0].games=late.reports[0].games;
    await assert.rejects(process([18],final),/closure_not_due/);
    await at('1 day');
    assert.equal((await process([18],final)).status,'confirming');
    await at('30 minutes');
    await db.exec("update private.matchday_write_state set write_revision=gen_random_uuid() where matchday=18");
    await assert.rejects(process([18],final),/revision_changed/);
    assert.equal((await stats(18)).pending,true);
    assert.equal(await phase(18),null);
  });
  await t.test('queued changes retry separately and failure leaves valid data untouched',async()=>{
    await clock('2027-02-08T09:00-05:00');
    const other=report(23,10,'verifying');
    const data=reading(19,false);
    data.reports.push(other);
    assert.equal((await process([19,23],data)).status,'verifying');
    const early=await watch(23);
    assert.equal(early.played,2);
    assert.equal(early.next_at.toISOString(),'2027-02-08T14:05:00.000Z');
    const queued=await process([23],{day:null,capture:null,reports:[{day:23,phase:'retry'}]});
    assert.equal(queued.status,'idle');
    assert.equal((await watch(23)).failures,1);
    assert.equal((await stats(23)).pending,true);
    const active=await ticket(null);
    await begin('500:1',active,'sync');
    await rpc('fail','500:1',{matchJob:active,code:'bad format with private content'});
    assert.equal((await job(active)).error_code,'capture_failed');
    assert.equal((await stats(17)).red,1);
    assert.equal((await stats(16)).red,0);
  });
  await t.test('a regular market or Director run keeps its original lease and dispatch path',async()=>{
    for(const [run,options] of [['310:1',{}],['311:1',{points:'score_sample'}]]){
      const state=await rpc('begin',run,{mode:'test',event:'workflow_dispatch',...options});
      assert.ok(state.archive);
      assert.equal(state.pointMode,options.points);
      assert.equal((await q('select private.request_matchday(16) status')).status,'worker_busy');
      await rpc('fail',run,{code:'intentional_test_stop'});
    }
  });
  await t.test('J23 replaces the advance once, belongs to February and leaves December awards intact',async()=>{
    const december=await milestones(17);
    await at('45 minutes');
    assert.equal((await process([23],reading(23,false))).status,'verifying');
    assert.deepEqual(await milestones(23),{nominal:'2027-02-07',month:false,year:false});
    await clock('2027-02-09T06:30:00-05:00');
    assert.equal((await process([23],reading(23,true))).status,'confirming');
    await at('30 minutes');
    assert.equal((await process([23],reading(23,true))).status,'closed');
    assert.deepEqual(await stats(23),{n:19,ranks:19,red:0,pending:false});
    assert.deepEqual(await milestones(17),december);
    assert.equal((await q(`select sum(points)::int n from public.matchday_stats where matchday=23`)).n,19*60);
    assert.equal((await q(`select count(*)::int n from public.matchday_change_log
      where matchday=23 and action='correction'`)).n,2);
  });
  await t.test('only the selected failing day backs off, another due round runs immediately',async()=>{
    await db.exec(`update private.matchday_watch set next_at=private.test_now()+interval '1 hour' where phase<>'closed';
      update private.matchday_watch set next_at=private.test_now(),failures=0,last_error=null,
        candidate=repeat('f',64),candidate_at=private.test_now() where day in (20,21)`);
    const first=await ticket(null);
    const state=await begin('510:1',first,'sync');
    assert.deepEqual(state.targets.map(t=>t.day),[20,21]);
    const untouched=await watch(21);
    const failure={matchJob:first,code:'matchday_manual_draft'};
    for(const day of [22,17,999,'20',20.5]){
      await assert.rejects(rpc('fail','510:1',{...failure,day}),/invalid_matchday_failure_day/);
    }
    assert.equal((await job(first)).completed_at,null);
    await rpc('fail','510:1',{...failure,day:20});
    const deferred=await watch(20);
    assert.equal(deferred.failures,1);
    assert.equal(deferred.last_error,'matchday_manual_draft');
    assert.equal(deferred.next_at.toISOString(),'2027-02-09T12:30:00.000Z');
    assert.equal(deferred.candidate,null);
    assert.equal(deferred.candidate_at,null);
    assert.deepEqual(await watch(21),untouched);
    const second=await ticket(null);
    const ready=await begin('511:1',second,'sync');
    assert.deepEqual(ready.targets.map(t=>t.day),[21]);
    assert.equal((await rpc('finish','511:1',{matchJob:second,...reading(21,false)})).published,true);
    assert.deepEqual(await watch(20),deferred);
    assert.equal((await stats(20)).n,0);
    assert.equal((await stats(21)).n,19);
  });
  await t.test('expired leases cannot write and a missed run can be recovered without changing past results',async()=>{
    await at('2 hours');
    const stale=await ticket(null);
    await begin('600:1',stale,'sync');
    await at('31 minutes');
    await assert.rejects(rpc('finish','600:1',{matchJob:stale,...reading(23,true)}),/stale_matchday_worker/);
    const current=await ticket(null);
    assert.equal((await job(stale)).error_code,'lease_expired');
    await begin('601:1',current,'sync');
    assert.equal((await q("select status from mister_market.worker_runs where run_id='600:1'")).status,'expired');
    await assert.rejects(rpc('fail','600:1',{matchJob:stale,code:'late'}),/invalid_matchday_job/);
    await rpc('fail','601:1',{matchJob:current,code:'read_timeout'});
    assert.equal((await job(current)).error_code,'read_timeout');
    assert.equal(await phase(23),'closed');
    await clock('2027-07-02T12:00:00-04:00');
    assert.equal((await q('select private.request_matchday() status')).status,'season_over');
    await assert.rejects(process([38],reading(38,true)),/matchday_disabled/);
  });
  assert.equal((await q('select revision from public.mister_market_public')).revision,revision);
});
