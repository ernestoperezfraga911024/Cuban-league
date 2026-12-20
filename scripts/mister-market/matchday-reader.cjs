'use strict';

// Read-only adapter for the Primera extension. No administrator page, publication
// credentials or persisted browser state are needed by the adapter.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ORIGIN, fail, MarketError } = require('./core.cjs');
const { waitStable } = require('./collector.cjs');
const { selectLeague } = require('./league-context.cjs');
const { extraActions } = require('./scorecard.cjs');
const { withdrawal, isRemaining } = require('../../league-roster.js');
const { validOfficialXiPlayers } = require('../../mister-import-core.js');
const extension = file => fs.readFileSync(path.join(__dirname, '../../mister-extension', file), 'utf8');
const coreSource = extension('mister-import-core.js');
const readerSource = extension('collector.js');

// Executed inside the page. Like the mobile importer, provide a lexical
// runtime to the unmodified extension, never replace the site's globals.
function bridge(job, core, extras) {
  let onMessage, ready, finish;
  const observations = [];
  if (job.deferredClubs?.length) {
    const deferred = new Set(job.deferredClubs);
    core.deferStatistics = club => deferred.has(club);
  }
  if (extras) {
    // Only observe a card the extension already opened. No additional clicks,
    // requests or waits. The core belongs to this lexical runtime alone.
    let clicked;
    const selector = '#overlay.show #popup-content [data-stats]';
    document.addEventListener('click', event => {
      clicked = event.target.closest?.('.team-lineup .lineup-starting a.lineup-player.btn-player-gw');
      if (clicked && document.querySelector(selector)) clicked = null;
    }, true);
    const statistics = core.statistics;
    core.statistics = (detailed, position) => {
      const result = statistics(detailed, position);
      const card = clicked;
      clicked = null;
      try {
        const week = String(job.discovery.gameweekId);
        const id = card?.dataset.id_player;
        const club = card?.querySelector('img.team-logo')?.src.match(/teams\/(\d+)/)?.[1];
        const buttons = [...document.querySelectorAll(selector)].filter(b => Number(b.dataset.id_gameweek) === job.discovery.gameweekId);
        const button = buttons[0];
        if (card?.dataset.id_gameweek !== week || !/^[1-9]\d{0,19}$/.test(id) || !/^[1-9]\d{0,19}$/.test(club)
            || buttons.length !== 1 || !(button.offsetWidth || button.offsetHeight || button.getClientRects().length)
            || button.closest('[hidden]') || getComputedStyle(button).visibility === 'hidden'
            || (button.getAttribute('data-marca_stats_rating_detailed_filtered') || '').length > 16384) return result;
        const raw = button.getAttribute('data-stats');
        let stats = null;
        if (raw && raw.length <= 16384) try { stats = JSON.parse(raw); } catch {}
        // Some popups only identify the gameweek. Reject any explicit mismatch.
        for (const source of [button.dataset, detailed, stats]) {
          if (!source) continue;
          for (const [key, expected] of Object.entries({id_player:id,id_gameweek:week,id_team:club,id_club:club}))
            if (Object.hasOwn(source,key) && String(source[key]) !== expected) return result;
        }
        const fields = extras(detailed, stats);
        if (fields.minutes > 0) observations.push([id, {club, ...fields}]);
      } catch {} // Optional evidence cannot block the official import.
      return result;
    };
  }
  const discovered = new Promise(resolve => { ready = resolve; });
  // A short block is the retry unit. Each block uses the same collector and
  // the same ordered table, with a new statistics cache. Never retain a failed XI.
  const runtime = {
    id: job.id,
    onMessage: { addListener(listener) { onMessage = listener; } },
    async sendMessage({type, input}) {
      if (type === 'MISTER_READY') return {ok: true, job};
      if (input?.id !== job.id) return {ok: false};
      if (type === 'DISCOVERED') {
        job.discovery = input.discovery;
        ready({
          discovery: job.discovery,
          table: () => standings(job.discovery.gameweekId),
          run(start, end, xi) {
            return new Promise(resolve => {
              observations.length = 0;
              finish = resolve;
              const discovery = {...job.discovery, managers:job.discovery.managers.slice(start,end)};
              const part = {...job, discovery, readOfficialXi:xi && !job.deferredClubs?.length};
              setTimeout(()=>onMessage({type:'RUN',job:part},{id:runtime.id},()=>{}),50);
            });
          }
        });
      }
      if (type === 'RESULT') finish(observations.length
        ? {...input.payload, observations} : input.payload);
      if (type === 'FAIL') {
        const reason = String(input.error || '');
        const failure = /leer la ficha|cerrar la ficha/.test(reason) ? 'stats_timeout'
          : /cargó la alineación/.test(reason) ? 'team_timeout'
          : /Formación ilegible|11 puestos/.test(reason) ? 'formation'
          : /identificar|liga activa|jornada activa/.test(reason) ? 'identity'
          : /no jugó|ilegible|puntos|puntua/i.test(reason) ? 'score'
          : /ficha estadística/.test(reason) ? 'stats_missing'
          : /capitán/i.test(reason) ? 'captain' : 'reader';
        ready(null); if (finish) finish({failure});
      }
      // PROGRESS and FAIL may contain private names. Never forward their text.
      return {ok: true};
    }
  };
  function standings(gameweekId) {
    const visible = node => node.offsetWidth || node.offsetHeight || node.getClientRects().length;
    const active = document.querySelector('a.active[href*="action/change?id_community="]');
    const selected = [...document.querySelectorAll('a.selected[data-partial][href*="/standings?gw="]')].filter(visible);
    if (!active || new URL(active.href).searchParams.get('id_community') !== job.leagueId
        || selected.length !== 1 || Number(new URL(selected[0].href).searchParams.get('gw')) !== gameweekId
        || selected[0].textContent.replace(/\s/g, '') !== 'J' + job.matchday) return null;
    return [...document.querySelectorAll('a.btn.btn-sw-link.user[href^="users/"]')].filter(visible).map(link => {
      const points = [...link.children].find(node => node.classList.contains('points'));
      return {
        id: link.getAttribute('href').match(/^users\/(\d+)/)?.[1],
        points: core.number(points?.childNodes[0]?.textContent),
        negative: /saldo negativo,\s*no punt[uú]a/i.test(link.querySelector('.info .played')?.textContent || '')
      };
    });
  }
  return {runtime, discovered};
}

