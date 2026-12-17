'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite'),fs=require('node:fs');
const migration=fs.readFileSync(require.resolve('../supabase/migrations/20261217222000_director_price_days.sql'),'utf8');

test('solo el último precio publicado de la tarde, historial limitado y publicación independiente',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const query=async(sql,...args)=>(await db.query(sql,args)).rows;
  const history=()=>query('select day::text,prices from public.director_price_days order by day');
  const capture=(at,value,visible=true,league='649733',season='2026-27')=>
    query('insert into public.mister_market_public values ($1,$2,$3,$4,$5)',league,season,at,visible,
      {players:[{id:'7',value,ownerId:'1',clause:50000000}],managers:[{name:'Owner'}]});
  await db.exec(`
    create schema mister_market;
    create role anon; create role authenticated; create role service_role;
    create table public.mister_market_public(league_id text,season text,captured_at timestamptz,visible bool,payload jsonb);
    set test.clock='2026-12-17 21:00Z';
  `);
  await capture('2026-12-16 15:00Z',4731000);
  await capture('2026-12-17 12:00Z',5700000,false);
  await db.exec(migration.replaceAll('now()',"(current_setting('test.clock')::timestamptz)"));
  assert.deepEqual(await history(),[{day:'2026-12-16',prices:{7:4731000}}]);
  await capture('2026-12-17 10:59Z',4770000);
  await capture('2026-12-17 12:00Z',4999000,true,'other');
  await capture('2026-12-17 12:00Z',4999000,true,'649733','2025-26');
  assert.equal((await history()).length,1);
  await capture('2026-12-17 11:00Z',4900000);
  assert.equal((await history())[1].prices[7],4900000);
  await capture('2026-12-17 17:00Z',4941000,false);
  assert.equal((await history())[1].prices[7],4900000);
  await db.exec("update public.mister_market_public set visible=true where captured_at='2026-12-17 17:00Z'");
  await capture('2026-12-17 14:00Z',4930000);
  assert.deepEqual((await history())[1],{day:'2026-12-17',prices:{7:4941000}});
  await capture('2026-12-10 15:00Z',4400000);
  await capture('2026-12-11 15:00Z',4500000);
  await capture('2026-12-18 14:00Z',5000000);
  for(const role of ['anon','authenticated']){
    await db.exec('set role '+role);
    assert.deepEqual((await history()).map(r=>r.day),['2026-12-11','2026-12-16','2026-12-17']);
    await assert.rejects(query('update public.director_price_days set prices=null'),/permission denied/);
    await assert.rejects(query('delete from public.director_price_days'),/permission denied/);
    await assert.rejects(query('insert into public.director_price_days default values'),/permission denied/);
    await db.exec('reset role');
  }
  await db.exec('alter table public.director_price_days add constraint unavailable check (false) not valid');
  await capture('2026-12-17 20:30Z',5100000,false);
  await db.exec("update public.mister_market_public set visible=true where captured_at='2026-12-17 20:30Z'");
  assert.equal((await query("select visible from public.mister_market_public where captured_at='2026-12-17 20:30Z'"))[0].visible,true);
  assert.equal((await history()).find(x=>x.day==='2026-12-17').prices[7],4941000);
});
