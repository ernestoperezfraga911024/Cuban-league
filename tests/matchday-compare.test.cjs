'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {PGlite} = require('@electric-sql/pglite');
const {readFileSync} = require('node:fs');
const read = name => readFileSync(require.resolve('../supabase/migrations/'+name+'.sql'),'utf8');

// Only the relations needed by the actual public getter functions. Fixtures and
// every mutation live in the disposable database, never in a linked project.
async function setup(db) {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private;
    create table public.mister_market_public (season text,league_id text,visible boolean,payload jsonb);
    create table public.matchday_stats (season text, matchday integer, participant_name text, points integer,
      goals integer, clean_sheets integer, red_cards integer, mister_rank integer, published boolean,
      negative_balance_no_score boolean, has_postponed_matches boolean, lineup jsonb);
    create table public.matchday_change_log (id serial,season text,matchday integer,undone boolean default false,
      created_at timestamptz default now(),after_milestone jsonb);
  `);
  await db.exec(read('20261119170338_official_xi_portraits'));
  const goals = read('20261119180500_mister_player_goals');
  await db.exec(goals.slice(goals.indexOf('create or replace function public.player_goals(')));
  await db.exec(read('20261216145000_matchday_compare'));
}

function fixture(day) {
  const ctx = {season:'2026/27',matchday:day,leagueId:'649733',gameweekId:4041+day};
  const goals = {};
  const rows = Array.from({length:19},(_,i) => ({
    season:ctx.season, matchday:day, published:true, participant_name:'Test team '+i, misterManagerId:String(900+i),
    points:day===23 && i>=4 ? 0 : 12, goals:0, clean_sheets:0, red_cards:0, mister_rank:i+1,
    negative_balance_no_score:false, has_postponed_matches:day===23,
    lineup:Array.from({length:11},(_,j) => {
      const player_id = 'player-'+(i*11+j), played = day===16 || i<4;
      if (played) goals[player_id] = 0;
      return {slot_number:j+1, player_id, club_id:'club-'+i, position:j===0?'PT':j<=4?'DF':j<=8?'MC':'DL',
        is_captain:j===10, captain_multiplier:j===10?2:1, displayed_points:played?(j===10?2:1):0};
    })
  }));
  const players = rows[0].lineup.map((s,j) => ({
    playerId:s.player_id,misterPlayerId:String(500+j),position:s.position,points:5+j
  }));
  return {rows, playerGoals:{...ctx,players:goals}, officialXi:day===23?null:{...ctx,players},
    pending:day===23?165:0,digest:'f'.repeat(64)};
}

async function publish(db, packet) {
  await db.query(`insert into public.matchday_stats select * from jsonb_populate_recordset(
    null::public.matchday_stats,$1::jsonb)`,[JSON.stringify(packet.rows)]);
  const {season,matchday,players} = packet.playerGoals;
  await db.query('insert into public.matchday_change_log(season,matchday,after_milestone) values ($1,$2,$3)',
    [season,matchday,JSON.stringify({playerGoals:players,...(packet.officialXi && {officialXi:packet.officialXi})})]);
}

test('J16/J23 reference parity checks in a read-only transaction with no API grants', async () => {
  const db = new PGlite();
  try {
    await setup(db);
    const full = fixture(16), partial = fixture(23);
    const managers = full.rows.map(r => ({name:r.participant_name,id:r.misterManagerId}));
    await db.query("insert into public.mister_market_public values ('2026-27','649733',true,$1)",
      [JSON.stringify({managers})]);
    await publish(db,full);
    await publish(db,partial);
    await db.exec('begin read only');
    const access = await db.query(`select p.provolatile, p.prosecdef,
      has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute')
        or has_function_privilege('service_role',p.oid,'execute') as exposed
      from pg_proc p where p.oid='private.compare_matchday_capture(integer,jsonb)'::regprocedure`);
    assert.deepEqual(access.rows,[{provolatile:'s',prosecdef:false,exposed:false}]);
    async function compare(packet,day=16) {
      const result = await db.query('select private.compare_matchday_capture($1,$2) as report',
        [day,JSON.stringify(packet)]);
      const {report} = result.rows[0];
      assert.ok(Object.values(report).every(v => typeof v === 'boolean' || Number.isSafeInteger(v)));
      return report;
    }
    for (const p of [full,partial]) {
      const day = p.playerGoals.matchday;
      const changed = structuredClone(p);
      changed.rows.reverse();
      changed.rows.forEach(r => r.lineup.reverse().forEach(slot => Object.assign(slot,
        {player_name:'Cosmetic',club_name:'Alias',photo:'photo.png'})));
      changed.officialXi?.players.reverse().forEach(z => {z.playerName='Alternate name';});
      const report = await compare(changed,day);
      assert.equal(report.matched,true,JSON.stringify(report));
      assert.equal(report.participants,19);
      assert.equal(report.slots,209);
      assert.equal(report.playerGoals,day===16?209:44);
      assert.equal(report.officialXi,day===16?11:0);
    }
    const variants = [
      ['participantDiffs',p=>p.rows[1].misterManagerId='900'],
      ['participantDiffs',p=>p.rows.pop()],
      ['rankDiffs',p=>p.rows[1].mister_rank++],
      ['statusDiffs',p=>p.rows[1].has_postponed_matches=true],
      ['statusDiffs',p=>p.rows[1].negative_balance_no_score=true],
      ['pointDiffs',p=>p.rows[1].points++],
      ['goalDiffs',p=>p.rows[1].goals++],
      ['redCardDiffs',p=>p.rows[1].red_cards++],
      ['cleanSheetDiffs',p=>p.rows[1].clean_sheets++],
      ['captainDiffs',p=>p.rows[1].lineup[10].captain_multiplier=3],
      ['captainDiffs',p=>p.rows[1].lineup[10].is_captain=false],
      ['lineupDiffs',p=>p.rows[1].lineup[4].club_id='other'],
      ['lineupDiffs',p=>p.rows[1].lineup[4].position='MC'],
      ['lineupDiffs',p=>p.rows[1].lineup[4].player_id='other'],
      ['slotPointDiffs',p=>p.rows[1].lineup[4].displayed_points++],
      ['officialXiDiffs',p=>p.officialXi.players[1].points++],
      ['officialXiDiffs',p=>p.officialXi.players[1].misterPlayerId='999'],
      ['playerGoalDiffs',p=>delete p.playerGoals.players['player-0']],
      ['playerGoalDiffs',p=>p.playerGoals.players['player-208']=0,partial],
      ['statusDiffs',p=>p.rows[1].has_postponed_matches=false,partial],
      ['officialXiDiffs',p=>p.officialXi=full.officialXi,partial]
    ];
    for (const [counter, change, src=full] of variants) {
      const p = structuredClone(src);
      change(p);
      const report = await compare(p,p.playerGoals.matchday);
      assert.equal(report.matched,false,String(change));
      assert.ok(report[counter] > 0,counter);
    }
    assert.equal((await compare(full,17)).matched,false);
    assert.equal((await compare({rows:null})).matched,false);
    assert.equal((await compare({...full,pending:1})).matched,false);
    assert.equal((await compare({...partial,officialXi:{}},23)).matched,false);
    await db.exec('rollback');
  } finally { await db.close(); }
});
