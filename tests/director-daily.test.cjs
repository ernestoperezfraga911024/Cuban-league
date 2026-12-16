'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
const {parse}=require('../scripts/director-suspensions.cjs');
const {verified,activeBans}=require('../director/suspensions.mjs');
const {readUpdates,dailyReview}=require('../director/daily.mjs');
const {compose}=require('../scripts/director-daily.cjs');
const now=Date.parse('2026-12-16T16:00Z'),at=new Date(now).toISOString();
const timing={day:17,kickoff:'2026-12-19T13:00Z',market_at:at};
const page=(name='Antonio Sivera')=>`<title>LaLiga 2026/27</title>
<link rel="canonical" href="https://www.futbolfantasy.com/laliga/sancionados/17">
<h1>Sancionados - Jornada 17</h1><span class="availability-header__date"></span>
<div class="lesionados_subwrapper"><section class="sancionados"><header><a href="/laliga/equipos/alaves">Alavés</a></header>
<div class="elemento sancionado"><a class="jugador" href="/jugadores/antonio-sivera">${name}</a>
<span class="sancion">Roja directa</span></div></section></div>`;
test('sanciones por temporada, jornada, club e identidad inequívoca sin inferir de tarjetas',()=>{
  const actual=parse(page(),17,at);
  assert.equal(actual.rows[0].player_id,'a-sivera');
  assert.ok(verified(actual,now));assert.equal(activeBans(actual,18,now),null);
  assert.ok(!verified({...actual,rows:actual.rows.concat(actual.rows)},now));
  assert.throws(()=>parse(page(),18,at),/wrong_round/);
  assert.throws(()=>parse(page().replace('2026/27','2025/26'),17,at),/wrong_round/);
  assert.throws(()=>parse(page().replace('Roja directa','Duda'),17,at),/invalid_card/);
  assert.throws(()=>parse(page(),17,at,['a','b'].map(id=>({id,club_id:'alaves',display_name:'A. Sivera'}))),/no_matching_ids/);
  assert.throws(()=>parse(page(),17,at,[{id:'x',club_id:'elche',display_name:'A. Sivera'}]),/no_matching_ids/);
});
test('lecturas sin sesión y sanción disponible sin respuesta de IA',async t=>{
  const data=parse(page(),17,at);
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'fetch',async(url,opts)=>{
    assert.equal(opts.credentials,'omit');
    if(String(url).includes('/director_daily'))throw Error('offline');
    return {ok:true,json:async()=>data};
  });
  const updates=await readUpdates({url:'https://example.test',publishableKey:'public'},new AbortController().signal);
  assert.equal(updates.daily,null);assert.deepEqual(updates.bans,data);
});
function fixture(){
  const teams=Array.from({length:19},(_,i)=>({participant:{id:i+1},result:{
    participantId:i+1,own:[{id:'1',value:1,price:1,base:2,chance:.9}],capturedAt:now,round:{day:17,start:Date.parse(timing.kickoff)}}}));
  const entries=teams.map(({participant:{id}})=>({id,reason:'Confirmar al jugador '+id,risk:'Opción de rotación',sources:[],captain:null,exclude:[]}));
  return {teams,entries};
}
test('lote único de 19, sin datos privados, sin decisiones caducadas o ajenas',()=>{
  const {teams,entries}=fixture(),group={...timing,teams};
  const live={...compose(group,entries),created_at:at};
  const r=teams[15].result;
  assert.equal(dailyReview(r,live,now).entry.id,16);
  assert.equal(dailyReview(r,live,now).applied,r);
  r.own[0].status='suspended';
  assert.equal(dailyReview(r,live,now).applied,null);
  assert.equal(dailyReview(r,{...live,day:18},now),null);
  assert.throws(()=>compose(group,entries.slice(1)),/require_19/);
  for(const bad of [{id:2},{balance:40},{exclude:['1']},{sources:['javascript:alert(1)']},{captain:'999'}]){
    assert.throws(()=>compose(group,[{...entries[0],...bad},...entries.slice(1)]));
  }
});
test('SQL · horario local, lote completo, sin duplicados y lectura pública limitada',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const migration=fs.readFileSync(require.resolve('../supabase/migrations/20261216001424_director_daily.sql'),'utf8');
  await db.exec(`create schema private;create role anon;create role authenticated;create role service_role;
    create table public.director_league_sports(season text,calendar jsonb);
    insert into public.director_league_sports values ('2026-27','[{"day":17,"kickoff":"2026-12-19T13:00Z"}]');
    create table public.mister_market_public(league_id text,season text,payload jsonb,visible boolean);
    insert into public.mister_market_public values ('649733','2026-27','{"capturedAt":"2026-12-16T16:00Z"}',true);
    create function private.fake_now() returns timestamptz language sql stable as $$
      select current_setting('test.clock')::timestamptz $$;
    set test.clock='2026-12-16T15:59Z';`);
  await db.exec(migration.replaceAll('now()','private.fake_now()'));
  const {teams,entries}=fixture(),batch=compose({...timing,teams},entries);
  const save=async obj=>(await db.query('select private.save_director_daily($1::jsonb) as n',[obj])).rows[0].n;
  await assert.rejects(save(batch),/outside_daily_window/);
  await db.exec("set test.clock='2026-12-16T16:00Z'");
  await assert.rejects(save({...batch,reports:batch.reports.slice(1)}),/require_19/);
  const leak=structuredClone(batch);leak.reports[0].balance=1;
  await assert.rejects(save(leak),/invalid_sports_record/);
  await assert.rejects(save({...batch,market_at:'2026-12-16T15:00Z'}),/stale_inputs/);
  assert.equal(await save(batch),19);assert.equal(await save(batch),0);
  await db.exec('set role anon');
  assert.equal((await db.query('select * from public.director_daily')).rows[0].reports.length,19);
  await assert.rejects(save(batch),/permission denied/);
  await assert.rejects(db.exec('delete from public.director_daily'),/permission denied/);
  await db.exec("set test.clock='2026-12-19T13:00Z'");
  assert.equal((await db.query('select * from public.director_daily')).rows.length,0);
});
