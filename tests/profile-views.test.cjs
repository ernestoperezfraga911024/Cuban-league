'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function setup(t) {
  const dom = new JSDOM(read('index.html'), {
    url: 'https://league.test/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const teams = [];
  w.CubanLeagueMarket = { showTeam: (target, id) => teams.push([target.id, id]) };
  w.fetch = () => assert.fail('Opening a profile must not request season or private data');
  w.eval(read('league-roster.js'));
  w.eval(read('app.js').replace(/init\(\);\s*$/, `
    DATA = window.CubanRoster.project(${read('data.json')});
    window.testProfile = {
      activeParticipants, openPlayer, closePlayer, setProfileView, refreshOpenProfileCurrentSummary,
      snapshot: () => JSON.stringify(DATA),
      load(rows) {
        LIVE_MATCHDAY_ROWS = normalizeMatchdayRows(rows);
        PUBLISHED_MATCHDAYS = [...new Set(LIVE_MATCHDAY_ROWS.map(row => row.matchday))];
      }
    };
  `));
  return { api: w.testProfile, d: w.document, teams };
}

test('each active profile has four labelled panels and one location for each earned badge', t => {
  const { api, d, teams } = setup(t);
  const before = api.snapshot();
  const players = api.activeParticipants();
  assert.ok(players.length);
  for (const player of players) {
    api.openPlayer(player.name);
    const root = d.getElementById('modalContent');
    assert.equal(root.querySelector('#profileTitle').textContent, player.name);
    const tabs = [...root.querySelectorAll('[data-profile-view]')];
    assert.deepEqual(tabs.map(tab => tab.textContent), ['Resumen', 'Equipo', 'Logros', 'Historia']);
    for (const tab of root.querySelectorAll('[role=tab]')) {
      const panel = d.getElementById(tab.getAttribute('aria-controls'));
      assert.ok(panel, tab.id);
      if (tab.getAttribute('aria-selected') === 'true') assert.equal(panel.getAttribute('aria-labelledby'), tab.id);
    }
    assert.equal(root.querySelectorAll('[data-profile-panel]:not([hidden])').length, 1);
    assert.equal(root.querySelector('#profileSummaryPanel').hidden, false);
    assert.equal(root.querySelector('.dd-entry'), null);
    const buttons = [...root.querySelectorAll('[data-profile-achievement-detail]')];
    assert.ok(buttons.every(button => button.closest('#profileAchievementsPanel')));
    assert.equal(new Set(buttons.map(b => b.dataset.profileAchievementDetail)).size, buttons.length);
    api.setProfileView('history');
    assert.equal(root.querySelector('#profileHistoryPanel').hidden, false);
    assert.equal(root.querySelector('#profileSummaryPanel').hidden, true);
    api.closePlayer();
  }
  assert.deepEqual(teams, []);
  assert.equal(api.snapshot(), before);
});

test('the current squad loads on demand for the selected participant and resets between profiles', t => {
  const { api, d, teams } = setup(t);
  const [first, second] = api.activeParticipants();
  api.openPlayer(first.name);
  api.setProfileView('achievements');
  assert.equal(teams.length, 0);
  api.setProfileView('squad');
  assert.equal(d.getElementById('profileCurrentTeamPanel').hidden, false);
  assert.equal(d.getElementById('profileTeamPanel').hidden, true);
  api.closePlayer();
  api.openPlayer(second.name);
  assert.equal(d.getElementById('profileSquadPanel').hidden, true);
  api.setProfileView('squad');
  assert.deepEqual(teams, [['profileCurrentTeamContent', first.id], ['profileCurrentTeamContent', second.id]]);
});

test('only scored rounds open lineups and corrections preserve the selected bar', t => {
  const { api, d } = setup(t);
  const [player, rival] = api.activeParticipants();
  const rows = [
    { participant_name: player.name, matchday: 1, points: 51 },
    { participant_name: rival.name, matchday: 2, points: 25 },
    { participant_name: player.name, matchday: 3, points: 0, has_postponed_matches: true }
  ];
  api.load(rows);
  api.openPlayer(player.name);
  const chart = () => d.getElementById('profileCurrentForm');
  assert.equal(chart().querySelectorAll('button').length, 2);
  assert.equal(chart().querySelector('.is-pending button'), null);
  const bar = chart().querySelector('.is-provisional button');
  assert.equal(bar.dataset.matchdayLineupPlayer, player.name);
  bar.focus();
  rows[2].points = 18;
  rows[2].has_postponed_matches = false;
  api.load(rows);
  api.refreshOpenProfileCurrentSummary();
  assert.equal(d.activeElement.dataset.matchday, '3');
  assert.equal(d.activeElement.querySelector('b').textContent, '18');
  assert.equal(chart().querySelector('.is-provisional'), null);
});

test('the installed app caches the same profile styles and scripts as the page', () => {
  const html = read('index.html'), sw = read('sw.js');
  for (const file of ['profile-views.css', 'app.js', 'market.js']) {
    const url = html.split('"').find(value => value.startsWith(file + '?v='));
    assert.ok(url, file);
    assert.ok(sw.includes(`'./${url}'`), url);
  }
});
