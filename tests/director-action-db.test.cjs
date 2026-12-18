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
  await run('update private.league_backup_state set restore_generation=gen_random_uuid()');
  await tick();assert.equal((await state()).active,false);assert.deepEqual(await feed(),[]);
  expected.actionHistory.rounds=[];
  assert.deepEqual(await packets(),{packet:expected,scoring:expected});
});
