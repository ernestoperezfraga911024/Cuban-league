'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {normalizeMatchday} = require('../scripts/mister-market/matchday-normalize.cjs');
const {participants} = require('../data.json');
const catalog = require('../catalog/players.json');
const {withdrawal} = require('../league-roster.js');
const {summarize} = require('../mister-import-core.js');

// Synthetic binding order independent of the ranking. No live session or API.
const ids = ('13314107 5014980 14549454 5003988 10341686 4987333 4776132 5004779 7070583 ' +
  '14549388 15362521 13316533 12110474 8622640 8622570 12110346 4776436 10309333 7070670').split(' ');
const directory = [...ids, withdrawal.misterId].map((id,i) => ({
  id, participantId:participants[i].id, name:participants[i].name
}));
const byPosition = Object.fromEntries(['PT','DF','MC','DL'].map(pos => [pos,
  catalog.players.filter(p => p.active !== false && p.mister_id && p.position === pos)]));
const clubIds = new Map(catalog.clubs.map(c => [c.id, c.mister_id]));
const matchday = 16, gameweekId = 4057;
const options = {matchday, managers:directory, provisional:false};
const sum = lineup => summarize(lineup, lineup.reduce((n,p) => n + p.displayedPoints,0));
function recalculate(manager) { Object.assign(manager, sum(manager.lineup)); }
function fixture() {
  const managers = [...ids].reverse().map((misterManagerId,i) => {
    const lineup = [['DL',3],['MC',4],['DF',3],['PT',1]].flatMap(([position,n]) =>
      byPosition[position].slice(i*n, (i+1)*n)).map((p,j) => ({
        slotNumber:j+1, misterPlayerId:String(p.mister_id), playerName:p.display_name,
        fullName:p.full_name, misterClubId:String(clubIds.get(p.club_id)), position:p.position,
        displayedPoints:j===0?9:j===1?0:1, isCaptain:j===0, captainMultiplier:j===0?3:1,
        status:j===1?'did-not-play':'scored', didPlay:j!==1,
        goals:j===0?1:0, cleanSheet:j===10?1:0, redCard:j===4?1:0
      }));
    return {misterManagerId, name:'alias '+i, ...sum(lineup)};
  });
  const players = managers[0].lineup.map(({misterPlayerId, playerName, position}) =>
    ({misterPlayerId, playerName, position, points:3}));
  return {schemaVersion:3, season:'2026/27', league:{id:'649733'}, matchday, gameweekId,
    source:'mister.mundodeportivo.com', managers, provisional:false, officialXi:{matchday, gameweekId, players}};
}

test('19 IDs, panel order, Mister tiebreak order, goals, XI and captain points survive unchanged', async () => {
  const capture = fixture(), original = structuredClone(capture);
  const {rows, playerGoals, officialXi, pending, digest} = await normalizeMatchday(capture, options);
  assert.deepEqual(capture, original);
  assert.match(digest,/^[a-f0-9]{64}$/);
  assert.equal(rows.length,19);
  assert.equal(pending,0);
  for (const [i,r] of rows.entries()) {
    assert.equal(r.mister_rank,19-i);
    assert.equal(r.participant_name,directory[i].name);
    assert.equal(r.misterManagerId,directory[i].id);
    assert.deepEqual([r.season,r.matchday,r.published,r.has_postponed_matches],['2026/27',16,true,false]);
    assert.deepEqual([r.points,r.goals,r.clean_sheets,r.red_cards,r.negative_balance_no_score],[18,1,1,1,false]);
    assert.equal(r.lineup.length,11);
    const captain = r.lineup[0];
    assert.equal(captain.is_captain,true);
    assert.equal(captain.captain_multiplier,3);
    assert.equal(captain.displayed_points,9);
    assert.equal(playerGoals.players[captain.player_id],1);
    assert.equal(playerGoals.players[r.lineup[1].player_id],0);
  }
  assert.equal(Object.keys(playerGoals.players).length,209);
  assert.equal(officialXi.players.length,11);
  assert.equal(officialXi.players[0].points,3);
  assert.equal(officialXi.players[0].playerId,rows[18].lineup[0].player_id);
  assert.equal(officialXi.gameweekId,playerGoals.gameweekId);
});

