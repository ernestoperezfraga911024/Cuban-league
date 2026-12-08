'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {ReadSession} = require('../scripts/forecast/read-session.cjs');
const {TeamCollector, starters, clubRanking, classifyBallot} = require('../scripts/forecast/collect-team.cjs');

test('Comuniate keeps missing percentages null, explicit zero and separate alternative names', () => {
  const rows = starters('<div class="cuerpo_campo">' +
    '<div class="jugador_campo"><div class="cara_jugador"><span class="icono_porcentaje">0%</span></div><div class="nombre_jugador">Starter A<span class="alternativo">Alternative A 40%</span></div></div>' +
    '<div class="jugador_campo"><div class="cara_jugador"></div><div class="nombre_jugador">Starter B<span class="alternativo">Alternative B 60%</span></div></div></div>', 'comuniate');
  assert.deepEqual(rows, [{name: 'Starter A', probability: 0}, {name: 'Starter B', probability: null}]);
});

test('anonymous ballot failures differ from absent, incomplete and complete-but-unvalidated lineups', () => {
  const expected = {teamId: '28', seasonId: '143', matchday: 13};
  const data = {temporada: 143, jornada: 13, info_respuesta: 28, participacion: []};
  assert.equal(classifyBallot(null, expected), 'unavailable');
  assert.equal(classifyBallot([], expected), 'not_created');
  assert.equal(classifyBallot({}, expected), 'unavailable');
  assert.equal(classifyBallot(data, expected), 'not_created');
  assert.equal(classifyBallot({...data, jornada: 12}, expected), 'mismatch');
  assert.equal(classifyBallot({...data, participacion: [{nombre: 'one'}]}, expected), 'incomplete');
  assert.equal(classifyBallot({...data, participacion: Array.from({length: 11}, (_, i) => ({nombre: 'name-' + i}))}, expected), 'complete_unvalidated');
});

test('club ranking requires an explicit and unambiguous first place on the correct page', () => {
  const url = 'https://www.predicted11.com/es/laliga/ranking-equipo/real-madrid';
  const row = rank => `<a class="ranking-link-block" href="/es/usuario/leader"><span class="user-index">${rank}</span><span data-user-id="2"></span></a>`;
  const parse = body => clubRanking({body,url},url);
  assert.equal(parse(row(2)+row(1)).authors[0].id,'2');
  for(const html of [row(2),row(1)+row(1),'<link rel="canonical" href="/es/laliga/ranking-global">'+row(1)])assert.throws(()=>parse(html));
});

test('parallel evidence writes cannot collide, and concurrent captures of the same page share its file', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const {tmpdir} = require('node:os');
  const {evidenceStore} = require('../scripts/forecast/evidence-store.cjs');
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'evidence-store-test-'));
  try {
    const capture = evidenceStore(dir);
    const pages = Array.from({length: 20}, (_, i) => ({url: 'https://www.comuniate.com/test/' + i, fetched_at: '2026-11-13T20:30:00Z', body: 'body-' + i, reused: false}));
    const results = await Promise.all([...pages, ...pages].map(capture));
    assert.equal(new Set(results.map(x => x.path)).size, 20);
    for (let i = 0; i < 20; i++) {
      assert.equal(results[i].path, results[i + 20].path);
      assert.equal(await fs.readFile(results[i].path, 'utf8'), pages[i].body);
    }
  } finally { await fs.rm(dir, {recursive: true, force: true}); }
});

