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
      catalog: ACHIEVEMENT_CATALOG, profileAchievementsPanelMarkup, setProfileTeamView, setProfileSeasonSort,
      setCatalog(value) { PLAYER_CATALOG = value; },
      snapshot: () => JSON.stringify(DATA),
      load(rows) {
        LIVE_MATCHDAY_ROWS = normalizeMatchdayRows(rows);
        PUBLISHED_MATCHDAYS = [...new Set(LIVE_MATCHDAY_ROWS.map(row => row.matchday))];
      }
    };
  `));
  return { api: w.testProfile, d: w.document, teams };
}

test('each active profile has five labelled panels and one location for each earned badge', t => {
  const { api, d, teams } = setup(t);
  const before = api.snapshot();
  const players = api.activeParticipants();
  assert.ok(players.length);
  for (const player of players) {
    api.openPlayer(player.name);
    const root = d.getElementById('modalContent');
    assert.equal(root.querySelector('#profileTitle').textContent, player.name);
    const tabs = [...root.querySelectorAll('[data-profile-view]')];
    assert.deepEqual(tabs.map(tab => tab.textContent), ['Resumen', 'Equipo', 'Capitanes', 'Logros', 'Historia']);
    for (const tab of root.querySelectorAll('[role=tab]')) {
      const panel = d.getElementById(tab.getAttribute('aria-controls'));
      assert.ok(panel, tab.id);
      if (tab.getAttribute('aria-selected') === 'true') assert.equal(panel.getAttribute('aria-labelledby'), tab.id);
    }
    assert.equal(root.querySelectorAll('[data-profile-panel]:not([hidden])').length, 1);
    assert.equal(root.querySelector('#profileSummaryPanel').hidden, false);
    assert.equal(root.querySelector('.dd-entry'), null);
    assert.equal(root.querySelector('#profileDirectorAccess').hidden, false);
    assert.ok(root.querySelector('#profileDirectorAccess [data-director-choose]'));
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

test('all badges use the original catalog artwork in earned and locked states', t => {
  const { api, d } = setup(t);
  const root = d.createElement('div');
  for (const earned of [false, true]) {
    const items = api.catalog.map(item => ({ ...item, earned }));
    root.innerHTML = api.profileAchievementsPanelMarkup(items, earned ? items : [], 'Ernesto');
    for (const item of items) {
      const icon = root.querySelector(earned
        ? `[data-profile-achievement-detail="${item.id}"] .profile-featured-achievement-icon`
        : `[data-achievement-id="${item.id}"] .profile-achievement-icon`);
      assert.ok(icon, item.name);
      if (item.iconAsset) assert.equal(icon.querySelector('img').getAttribute('src'), item.iconAsset);
      else assert.equal(icon.textContent, item.icon);
    }
  }
});

test('selecting the administrator without a session only offers sign-in and never mounts private data', t => {
  const { api, d } = setup(t);
  d.defaultView.CubanLeagueViewer = { getChoice: () => ({participantId: 1}) };
  d.defaultView.CUBAN_LEAGUE_SUPABASE = {url: 'https://league.test'};
  api.openPlayer('Ernesto');
  const gate = d.getElementById('profileDirectorAccess');
  assert.equal(gate.hidden, false);
  assert.equal(gate.querySelector('a').getAttribute('href'), 'admin.html');
  assert.equal(d.querySelector('#dd-content'), null);
  assert.equal(d.querySelector('#profileSummaryPanel .profile-summary-grid').firstElementChild, gate);
});

test('captains share the XI request and retain bonuses, averages, best rounds, ties, player photos and provisional fixtures', async t => {
  const { api, d } = setup(t);
  const w = d.defaultView;
  w.eval(read('ideal-xi.js'));
  api.setCatalog({ clubsById: new Map(), resolve: ({playerId}) => ({photo: 'catalog/faces/' + playerId + '.webp'}) });
  function round(day, captain, points, multiplier) {
    const lineup = ['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'].map((position, index) => ({
      player_id: 'p'+index, player_name: 'Nombre '+index, position,
      displayed_points: index === captain ? points : 2, is_captain: index === captain,
      captain_multiplier: index === captain ? multiplier : 1
    }));
    return {participant_name: 'Ernesto', matchday: day, points: 20 + points, lineup, has_postponed_matches: day === 3};
  }
  const rows = [round(1, 9, 30, 3), round(2, 10, -4, 2), round(3, 9, 3, 1.5), round(4, 8, 0, 2)];
  rows[3].lineup.pop();
  let reads = 0;
  w.CUBAN_LEAGUE_SUPABASE = {url:'https://league.test', publishableKey:'fixture'};
  w.fetch = async () => { reads++; return {ok:true, json: async () => rows}; };
  api.openPlayer('Ernesto');
  api.setProfileView('captains');
  api.setProfileView('squad');
  api.setProfileTeamView('team');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(d.querySelectorAll('.profile-ideal-photo img').length, 11);
  assert.equal(d.querySelector('[data-ideal-player=p9] img').getAttribute('src'), 'catalog/faces/p9.webp');
  api.setProfileView('captains');
  assert.equal(reads, 1);
  const panel = d.getElementById('profileCaptainsPanel');
  assert.equal(panel.hidden, false);
  assert.deepEqual([...panel.querySelectorAll('.pf-cap-summary b')].map(b => b.textContent), ['29', '+19', '2/3']);
  assert.match(panel.textContent, /3 de 4 jornadas/);
  assert.match(panel.textContent, /J3 provisional/);
  const first = panel.querySelector('.is-captain');
  assert.deepEqual([...first.querySelectorAll('.profile-season-rank-metrics b')].map(b => b.textContent), ['33','2','16,5','+21']);
  assert.match(first.textContent, /J1 · 30 pts \(×3\)/);
  assert.equal(first.querySelector('.profile-season-player-photo img').getAttribute('src'), 'catalog/faces/p9.webp');
  assert.equal(panel.querySelectorAll('[data-matchday-lineup-player]').length, 3);
  assert.match(panel.querySelector('.pf-cap-days').textContent, /×1,5/);
  first.querySelector('details').open = true;
  api.setProfileSeasonSort('captains','bonus');
  assert.ok(panel.querySelector('details[open]'));
  assert.equal(panel.querySelectorAll('.is-captain').length, 2);
  assert.equal(reads, 1);
});

test('the Director portrait ships with the profile and is available offline', () => {
  const portrait = 'director-deportivo.webp';
  const image = fs.readFileSync(path.join(__dirname, '..', portrait));
  assert.equal(image.toString('ascii', 0, 4), 'RIFF');
  assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  assert.ok(read('profile-views.css').includes('./' + portrait));
  assert.ok(read('sw.js').split('self.addEventListener')[0].includes('./' + portrait));
});
