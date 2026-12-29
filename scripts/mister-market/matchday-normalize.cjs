'use strict';
const {readFileSync} = require('node:fs');
const {Script} = require('node:vm');
const {fail, hash} = require('./core.cjs');
const core = require('../../mister-import-core.js');
const roster = require('../../league-roster.js');
const data = roster.project(require('../../data.json'));
const {season, leagueId} = roster.withdrawal;
const participants = data.participants.filter(p => p.active !== false);

// Run the local, versioned admin importer without booting its browser UI, auth or
// persistence. Only source files from this checkout are compiled. Captures are data.
const source = file => readFileSync(require.resolve('../../' + file), 'utf8');
const catalogScript = new Script(source('player-catalog.js'), {filename:'player-catalog.js'});
const adminSource = source('admin.js');
const boot = /\bboot\(\);\s*\}\)\(\);\s*$/;
if (!boot.test(adminSource)) fail('matchday_import_contract_changed');
const adminScript = new Script(adminSource.replace(boot, `
  return {state, normalizeMisterPayload, importedRowData, playerGoalsForDraft, officialXiForDraft};
})();`), {filename:'admin.js'});

async function adminFor(matchday, bindings, catalog) {
  const window = {CUBAN_LEAGUE_SUPABASE:{season}, CubanMisterImportCore:core, addEventListener(){}};
  const localStorage = {getItem:key => key === 'cuban-mister-participants:' + season + ':' + leagueId
    ? JSON.stringify(bindings) : null};
  catalogScript.runInNewContext({window, document:{addEventListener(){}}, fetch:async path => {
    if (path !== 'catalog/players.json') fail('matchday_catalog_path');
    return {ok:true, json:async () => catalog || require('../../catalog/players.json')};
  }});
  const admin = adminScript.runInNewContext({window, localStorage});
  Object.assign(admin.state, {participants, matchday, catalog:await window.CubanLeaguePlayerCatalog.load()});
  return admin;
}

function verifiedBindings(managers, captured) {
  if (data.currentSeason !== season || !Array.isArray(managers) || !Array.isArray(captured)
      || !roster.isRemaining(captured.map(m => ({id:m?.misterManagerId})))) fail('matchday_roster');
  const active = managers.filter(m => m?.id !== roster.withdrawal.misterId);
  if (managers.length > 20 || !active.every(m => m && typeof m.id === 'string') || !roster.isRemaining(active)
      || new Set(active.map(m => m.participantId)).size !== participants.length
      || active.some(m => !participants.some(p => p.id === m.participantId && p.name === m.name))) {
    fail('matchday_bindings');
  }
  // The live nicknames and table order can change. Neither identifies a participant.
  return Object.fromEntries(active.map(m => [m.id, m.name]));
}

function checkSlot(p, index) {
  if (p.slotNumber !== index + 1 || typeof p.isCaptain !== 'boolean'
      || (!p.isCaptain && p.captainMultiplier !== 1)
      || !Number.isSafeInteger(p.displayedPoints * 2) || !Number.isFinite(p.displayedPoints)
      || !Number.isSafeInteger(p.goals) || p.goals < 0 || p.goals > 999
      || ![0,1].includes(p.cleanSheet) || ![0,1].includes(p.redCard)
      || (p.position !== 'PT' && p.cleanSheet)) fail('matchday_invalid_slot');
  if (p.status === 'empty') {
    if (p.isEmpty !== true || p.misterPlayerId || p.displayedPoints !== -4 || p.isCaptain
        || p.didPlay !== null || p.goals || p.cleanSheet || p.redCard) fail('matchday_empty_slot');
  } else {
    if (p.isEmpty || !/^[1-9]\d*$/.test(p.misterPlayerId) || !/^[1-9]\d*$/.test(p.misterClubId)
        || typeof p.playerName !== 'string' || !p.playerName.trim()) fail('matchday_player_identity');
    if (p.status === 'scored') {
      if (p.didPlay !== true) fail('matchday_play_status');
    } else if (!['pending','did-not-play'].includes(p.status)
        || p.didPlay !== (p.status === 'pending' ? null : false)
        || p.displayedPoints !== 0 || p.goals || p.cleanSheet || p.redCard) fail('matchday_play_status');
  }
}

function checkTeam(manager) {
  const {lineup, points, negativeBalanceNoScore:negative} = manager;
  if (!Array.isArray(lineup) || typeof negative !== 'boolean' || !Number.isSafeInteger(points)
      || lineup.length !== (negative ? 0 : 11)) fail('matchday_incomplete_team');
  lineup.forEach(checkSlot);
  let totals;
  try { totals = core.summarize(lineup, points, negative); }
  catch { fail('matchday_invalid_team'); }
  // The cards already include the captain multiplier. A discrepancy tolerated as
  // a manual review warning must block an unattended publication.
  if (Math.abs(lineup.reduce((sum,p) => sum + p.displayedPoints, 0) - points) > 0.01
      || ['goals','redCards','cleanSheets'].some(field => totals[field] !== manager[field])) {
    fail('matchday_totals_mismatch');
  }
}

async function normalizeMatchday(payload, {matchday, managers, provisional, catalog}) {
  if (typeof provisional !== 'boolean' || !Number.isInteger(matchday) || matchday < 1 || matchday > 38
      || payload?.schemaVersion !== 3 || payload.source !== 'mister.mundodeportivo.com'
      || payload.season !== season || payload.league?.id !== leagueId || payload.matchday !== matchday
      || !Number.isSafeInteger(payload.gameweekId) || payload.gameweekId < 1 || payload.gameweekId > 9999999999) {
    fail('matchday_context');
  }
  const bindings = verifiedBindings(managers, payload.managers);
  let pending = 0;
  const detail = payload.managers.map(manager => {
    checkTeam(manager);
    // Preserve the individual evidence in the digest even when a correction
    // leaves the participant's totals and the displayed points unchanged.
    return [manager.misterManagerId, manager.lineup.map(p => {
      if (p.status === 'pending') pending++;
      return [p.misterPlayerId, p.status, p.goals, p.redCard, p.cleanSheet];
    })];
  });
  // A postponed fixture can affect none of the 19 starting elevens. Only the
  // caller (which checks all fixtures and the clock) may authorize finality.
  if (payload.provisional !== (pending > 0) || (!provisional && pending)) fail('matchday_pending');
  if (!provisional && !payload.officialXi) fail('matchday_xi_pending');
  const admin = await adminFor(matchday, bindings, catalog);
  let rows, playerGoals, officialXi;
  try {
    const teams = admin.normalizeMisterPayload(payload, payload.gameweekId);
    rows = teams.map(team => ({season, matchday, ...admin.importedRowData(team),
      misterManagerId:payload.managers[team.misterRank - 1].misterManagerId,
      has_postponed_matches:provisional, published:true}));
    playerGoals = admin.playerGoalsForDraft(payload, teams)
      ?? {season, matchday, leagueId, gameweekId:payload.gameweekId, players:{}};
    officialXi = provisional ? null : admin.officialXiForDraft(payload, teams);
  } catch { fail('matchday_admin_rejected'); }
  if (!provisional && !officialXi) fail('matchday_invalid_xi');
  if (rows.some(r => bindings[r.misterManagerId] !== r.participant_name)) {
    fail('matchday_identity_mismatch');
  }
  const digest = hash({rows, playerGoals, officialXi, detail});
  return structuredClone({rows, playerGoals, officialXi, digest, pending});
}

module.exports = {normalizeMatchday};