for(const discovery of ['homepage','verified-history','direct-link','club-link','wrong-fixture','wrong-round','download-failure'])test('club leaders collection: '+discovery, async () => {
  const now = Date.now(), calls = [];
  const ff = 'https://www.futbolfantasy.com/partidos/999-test';
  const jp = 'https://www.jornadaperfecta.com/partido/999/test';
  const co = 'https://www.comuniate.com/partido/26/1/13/test';
  const home = 'https://www.predicted11.com/es/laliga/';
  const p11match = home + 'partido/999-test';
  const teams = ['home-test','away-test'];
  const rows = side => Array.from({length: 11}, (_, i) => side + '-' + i);
  const ffHTML = (discovery==='direct-link'?`<a href="${p11match}">match</a>`:'') + teams.map((team, i) => `<a href="${home}equipo/${team}"></a><div class="match-p11-side row-${i ? 'visitante' : 'local'}" data-match-p11-team="${i + 1}">` +
    rows(team).map(n => `<div data-onceff="titular"><a data-probabilidad="80"><span class="truncate-name">${n}</span></a></div>`).join('') + '</div>').join('');
  const jpHTML = teams.map(team => '<div class="campo-futbol">' + rows(team).map(n => `<div class="campo-fila"><div class="player-name-pintar"><a>${n}</a></div></div>`).join('') + '</div>').join('');
  const rankHTML = team => Array.from({length: 7}, (_, i) => `<a class="ranking-link-block" href="https://www.predicted11.com/es/usuario/${i || team === teams[0] ? 'author-' + i : 'FutbolFantasy'}?campeonato=laliga"><span class="user-index">${i+1}</span><span data-user-id="${i + 10}"></span></a>`).join('');
  const reader = new ReadSession({runKey: 'offline-only', notBefore: new Date(now).toISOString(), expiresAt: new Date(now + 60000).toISOString(), fetchImpl: async url => {
    calls.push(url);
    let body, type = 'text/html';
    if (url === ff) body = ffHTML;
    else if (url === jp) body = jpHTML;
    else if (url === co) body = '<main>fixture body</main>';
    else if (url.startsWith('https://www.comuniate.com/equipos/')) {
      const team = url.split('/').pop();
      body = '<div class="cuerpo_campo">' + rows(team).map(n => `<div class="jugador_campo"><div class="nombre_jugador">${n}</div></div>`).join('') + '</div>';
    } else if (url === home) body = discovery==='homepage'?`<a href="${p11match}">match</a>`:'<a href="/es/laliga/partido/1000-next-round">J14</a>';
    else if(url.includes('/equipo/'))body=discovery==='club-link'?`<a href="${p11match}">match</a>`:'<main>J14</main>';
    else if (url === p11match) {if(discovery==='download-failure')throw Error('Fresh match download failed');body = `<p>Consulta las alineaciones para la jornada ${discovery==='wrong-round'?14:13} de LaLiga.</p>` + teams.map(t => `<a href="${home}ranking-equipo/${t}">club</a>`).join('');}
    else if (url.includes('/ranking-equipo/')) body = rankHTML(url.split('/').pop());
    else if (url.includes('/usuario/author-')) {
      const id = Number(url.match(/author-(\d+)/)[1]) + 10;
      body = `<select id="ligaFilter"><option value="143">LaLiga 26/27</option></select><script>window.API_URL = "https://frpg.predicted11.com/api";window.currentTemporadaId=143;window.currentJornada=12;window.grupoId=16;window.profileUserId=${id};</script><script src="/js/profile-show.js?id=test"></script>`;
    } else if (url.includes('/js/profile-show.js')) {
      type = 'application/javascript';
      body = 'p={username:"Invitado",id:"999",apiToken:"TESTONLY"};var route="/juegos/participacion-criterios/";';
    } else if (url.includes('/participacion-criterios/')) {
      type = 'application/json';
      const teamId = Number(url.match(/participacion-criterios\/\d+\/(\d+)\//)[1]);
      body = JSON.stringify({temporada:143,jornada:13,info_respuesta:teamId,participacion:rows(teams[teamId - 1]).map(nombre => ({nombre}))});
    } else throw Error('Unexpected public request');
    return new Response(body, {headers: {'content-type': type}});
  }});
  const collector = new TeamCollector(reader, async page => ({url: page.url, fetched_at: page.fetched_at}));
  const fixture = {key:'fixture-j13-test',home: teams[0], away: teams[1], season:'2026-27', matchday: 13, source_urls: {futbolfantasy:ff,jornadaperfecta:jp,comuniate:co}};
  const results = [];
  for (const team of teams) results.push(await collector.collect({team,fixture,predicted11_locator:['verified-history','wrong-fixture','wrong-round','download-failure'].includes(discovery)?{fixture_key:discovery==='wrong-fixture'?'another':fixture.key,team,url:p11match,published_at:'2026-11-19T00:00:00Z'}:null,comuniate_team_url:'https://www.comuniate.com/equipos/' + team}));
  assert.ok(!calls.some(url=>url.includes('ranking-global')));
  if(['wrong-fixture','wrong-round','download-failure'].includes(discovery)){
    for(const r of results){assert.equal(r.predictions.length,0);assert.ok(r.errors.some(e=>e.source==='predicted11'));}
    assert.equal(calls.filter(u=>u.includes('/usuario/')).length,0);
    if(discovery==='wrong-fixture')assert.ok(!calls.includes(p11match));
    return;
  }
  if(discovery==='verified-history'){assert.ok(!calls.includes(home));assert.ok(calls.includes(p11match));assert.equal(results[0].p11_locator.use,'url_only_fresh_read_required');}
  for (let i = 0; i < 2; i++) {
    assert.equal(results[i].publication_ready, false);
    assert.deepEqual(results[i].rankings.map(r=>[r.kind,r.authors.map(a=>a.rank)]),[['club',[1]]]);
    assert.ok(results[i].predictions.every(p=>Date.parse(p.fetched_at)>=now));
    assert.deepEqual(results[i].errors, []);
    assert.equal(results[i].predictions.length, i===0 ? 1 : 0);
    assert.ok(results[i].predictions.every(p => p.status === 'complete_unvalidated'));
    if(i===0)assert.equal(results[i].predictions[0].data.participacion[0].nombre, rows(teams[i])[0]);
    for (const observations of Object.values(results[i].observations)) assert.equal(observations.length, 11);
  }
  assert.equal(calls.filter(u => u === ff).length, 1);
  assert.equal(calls.filter(u => u.includes('/usuario/')).length, 1);
  assert.equal(calls.filter(u => u.includes('/js/profile-show.js')).length, 1);
  assert.equal(calls.filter(u => u.includes('/participacion-criterios/')).length, 1);
  assert.ok(calls.filter(u => u.includes('/participacion-criterios/')).every(u => u.includes('/16/13/get/')));
  assert.equal(results[0].docs.futbolfantasy.fetched_at, results[1].docs.futbolfantasy.fetched_at);
});
test('editorial review can follow only links present in a current public body',async()=>{
 const pages={
  'https://www.futbolfantasy.com/partidos/test':'<a href="/jugadores/test">player</a>',
  'https://www.futbolfantasy.com/jugadores/test':'<main>Public identity</main>'
 },calls=[];
 const collector=new TeamCollector({read:async url=>{calls.push(url);if(!pages[url])throw Error('Unknown page');return{url,body:pages[url],fetched_at:new Date().toISOString()};}},async p=>({url:p.url,fetched_at:p.fetched_at}));
 const packet={docs:{futbolfantasy:{url:Object.keys(pages)[0]}}};
 await collector.follow(packet,'futbolfantasy',Object.keys(pages)[1]);assert.equal(Object.keys(packet.docs).length,2);
 await assert.rejects(collector.follow(packet,'futbolfantasy','https://www.futbolfantasy.com/guessed'),/not linked/);
 assert.equal(calls.filter(u=>u.includes('guessed')).length,0);
});

test('match locators require exact origin and numeric fixture ID; no guessed URL',()=>{
 const {matchLink,linkedMatch}=require('../scripts/forecast/collect-team.cjs'),base='https://www.predicted11.com';
 const valid=base+'/es/laliga/partido/999-test';
 assert.equal(matchLink(valid,base,'999'),valid);
 for(const url of [valid.replace('999','9999'),valid.replace('.com','.com.evil.test'),'http:'+valid.slice(6),valid+'?q=1',valid+'#x',valid.replace('www.','user@www.'),'https://www.comuniate.com/es/laliga/partido/999-test'])assert.equal(matchLink(url,base,'999'),null);
 assert.equal(linkedMatch({url:base,body:'<main>999 test</main>'},'999'),undefined);
});