function source(matchday, season, includeActions, provisionalGames) {
  // Only a validated round number, fixed season/league and generated ID enter
  // this script. Neither content received from Mister nor session data do.
  const job = {id: randomUUID(), matchday, season, leagueId: withdrawal.leagueId, readOfficialXi: true};
  if (provisionalGames) {
    const clubs = require('../../catalog/players.json').clubs;
    const pending = new Set(provisionalGames.filter(g=>['live','cooling','scheduled','postponed'].includes(g.status)).flatMap(g=>[g.home,g.away]));
    job.deferredClubs = clubs.filter(c=>pending.has(c.id)).map(c=>c.mister_id);
    if (includeActions || job.deferredClubs.length!==pending.size || !job.deferredClubs.every(c=>/^[1-9]\d*$/.test(c)))
      fail('matchday_deferred_context');
  }
  return `(() => {
    'use strict';
    if (location.origin !== ${JSON.stringify(ORIGIN)} || location.pathname !== '/standings') return null;
    const globalThis = {}, module = undefined;
    ${coreSource}
    const chrome = (${bridge.toString()})(${JSON.stringify(job)}, globalThis.CubanMisterImportCore,
      ${includeActions && extraActions ? extraActions.toString() : 'null'});
    ${readerSource}
    return chrome.discovered;
  })()`;
}

function verifiedActions(managers, observations) {
  const verified = new Map();
  for (const [id, fields] of observations) {
    if (verified.has(id) && JSON.stringify(verified.get(id)) !== JSON.stringify(fields)) verified.set(id, null);
    else verified.set(id, fields);
  }
  const actions = {};
  for (const manager of managers) for (const slot of manager.lineup) {
    const id = slot.misterPlayerId, fields = verified.get(id);
    if (!fields) continue;
    if (slot.status === 'scored' && slot.didPlay === true && slot.misterClubId === fields.club) actions[id] = fields;
    else { verified.delete(id); delete actions[id]; }
  }
  return actions;
}

function compareTable(rows, baseline) {
  if (!Array.isArray(rows) || rows.length !== baseline.length || rows.some((row, index) => {
    const before = baseline[index];
    return row.id !== before.id || row.points !== before.points || row.negative !== before.negative;
  })) fail('matchday_table_changed');
}

