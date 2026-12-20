'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const sql=fs.readFileSync(require.resolve('../scripts/mister-market/matchday-hour.sql'),'utf8');
test('reloj por partido, revisión diaria, cierres, cambios de marcador y reprogramación sin red',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 const one=async(q,args=[])=>(await db.query(q,args)).rows[0];
 const setTime=at=>db.query("select set_config('simulation.at',$1,false)",[at]);
 await db.exec(`
  create role anon;create role authenticated;
  create schema private;create schema net;create schema cron;create schema cl_monitor;create schema mister_market;
  create function public.test_now() returns timestamptz language sql stable as $$select current_setting('simulation.at')::timestamptz$$;
  create table net._http_response(id bigint,content text,created timestamptz,status_code int,timed_out boolean);
  create sequence net.ids;
  create function net.http_get(url text,headers jsonb,timeout_milliseconds int) returns bigint language sql as $$select nextval('net.ids')$$;
  create table cron.job(jobname text,active boolean);
  create function cron.schedule(n text,s text,c text) returns bigint language sql as $$insert into cron.job values(n,true) returning 1::bigint$$;
  create table private.matchday_settings(singleton boolean,enabled boolean);insert into private.matchday_settings values(true,true);
  create table private.matchday_watch(day int primary key,nominal date,phase text,played int,confirmed_on date,digest text,candidate text,
   candidate_at timestamptz,next_at timestamptz,revision uuid,generation uuid,failures int,last_error text,last_checked timestamptz,fixtures jsonb);
  create table private.matchday_jobs(id uuid,test_day int,days int[],requested_at timestamptz,
    request_id bigint,run_id text,started_at timestamptz,completed_at timestamptz,sha text,outcome jsonb,error_code text);
  create function private.request_matchday() returns text language sql as $$select 'requested'::text$$;
  create function cl_monitor.day_rule(field text) returns text language sql as $$select case when field='time' then '18:30' else '30' end$$;
  create function cl_monitor.next_review(t timestamp) returns timestamptz language sql as $$
    select (t::date + case when t::time>=time '18:30' then 1 else 0 end + time '18:30') at time zone 'America/New_York'$$;
  create table private.publications(d int,month_cut boolean,winter boolean);
  create function private.publish_automatic_matchday(d int,c jsonb,nominal date,m boolean,y boolean,gen uuid,rev uuid)
    returns jsonb language sql as $$insert into private.publications values(d,m,y) returning jsonb_build_object('writeRevision',gen_random_uuid())$$;
 `);
 await setTime('2026-12-20T15:10:00Z');
 await db.exec(sql.replace(/\bnow\(\)/g,'public.test_now()'));
 const fixtures=Array.from({length:10},(_,i)=>({home:'h'+i,away:'a'+i,kickoff:'2026-12-19T13:00:00Z',status:'finished'}));
 fixtures[8]={home:'rayo-vallecano',away:'malaga',kickoff:'2026-12-20T13:00:00Z',status:'scheduled'};
 fixtures[9]={home:'celta-vigo',away:'atletico-madrid',kickoff:'2026-12-20T15:15:00Z',status:'scheduled'};
 await db.query("insert into private.matchday_watch(day,phase,played,next_at,generation,failures,fixtures) values(17,'playing',8,'2026-12-20 23:30+00',gen_random_uuid(),0,$1)",[JSON.stringify(fixtures)]);
 const tick=async()=> (await one('select private.matchday_clock_tick() as s')).s;
 const read=()=>one("select phase,played,next_at,confirmed_on,failures from private.matchday_watch where day=17");
 const publish=(phase,final=false,digest='a')=>one("select private.process_matchday_without_actions(array[17],$1) as receipt",
   [JSON.stringify({day:17,reports:[{day:17,phase,games:fixtures,final}],capture:{pending:0,officialXi:final?{}:null,rows:[{has_postponed_matches:!final,lineup:[]}],playerGoals:{matchday:17,players:{}},digest:digest.repeat(64)}})]).then(x=>x.receipt);
 assert.equal(await tick(),'watching');
 const match={time:fixtures[8].kickoff,status:'FullTime',subscription:{slug:'laliga-easports-2026'},gameweek:{week:17},
  slug:'temporada-2026-2027-laliga-ea-sports-rayo-vallecano-malaga-cf-17',home_score:3,away_score:2,
  period_started:{SecondHalf:{stop:'2026-12-20T14:55:59Z'}}};
 const html=m=>'<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:{statusCode:200,match:m}}})+'</script>';
 const parse=m=>one('select private.matchday_stop($1,$2,17,$3,public.test_now()) as stop',[html(m),match.slug,match.time]);
 assert.equal((await parse({...match,status:'SecondHalf'})).stop,null);
 assert.equal((await parse({...match,slug:'other'})).stop,null);
 assert.equal((await parse({...match,gameweek:{week:18}})).stop,null);
 assert.equal((await parse({...match,period_started:{}})).stop.toISOString(),'2026-12-20T15:10:00.000Z');
 await db.query('insert into net._http_response select request_id,$1,public.test_now(),200,false from private.matchday_clocks',[html(match)]);
 await setTime('2026-12-20T15:55:58Z');
 assert.equal(await tick(),'watching');
 const windows=await one('select due from private.matchday_windows where home=$1',[fixtures[8].home]);
 assert.equal(windows.due.toISOString(),'2026-12-20T15:55:59.000Z');
 fixtures[8].status='finished';fixtures[9].status='live';
 await assert.rejects(publish('playing'),/matchday_before_hour/);
 await setTime('2026-12-20T15:56:00Z');assert.equal(await tick(),'requested');
 assert.equal((await publish('playing')).published,true);assert.equal((await read()).played,9);
 assert.equal((await read()).next_at.toISOString(),'2026-12-20T23:30:00.000Z');
 assert.equal(await tick(),'watching');
 const panel=(await one('select cl_monitor.matchday_clocks() as status')).status;
 assert.equal(panel.active,true);assert.ok(panel.games.find(g=>g[1]==='rayo-vallecano')[7]);
 await setTime('2026-12-20T18:14:00Z');
 fixtures[9].status='finished';
 await db.exec("insert into private.matchday_clocks(generation,day,home,away,kickoff,ended_at) select generation,day,home,away,kickoff,'2026-12-20T17:14:00Z' from private.matchday_windows where home='celta-vigo'");
 assert.equal(await tick(),'requested');
 assert.equal((await publish('verifying')).published,true);
 assert.equal((await read()).next_at.toISOString(),'2026-12-20T23:30:00.000Z');
 await assert.rejects(publish('verifying',true),/closure_not_due/);
 await setTime('2026-12-20T23:30:00Z');
 assert.equal((await publish('verifying')).status,'unchanged');
 assert.equal((await read()).next_at.toISOString(),'2026-12-21T11:30:00.000Z');
 await setTime('2026-12-21T11:29:59Z');await assert.rejects(publish('verifying',true),/closure_not_due/);
 await setTime('2026-12-21T11:30:01Z');assert.equal((await publish('verifying',true)).status,'confirming');
 await setTime('2026-12-21T12:00:05Z');assert.equal((await publish('verifying',true,'b')).status,'confirming');
 await setTime('2026-12-21T12:30:04Z');assert.equal((await publish('verifying',true,'b')).status,'confirming');
 await setTime('2026-12-21T12:30:06Z');assert.equal((await publish('verifying',true,'b')).status,'closed');
 assert.deepEqual(await one('select count(*)::int as n,count(*) filter(where month_cut and winter)::int as prizes from private.publications'),{n:3,prizes:1});
 await assert.rejects(publish('verifying',true,'b'),/round_already_closed/);
});
