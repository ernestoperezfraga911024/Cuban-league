'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const migration=fs.readFileSync(require.resolve('../supabase/migrations/20261217235500_director_action_closures.sql'),'utf8');
test('acciones · cierre definitivo, reintentos acotados, publicación única y restauración sin red',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const q=async(sql,...args)=>(await db.query(sql,args)).rows[0];
  const run=sql=>db.exec(sql);
  await run(`
    create schema private;create schema cron;create role anon;create role authenticated;create role service_role;
    create table cron.job(name text primary key,schedule text,command text);
    create function cron.schedule(text,text,text) returns bigint language sql as $$
      insert into cron.job values($1,$2,$3) returning 1::bigint $$;
    create table private.matchday_watch(day int primary key,phase text,played int,fixtures jsonb,
      revision uuid,generation uuid,last_checked timestamptz,candidate text,digest text);
    create table private.matchday_write_state(season text,matchday int,write_revision uuid,updated_at timestamptz);
    create table private.league_backup_state(state_key text,restore_generation uuid);
    create table private.matchday_settings(enabled boolean);
    create table public.matchday_stats(season text,matchday int,mister_rank int,published boolean,has_postponed_matches boolean);
    create table public.matchday_drafts(season text,matchday int);
    create table private.matchday_milestone_drafts(season text,matchday int);
    create table public.mister_market_public(league_id text,season text,visible boolean,payload jsonb);
    create table private.director_scorecards(id text primary key,club text,read_at timestamptz,card jsonb);
    create table private.director_scoring(singleton boolean primary key,packet jsonb);
    create table public.director_league_sports(scoring jsonb);
    insert into private.director_scoring values(true,'{"cards":{"1":"17:7s:2"}}');
    insert into public.director_league_sports select packet from private.director_scoring;
    create function private.mirror() returns trigger language plpgsql as $$
      begin update public.director_league_sports set scoring=new.packet;return new;end $$;
    create trigger mirror after update of packet on private.director_scoring for each row execute function private.mirror();
    create function private.process_matchday_reports(p_days int[],p_data jsonb) returns jsonb language sql as $$
      select p_data->'receipt' $$;
    revoke all on function private.process_matchday_reports(int[],jsonb) from public;
    create function private.director_due_cards() returns jsonb language sql as $$ select null::jsonb $$;
    revoke all on function private.director_due_cards() from public;
    create table cron.calls(id bigserial,targets jsonb);
    create function private.dispatch_director_scores() returns bigint language plpgsql as $$
      declare req bigint;begin
        if current_setting('test.fail',true)='yes' then raise exception 'offline';end if;
        insert into cron.calls(targets) values(private.director_due_cards()) returning id into req;return req;
      end $$;
    insert into private.matchday_settings values(true);
    insert into private.matchday_watch values(17,'verifying',10,null,gen_random_uuid(),gen_random_uuid(),'2026-12-22Z','stamp',null);
    insert into private.matchday_write_state select '2026/27',day,revision,last_checked from private.matchday_watch;
    insert into private.league_backup_state select 'league',generation from private.matchday_watch;
    insert into public.matchday_stats select '2026/27',17,n,true,false from generate_series(1,19) n;`);
  await run(migration);
  const job=await q('select * from cron.job');
  assert.equal(job.schedule,'*/5 * * * *');
  const tick=()=>run(job.command);
  const state=()=>q('select *, (select count(*) from cron.calls)::int calls from private.director_action_days');
  const feed=async()=> (await q('select private.director_action_feed() data')).data.rounds;
  for(const role of ['anon','authenticated','service_role']){
    const grants=await q(`select
      bool_or(has_function_privilege($1,p.oid,'execute')) as exec,
      has_table_privilege($1,'private.director_action_days','select,insert,update,delete') as days,
      has_table_privilege($1,'private.director_action_details','select,insert,update,delete') as details
      from pg_proc p where pronamespace='private'::regnamespace and proname like '%action%'`,role);
    assert.deepEqual(grants,{exec:false,days:false,details:false});
  }
  assert.deepEqual(await q(`select private.director_action_flags('["unknown"]') unknown_icon,
    private.director_action_flags('[]') empty_icons, private.director_action_metrics(
      '{"minutes":0,"xg":0,"sofa":11,"rec":"4","club":5,"lost":91,"saves":0,"secret":"ignored"}') measures`),
    {unknown_icon:null,empty_icons:'',measures:{xg:0,saves:0}});
  const teams='athletic-club atletico-madrid fc-barcelona real-betis celta-vigo deportivo-la-coruna espanyol getafe levante malaga rayo-vallecano real-madrid real-sociedad sevilla valencia villarreal elche alaves osasuna racing-santander'.split(' ');
  const games=Array.from({length:10},(_,i)=>({home:teams[2*i],away:teams[2*i+1],status:'finished',kickoff:'2026-12-20T15:00:00.000Z'}));
  const fixtures=games=>q('update private.matchday_watch set fixtures=$1::jsonb',JSON.stringify(games));
  const report=async status=>{
    const receipt={status,day:17,published:status==='closed'};
    const actionDetails={1:{club:1,tackles:3,lost:0,secret:'ignored'},2:{club:1,rec:receipt.published?4:2}};
    const {result}=await q('select private.process_matchday_reports(array[17],$1) result',
      {receipt,reports:[{day:17,final:true,actionDetails}]});
    assert.deepEqual(result,receipt);
  };
  await fixtures(games);
  await report('confirming');await tick();assert.equal(await state(),undefined);
  await run("update private.matchday_watch set phase='closed',digest=candidate,candidate=null");
  await report('closed');
  assert.deepEqual((await q('select details from private.director_action_details')).details,{'1':{club:'1',tackles:3,lost:0}});
  for(const bad of [games.slice(1),[{...games[0],home:teams[2]},...games.slice(1)],
    [{...games[0],status:'postponed'},...games.slice(1)]]){
    await fixtures(bad);await tick();assert.equal(await state(),undefined);
  }
  await fixtures(games);
  await run("delete from public.matchday_stats where mister_rank=19");
  await tick();assert.equal(await state(),undefined);
  await run("insert into public.matchday_stats values('2026/27',17,19,true,false);insert into public.matchday_drafts values('2026/27',17)");
  await tick();assert.equal(await state(),undefined);
  await run(`delete from public.matchday_drafts;
    update public.matchday_stats set has_postponed_matches=true where mister_rank=19`);
  await tick();assert.equal(await state(),undefined);
  await run(`update public.matchday_stats set has_postponed_matches=false;
    insert into private.matchday_milestone_drafts values('2026/27',17)`);
  await tick();assert.equal(await state(),undefined);
  await run(`delete from private.matchday_milestone_drafts;
    insert into private.director_scorecards
    select row_number() over(order by code,n)::text,label,'2026-12-22 02:00Z',
      jsonb_build_object('rows',jsonb_build_array(jsonb_build_array(17,7,opponent::text,'played','jersey','[]'::jsonb)))
    from private.matchday_watch w,private.director_action_sides(w.fixtures),generate_series(1,11) n;
    insert into private.director_scorecards values
      ('221','Athletic Club','2026-12-22 02:00Z','{"rows":[[17,2,"2","played","bench",["events-sub_in"]]]}'),
      ('222','Athletic Club','2026-12-22 02:00Z','{"rows":[[17,null,"2","played","injury",[]]]}');
    insert into public.mister_market_public select '649733','2026-27',true,
      jsonb_build_object('players',jsonb_agg(jsonb_build_object('id',id,'club',club)))
      from private.director_scorecards where club<>'Osasuna';`);
  await tick();assert.deepEqual(await feed(),[]);assert.equal((await state()).calls,0);
  await run(`update public.mister_market_public set payload=(select jsonb_build_object('players',
    jsonb_agg(jsonb_build_object('id',id,'club',club))) from private.director_scorecards);
    update private.director_scorecards set read_at='2026-12-21Z' where id='1';set test.fail='yes';`);
  await tick();assert.equal((await state()).last_error,'P0001');
  await run("set test.fail='no'");await tick();assert.equal((await state()).calls,0);
  for(const [i,minutes] of [45,120,360,1440].entries()){
    await run("update private.director_action_days set next_try=now()-interval '1 minute'");
    await tick();await tick();
    const s=await state();
    assert.equal(s.attempts,i+1);assert.equal(s.calls,i+1);assert.deepEqual(await feed(),[]);
    assert.ok(s.pending_ids.includes('1')&&s.pending_ids.every(id=>Number(id)<=11||id==='221'||id==='222'));
    assert.deepEqual((await q('select targets from cron.calls where id=$1',i+1)).targets,s.pending_ids);
    assert.ok((await q("select abs(extract(epoch from next_try-now())-$1::int)<30 ok from private.director_action_days",minutes*60)).ok);
  }
  await run("update private.director_action_days set next_try=now()-interval '1 minute'");
  await run("update private.director_action_days set dispatch_until=now()-interval '1 minute'");
  await tick();assert.equal((await state()).calls,4);
  assert.equal((await q('select private.director_due_cards() ids')).ids,null);
  await run(`update private.director_scorecards set read_at='2026-12-22 03:00Z',
    card='{"rows":[[17,7,"2","played","jersey",["events-goal","events-goal"]]],"summary":{"extra":{"d":17,"sofa":8.3}}}' where id='1'`);
  await tick();
  const done=await state(),rounds=await feed();
  assert.equal(rounds.length,1);assert.equal(rounds[0].day,17);assert.equal(done.ai_calls,0);
  assert.equal(Object.values(done.players).filter(r=>r[3]==='s').length,220);
  assert.deepEqual(done.players['1'],[1,2,7,'s','gg',{sofa:8.3,tackles:3,lost:0}]);
  assert.deepEqual(done.players['221'],[1,2,2,'b','i']);assert.equal(done.players['222'],undefined);
  await tick();assert.deepEqual(await state(),done);assert.deepEqual(await feed(),rounds);
  const packets=()=>q('select packet,scoring from private.director_scoring,public.director_league_sports');
  const expected={cards:{1:'17:7s:2'},actionHistory:{version:1,rounds}};
  assert.deepEqual(await packets(),{packet:expected,scoring:expected});
  // Upgrade the live ledger. An actual missing *market identity* can be isolated.
  // A missing or stale expected scorecard must still fail.
  await run(`alter table public.director_league_sports add column season text default '2026-27';
    alter table public.director_league_sports add column calendar jsonb;
    update public.director_league_sports set calendar=jsonb_build_array(jsonb_build_object(
      'day',18,'kickoff',date_trunc('second',now()+interval '3 days')));
    create table public.forecast_history_public(team text,season text,matchday int,home text,away text,
       visible boolean,status text,official_starters jsonb);
    create schema net;create schema vault;
    create table vault.decrypted_secrets(name text,decrypted_secret text);
    insert into vault.decrypted_secrets values('mister_market_github_dispatch_token','test');
    create table net._http_response(id bigint,status_code integer,content text);
    create function net.http_get(url text,timeout_milliseconds int) returns bigint language sql as $$
      select 45::bigint $$;
    create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds int) returns bigint
      language sql as $$ select 40::bigint $$;`);
  const upgrade=fs.readFileSync(require.resolve('../supabase/migrations/20261222174823_director_training.sql'),'utf8');
  await run(upgrade.replace("now()>='2027-07-01T00:00Z'",'false'));
  const ready=async()=> (await q(`select jsonb_typeof(private.director_action_snapshot(day,fixtures,
    closed_at,revision,generation)->'players')='object' ok from private.director_action_days`)).ok;
  assert.equal(await ready(),true);
  await run(`delete from private.director_scorecards where id='11'`);
  assert.equal(await ready(),false);
  await run(`update public.mister_market_public set payload=jsonb_set(payload,'{players}',
    (select jsonb_agg(p) from jsonb_array_elements(payload->'players') p where p->>'id'<>'11'))`);
  assert.equal(await ready(),false);
  await run(`insert into public.forecast_history_public select 'athletic-club','2026-27',17,'athletic-club',
    'atletico-madrid',true,'evaluated',jsonb_agg(jsonb_build_object('id',i)) from generate_series(1,11) i`);
  assert.equal(await ready(),true);
  await run(`update private.director_scorecards set read_at='2026-12-21Z' where id='1'`);
  assert.equal(await ready(),false);
  await run(`update private.director_scorecards set read_at='2026-12-22 03:00Z' where id='1';
    update private.director_action_days set players=(players-'11')||(
      select jsonb_object_agg(i::text,'[1,2,3,"b","i"]'::jsonb) from generate_series(230,320) i)`);
  await run('select private.sync_director_training();select private.sync_director_training()');
  assert.deepEqual(await q('select attempts,dispatch_id::int,request_id::int from private.director_training'),
    {attempts:1,dispatch_id:40,request_id:45});
  const {packet}=await q(`select jsonb_build_object('season','2026-27','day',17,'stamp',ready_at,
    'sha',repeat('a',40),'batch',private.director_training_batch(),'separate','{}'::jsonb,
    'metrics',(select jsonb_object_agg(k,jsonb_build_array(v->0,v->1,v->3,'{"sofa":6.5,"tackles":0}'::jsonb))
       from jsonb_each(players) t(k,v)),
    'model',jsonb_build_object('season','2026-27','day',18,'training',2000,'starts',3735,'matches',172,
       'generatedAt',ceil(extract(epoch from now())*1000),
       'cut',extract(epoch from (private.director_training_target()->>'kickoff')::timestamptz)*1000,
       'model',jsonb_build_object('actions','[0,0,0,0,0,0]'::jsonb,'context','[0,0,0,0,0,0]'::jsonb,
        'teams',(select jsonb_object_agg(i::text,'[1,1]'::jsonb) from generate_series(1,20) i)),
       'players',(select jsonb_object_agg(k,'{"pos":"DF","role":"CT","n":10,"club":"athletic-club",
        "opp":"real-madrid","actions":4,"context":3,"signal":{},"stats":{}}'::jsonb) from jsonb_each(players) t(k,v))))
       packet from private.director_action_days`);
  const install=p=>q('select private.install_director_training($1) n',p);
  await assert.rejects(install({...packet,batch:'old'}),/wrong_closure/);
  await assert.rejects(install({...packet,model:{...packet.model,day:19}}),/invalid_model/);
  const wrong=structuredClone(packet);wrong.metrics['2'][0]=17;
  await assert.rejects(install(wrong),/invalid_appearance/);
  const bad=structuredClone(packet);bad.metrics['2'][3].sofa=0;
  await assert.rejects(install(bad),/invalid_appearance/);
  await q('insert into net._http_response values(45,200,$1)',JSON.stringify(packet));
  await run('select private.sync_director_training()');
  const installed=await packets();
  assert.equal(installed.scoring.actionHistory.trained,17,JSON.stringify(await q('select last_error from private.director_training')));
  assert.deepEqual(installed.scoring,installed.packet);
  assert.equal(installed.scoring.actionHistory.model.day,18);
  assert.deepEqual(installed.scoring.actionHistory.rounds[0].players['1'],done.players['1']);
  assert.equal(installed.scoring.actionHistory.rounds[0].players['2'][5].sofa,6.5);
  assert.equal((await install(packet)).n,0);
  assert.equal((await q("select has_function_privilege('anon','private.install_director_training(jsonb)','execute') ok")).ok,false);
  await run('update private.league_backup_state set restore_generation=gen_random_uuid()');
  await tick();assert.equal((await state()).active,false);assert.deepEqual(await feed(),[]);
  Object.assign(expected.actionHistory,{rounds:[],closed:[],trained:null,model:null,batch:null});
  assert.deepEqual(await packets(),{packet:expected,scoring:expected});
});
