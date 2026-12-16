'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');
const {readMatchday} = require('../scripts/mister-market/matchday-reader.cjs');
const {ORIGIN} = require('../scripts/mister-market/core.cjs');

const ids = '13314107 5014980 14549454 5003988 10341686 4987333 4776132 5004779 7070583 14549388 15362521 13316533 12110474 8622640 8622570 12110346 4776436 10309333 7070670'.split(' ');

// Emulate only Playwright's page/handle boundary. The exact production
// extension scripts and their async DOM interactions run in a new document
// on every navigation, without a server, network access or a saved session.
function fixture(t, {change, pending, archived, otherLeague, unknown, incompleteXi, during,brokenBlock} = {}) {
  let w, league = otherLeague ? '978196' : '649733', visits = 0, lineups = 0;
  t.after(() => w?.close());
  const progress = [];
  const page = {
    url: () => w.location.href,
    async close() { w.close(); },
    async goto(url) {
      w?.close();
      if (url === ORIGIN + '/action/change?id_community=649733') league = '649733';
      else { assert.equal(url, ORIGIN + '/standings'); if (league === '649733') visits++; }
      const gameweek = visits === 2 && change === 'gameweek' ? 6000 : 4057;
      const rows = ids.map((id, i) => ({id, negative: i === 0, points: i === 0 ? 0 : pending ? 10 : 11}));
      if (archived) rows.splice(5, 0, {id:'15362531', points:0, negative:false});
      if (unknown) rows[3].id = '123';
      if (visits === 2) {
        if (change === 'id') rows[3].id = '999';
        if (change === 'order') [rows[3], rows[4]] = [rows[4], rows[3]];
        if (change === 'points') rows[3].points++;
        if (change === 'balance') rows[0].negative = false;
      }
      const markup = `<a class="active" href="/action/change?id_community=${league}">League</a>
        <a href="/action/change?id_community=649733">Primera</a>
        <button data-tab="gameweek" class="active">Jornada</button>
        <a data-partial class="selected" href="/standings?gw=${gameweek}">J16</a>
        ${rows.map(({id, points, negative}) => `<a class="btn btn-sw-link user" href="users/${id}/manager"><div class="info"><div class="name">private-${id}</div><div class="played">${negative ? 'Saldo negativo, no puntúa' : '11 / 11'}</div></div><div class="points">${points}<span> Pts</span></div></a>`).join('')}`;
      w = new JSDOM(markup,{url, runScripts:'outside-only'}).window;
      const doc = w.document;
      Object.defineProperty(w.HTMLElement.prototype,'offsetWidth',{get(){return 10;}});
      doc.addEventListener('click', e => {
        e.preventDefault();
        const manager = e.target.closest('a.user');
        if (manager) {
          lineups++;
          const id = manager.getAttribute('href').split('/')[1];
          if (during && lineups === 1) doc.querySelectorAll('a.user > .points')[3].firstChild.data = '12';
          doc.querySelector('.team-lineup')?.remove();
          let slot = 0;
          const lines = [3,4,3,1].map(count => '<div class="line">' + Array.from({length:count}, () => {
            slot++;
            const waiting = slot === 1 && pending;
            return `<a class="lineup-player btn-player-gw" data-id_manager="${id}" data-id_gameweek="${gameweek}" data-id_player="${slot}">
              <img class="team-logo" src="/teams/1.png"><div class="info"><div class="name">Player ${slot}</div>
              <div class="points ${waiting?'pending':''}">${waiting?'':1}</div></div></a>`;
          }).join('') + '</div>').join('');
          doc.body.insertAdjacentHTML('beforeend',`<section class="team-lineup"><div class="lineup-starting">${lines}</div></section>`);
          if(brokenBlock && visits===1 && lineups===5)doc.querySelector('.lineup-starting .line').className='incomplete';
        } else if (e.target.closest('a.lineup-player')) {
          const stats = {goals:{value:0},redCard:{value:0},doubleYellowCard:{value:0},minutesPlayed:{value:90},goalsAgainst:{value:0,rating:4}};
          doc.body.insertAdjacentHTML('beforeend',`<div id="overlay" class="show"><button class="popup-close">Cerrar</button><div id="popup-content">
            <button data-stats="{}" data-id_gameweek="${gameweek}" data-marca_stats_rating_detailed_filtered='${JSON.stringify(stats)}'></button></div></div>`);
        } else if (e.target.closest('.popup-close')) doc.getElementById('overlay').remove();
      });
      w.addEventListener('hashchange', () => {
        const cards = [1,2,2,2,3,3,3,3,4,4,4].map((pos,i) => `<a class="lineup-player best-xi" data-id_player="${i+1}" data-position="${pos}" data-id_gameweek="${gameweek}">
          <div class="info"><div class="name">Player ${i+1}</div><div class="points">7</div></div></a>`).join('');
        doc.body.insertAdjacentHTML('beforeend',`<div class="sw-gameweek"><button class="selected" data-id="${gameweek}">J16</button>
          <h3>${incompleteXi ? 'En juego' : 'Finalizada'}</h3><div class="gameweek-lineup"><h3>Equipo de la jornada</h3>${cards}</div></div>`);
        if (incompleteXi) w.Date.now = () => Date.now()+7000;
      });
    },
    async evaluate(fn) {return w.eval('('+fn.toString()+')()');},
    async evaluateHandle(script) {
      const view = await w.eval(script);
      return {async evaluate(fn,params) { return structuredClone(await fn(view,params)); }, async dispose() {}};
    }
  };
  return {read: () => readMatchday(page, {matchday:16,progress: x => progress.push(x)}),
    counts: () => ({visits,lineups}), progress};
}