test('provisional can come from the calendar alone, or all 209 can still be pending', async () => {
  const capture = fixture(), opts = {...options, provisional:true};
  const partial = await normalizeMatchday(capture, opts);
  assert.equal(partial.officialXi,null);
  assert.equal(partial.pending,0);
  assert.ok(partial.rows.every(r => r.has_postponed_matches));
  for (const team of capture.managers) {
    for (const p of team.lineup) Object.assign(p, {status:'pending', didPlay:null, displayedPoints:0,
      goals:0, redCard:0, cleanSheet:0});
    recalculate(team);
  }
  capture.provisional = true;
  delete capture.officialXi;
  const waiting = await normalizeMatchday(capture,opts);
  assert.equal(waiting.pending,209);
  assert.deepEqual(waiting.playerGoals.players,{});
  await assert.rejects(normalizeMatchday(capture,options),/matchday_pending/);
  capture.provisional = false;
  await assert.rejects(normalizeMatchday(capture,opts),/matchday_pending/);
});

test('explicit negative balance has no XI, empty slots cost four and neither creates a scorer', async () => {
  const capture = fixture();
  Object.assign(capture.managers[0],summarize([],0,true));
  const team = capture.managers[1];
  team.lineup[2] = {slotNumber:3, isEmpty:true, playerName:'Posición vacía', position:'DL',
    displayedPoints:-4, isCaptain:false, captainMultiplier:1, status:'empty', didPlay:null,
    goals:0, cleanSheet:0, redCard:0};
  recalculate(team);
  const {rows, playerGoals} = await normalizeMatchday(capture,options);
  assert.deepEqual(rows[18].lineup,[]);
  assert.equal(rows[18].negative_balance_no_score,true);
  assert.equal(rows[18].points,0);
  assert.equal(rows[17].points,13);
  assert.equal(rows[17].lineup[2].player_id,'empty-slot-03');
  assert.equal(Object.keys(playerGoals.players).length,197);
  team.lineup[2].displayedPoints = 0;
  recalculate(team);
  await assert.rejects(normalizeMatchday(capture,options),/matchday_empty_slot/);
});

test('timestamps and aliases ignored, unchanged totals cannot hide a moved red card, scorer or tiebreak', async () => {
  const capture = fixture();
  const digest = async () => (await normalizeMatchday(capture,options)).digest;
  const original = await digest();
  capture.capturedAt = '2026-12-15T15:32:00Z';
  capture.managers[0].name = 'otro nombre';
  const alternate = {...options, managers:[...directory.slice(0,19)].reverse()};
  assert.equal((await normalizeMatchday(capture,alternate)).digest,original);
  const lineup = capture.managers[0].lineup;
  lineup[4].redCard = 0; lineup[5].redCard = 1;
  const moved = await digest();
  assert.notEqual(moved,original);
  lineup[0].goals = 0; lineup[2].goals = 1;
  const scorer = await digest();
  assert.notEqual(scorer,moved);
  capture.managers.reverse();
  const reversed = await digest();
  assert.notEqual(reversed,scorer);
  capture.officialXi.players[0].points++;
  assert.notEqual(await digest(),reversed);
});

test('invalid league, standings, bindings, metrics, catalogue and final XI stop publication', async () => {
  const changes = [
    p => p.league.id = '978196',
    p => p.matchday++,
    p => p.season = '2025/26',
    p => p.managers.pop(),
    p => p.managers[0].misterManagerId = p.managers[1].misterManagerId,
    p => p.managers[0].misterManagerId = withdrawal.misterId,
    (p,o) => o.managers[0].participantId = o.managers[1].participantId,
    (p,o) => o.managers[0].name = 'UNKNOWN',
    p => p.managers[0].points++,
    p => p.managers[0].negativeBalanceNoScore = true,
    p => p.managers[0].goals++,
    p => p.managers[0].lineup[0].redCard = null,
    p => p.managers[0].lineup[1].displayedPoints = null,
    p => p.managers[0].lineup[0].captainMultiplier = 4,
    p => p.managers[0].lineup[2].misterClubId = '9999999',
    p => p.managers[0].lineup[10].position = 'MC',
    p => p.managers[0].lineup[10].cleanSheet = null,
    p => p.managers[0].lineup.pop(),
    p => delete p.officialXi,
    p => p.officialXi.gameweekId++,
    p => p.officialXi.players.pop()
  ];
  for (const alter of changes) {
    const capture = fixture(), opts = structuredClone(options);
    alter(capture,opts);
    await assert.rejects(normalizeMatchday(capture,opts),/matchday_/,String(alter));
  }
});