async function readPass(page, script, {verify = false, progress, resume}) {
  progress({phase: 'matchday', step: verify ? 'verify_table' : 'discover'});
  const navigate = async () => {
    await page.goto(ORIGIN + '/standings', {waitUntil: 'domcontentloaded', timeout: 30000});
    if (new URL(page.url()).origin !== ORIGIN) fail('session_or_page_unavailable');
  };
  await navigate();
  if (!verify && await selectLeague(page, {leagueId: withdrawal.leagueId}, {wait: waitStable})) await navigate();
  const reader = await page.evaluateHandle(script);
  try {
    const discovery = await reader.evaluate(view => view?.discovery);
    if (!discovery || discovery.league?.id !== withdrawal.leagueId
        || !Number.isSafeInteger(discovery.gameweekId) || discovery.gameweekId < 1) fail('matchday_not_found');
    if (!Array.isArray(discovery.managers) || !isRemaining(discovery.managers)) fail('matchday_roster_mismatch');
    const table = await waitStable(() => reader.evaluate(view => view.table()), rows =>
      Array.isArray(rows) && rows.every(row => row.id && Number.isSafeInteger(row.points)),
    {timeout: 12000, stableFor: 600, label: 'matchday_standings'});
    const active = table.filter(row => row.id !== withdrawal.misterId);
    if (table.length > 20 || !isRemaining(active) || active.some((row, i) =>
      row.id !== discovery.managers[i].id || (row.negative && row.points !== 0))) fail('matchday_table_changed');
    if (verify) return {table, gameweekId: discovery.gameweekId};
    progress({phase: 'matchday', step: 'lineups'});
    if(resume.table){
      compareTable(table,resume.table);
      if(resume.gameweekId!==discovery.gameweekId)fail('matchday_context_changed');
    }
    resume.table=table; resume.gameweekId=discovery.gameweekId;
    while(resume.rows.length < active.length){
      const start=resume.rows.length, end=Math.min(start+4,active.length);
      const part=await reader.evaluate((view,args)=>view.run(...args),
        [start,end,end===active.length&&!resume.pending]);
      if(part?.failure)fail('matchday_block_'+part.failure);
      if (part?.schemaVersion !== 3 || part.league?.id !== withdrawal.leagueId
          || part.gameweekId !== discovery.gameweekId || !Array.isArray(part.managers)
          || part.managers.length!==end-start) fail('matchday_capture_failed');
      compareTable(part.managers.map(m=>({id:m.misterManagerId,points:m.points,negative:m.negativeBalanceNoScore})),active.slice(start,end));
      if (part.observations) {
        resume.observations.push(...part.observations);
        delete part.observations;
      }
      if(!start)resume.started=part.capturedStartedAt;
      resume.rows.push(...part.managers);
      resume.pending ||= part.provisional;
      resume.last=part;
      resume.warnings.push(...part.warnings);
    }
    const payload={...resume.last,managers:resume.rows,warnings:resume.warnings,
      provisional:resume.pending,capturedStartedAt:resume.started};
    compareTable(payload.managers.map(m => ({
      id: m.misterManagerId, points: m.points, negative: m.negativeBalanceNoScore
    })), active);
    return {table, payload};
  } finally {
    await reader.dispose().catch(() => {});
  }
}

async function readMatchday(page, {matchday, season = '2026/27', progress = () => {}, timeoutMs = 540000, includeActions = false, provisionalGames} = {}) {
  if (season !== withdrawal.season || !Number.isInteger(matchday) || matchday < 1 || matchday > 38
      || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 540000) fail('invalid_matchday_request');
  let timer;
  async function read() {
    const script = source(matchday, season, includeActions === true, provisionalGames);
    let first;
    const resume={rows:[],pending:false,warnings:[],observations:[]};
    for(let attempt=0; !first; attempt++){
      try { first=await readPass(page,script,{progress,resume}); }
      catch(error){
        if(attempt>=2||!['matchday_block_team_timeout','matchday_block_stats_timeout','matchday_block_formation'].includes(error.code))throw error;
        progress({phase:'matchday',step:'retry_block'});
      }
    }
    const {table,payload}=first;
    if (payload.season !== season || payload.matchday !== matchday) fail('matchday_context_changed');
    if (payload.officialXi && (payload.provisional || payload.officialXi.matchday !== matchday
        || payload.officialXi.gameweekId !== payload.gameweekId
        || !validOfficialXiPlayers(payload.officialXi.players))) fail('invalid_matchday_xi');
    // Reload from Mister after reading the details, not from the original DOM.
    const after = await readPass(page, script, {verify: true, progress});
    if (after.gameweekId !== payload.gameweekId) fail('matchday_context_changed');
    compareTable(after.table, table);
    if (resume.observations.length && payload.officialXi && !payload.provisional) {
      const details = verifiedActions(payload.managers, resume.observations);
      if (Object.keys(details).length) payload.actionDetails = details;
    }
    return payload;
  }
  try {
    return await Promise.race([read(), new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new MarketError('matchday_timeout'));
        // A timed out evaluate can still be clicking through lineups. Dispose
        // just this dedicated worker tab, never its shared browser context.
        page.close().catch(() => {});
      }, timeoutMs);
    })]);
  } catch (error) {
    if (error instanceof MarketError) throw error;
    fail('matchday_read_failed');
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {readMatchday,source};