test('Primera reads all active IDs in order, reopens standings and excludes the archived row', async t => {
  const fake = fixture(t,{archived:true,otherLeague:true});
  const result = await fake.read();
  assert.deepEqual(fake.counts(),{visits:2,lineups:18});
  assert.deepEqual(result.managers.map(m=>m.misterManagerId),ids);
  assert.equal(result.schemaVersion,3);
  assert.equal(result.managers[0].negativeBalanceNoScore,true);
  assert.equal(result.managers[1].cleanSheets,1);
  assert.equal(result.officialXi.players.length,11);
  assert.equal(result.provisional,false);
  assert.doesNotMatch(JSON.stringify(fake.progress),/private|\d{5}/);
});
test('Pending players or a gameweek without Finalizada cannot supply official XI', async t => {
  const [partial, live] = await Promise.all([fixture(t,{pending:true}).read(),fixture(t,{incompleteXi:true}).read()]);
  assert.equal(partial.provisional,true);
  assert.equal(partial.officialXi,undefined);
  assert.equal(live.officialXi,undefined);
  assert.ok(live.warnings.length);
});
test('Reject changed standings, unknown IDs and stale gameweeks', async t => {
  const bad = fixture(t,{unknown:true});
  await Promise.all([
    assert.rejects(bad.read(),{code:'matchday_roster_mismatch'}),
    assert.rejects(fixture(t,{during:true}).read(),{code:'matchday_table_changed'}),
    ...['order','id','points','balance','gameweek'].map(change => assert.rejects(fixture(t,{change}).read(),
      {code: change === 'id' ? 'matchday_roster_mismatch' : change === 'gameweek' ? 'matchday_context_changed' : 'matchday_table_changed'}))
  ]);
  assert.equal(bad.counts().lineups,0);
});
test('A failed second block is discarded and reread on a fresh document only for the same table',async t=>{
  const ok=fixture(t,{brokenBlock:true});
  const result=await ok.read();
  assert.equal(ok.progress.filter(s=>s.step==='retry_block').length,1);
  assert.equal(ok.counts().visits,3);
  assert.deepEqual(result.managers.map(m=>m.misterManagerId),ids);
  assert.equal(result.officialXi.players.length,11);
  await assert.rejects(fixture(t,{brokenBlock:true,change:'points'}).read(),{code:'matchday_table_changed'});
});
test('Reject invalid requests, redact navigation errors and stop a hung page', async () => {
  await assert.rejects(readMatchday({}, {matchday:39}),{code:'invalid_matchday_request'});
  await assert.rejects(readMatchday({}, {matchday:2,season:'2025/26'}),{code:'invalid_matchday_request'});
  await assert.rejects(readMatchday({async goto(){throw Error('private');}}, {matchday:16}),{message:'matchday_read_failed'});
  let stopped = false;
  await assert.rejects(readMatchday({goto: () => new Promise(()=>{}), async close(){stopped = true;}},
    {matchday:16,timeoutMs:20}),{code:'matchday_timeout'});
  assert.equal(stopped,true);
});
