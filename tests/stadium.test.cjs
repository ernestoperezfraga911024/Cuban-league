const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

test('the public site and installed shell ship the same design without the retired seasonal loader',()=>{
  const page=read('index.html'),worker=read('sw.js');
  assert.doesNotMatch(page+worker,/navidad-2026|fiestas\.css|copos\.svg|gorro\.webp/);
  for(const f of ['stadium.css','stadium.js','market.js','app.js']){
    const href=page.match(new RegExp('(?:href|src)="('+f.replace('.','\\.')+'\\?v=[^"]+)"'))[1];
    assert.ok(worker.includes("'./"+href+"'"),href);
  }
  for(const asset of ['estadio.webp','liga-400.woff','liga-700.woff']){
    assert.ok(fs.statSync(path.join(__dirname,'..',asset)).size>1000);
    assert.ok(worker.includes(asset));
    assert.ok(read('stadium.css').includes(asset));
  }
  assert.doesNotMatch(read('stadium.css'),/#playerModal|\.pf-|\.player-profile-modal|\.dd-/);
});

test('published podium, ties, partial rounds, directory and navigation leave data and profiles unchanged',async t=>{
  const dom=new JSDOM(read('index.html'),{url:'https://league.test/',runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  const modal=d.getElementById('playerModal').outerHTML;
  const shell=d.querySelector('#heroKpis .st-podium');
  const shortcuts=d.querySelector('#heroKpis .st-links');
  assert.ok(shell&&shortcuts);
  assert.equal(d.querySelector('.hero-copy,.hero-kpi-live,.hero-podium-grid'),null);
  const replacements=[];
  const changes=new w.MutationObserver(records=>replacements.push(...records));
  changes.observe(d.getElementById('heroKpis'),{childList:true});
  w.eval(read('league-roster.js'));
  w.fixture=JSON.parse(read('data.json'));
  w.eval(read('app.js').replace(/init\(\);\s*$/,'')+`
    DATA=window.CubanRoster.project(window.fixture);
    const active=activeParticipants();
    const update=()=>{
      PUBLISHED_MATCHDAYS=[4,8];
      LIVE_MATCHDAY_ROWS=PUBLISHED_MATCHDAYS.flatMap(matchday=>active.map((p,i)=>({
        participantName:p.name,points:100-i,matchday,goals:i<2?2:0,cleanSheets:i===0?1:0,redCards:0,hasPostponedMatches:matchday===8
      })));
      renderHeroKpis(8);
    };
    window.testTools={update,active,preseason:()=>{LIVE_STATS_HAS_SYNCED=true;renderHeroKpis(null);},snapshot:()=>JSON.stringify([DATA,LIVE_MATCHDAY_ROWS])};
    update();
  `+read('stadium.js'));
  const {update,active,snapshot}=w.testTools;
  const before=snapshot(),turn=()=>new Promise(resolve=>setImmediate(resolve));
  const hero=d.getElementById('heroKpis');
  assert.equal(hero.querySelector('.st-place-1').dataset.profilePlayer,active[0].name);
  assert.equal(hero.querySelectorAll('.st-leader:first-child button').length,2);
  assert.match(hero.textContent,/J4 cerrada.*J8 parcial/);
  assert.match(hero.querySelector('.st-winner').textContent,/J4/);
  update();await turn();
  assert.equal(hero.querySelectorAll('.st-podium').length,1);
  assert.ok(hero.querySelector('[data-go=market][data-market-view=history]'));
  assert.ok(d.querySelector('.editorial-mobile-nav [data-go=market]'));
  assert.ok(d.querySelector('#editorialMenu [data-go=history]'));
  const people=d.getElementById('playerGrid');
  for(const p of [...active,{name:'Histórico'}]){
    const card=d.createElement('article');
    card.dataset.profilePlayer=p.name;
    people.append(card);
  }
  await turn();
  assert.equal(people.querySelectorAll('article:not([hidden])').length,active.length);
  d.querySelector('[data-people=all]').click();
  assert.equal(people.querySelectorAll('article:not([hidden])').length,active.length+1);
  assert.equal(snapshot(),before);
  assert.equal(d.getElementById('playerModal').outerHTML,modal);
  w.testTools.preseason();
  assert.match(hero.querySelector('h1').textContent,/Podio 2025\/26/);
  assert.equal(hero.querySelector('.st-podium'),shell);
  assert.equal(hero.querySelector('.st-links'),shortcuts);
  assert.equal(hero.querySelector('.st-winner'),null);
  assert.equal(replacements.length+changes.takeRecords().length,0);
  changes.disconnect();
});

test('Champions and Historia retain the complete archive, standings and profile targets',async t=>{
  const dom=new JSDOM(read('index.html'),{url:'https://league.test/',runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  const modal=d.getElementById('playerModal').outerHTML;
  w.eval(read('league-roster.js'));
  w.fixture=w.CubanRoster.project(JSON.parse(read('data.json')));
  const before=JSON.stringify(w.fixture);
  w.eval(read('app.js').replace(/init\(\);\s*$/,'')+`
    DATA=window.fixture;
    renderGeneral();renderPoints();renderPalmares();renderSeasons();renderSeasonChampions();renderRecords();
    renderChampions();setupChampionsCalendarToggle();
    window.archiveTools={renderChampions,renderGeneral,setHistoryHubView,setHistoricalTableView};
  `+read('stadium.js'));
  const {renderChampions,renderGeneral,setHistoryHubView,setHistoricalTableView}=w.archiveTools;
  const all=s=>[...d.querySelectorAll(s)],get=s=>d.querySelector(s);
  const {champions,historicalTables,awards}=w.fixture;
  assert.equal(get('#championsSeason').textContent,'Temporada '+w.fixture.currentSeason);
  assert.equal(get('.champions-defending-card').dataset.profilePlayer,champions.defendingChampion);
  assert.equal(all('#groupGrid .champions-score-row').length,19);
  assert.equal(all('#championsCalendarPanel .champions-calendar-dates li').length,13);
  get('#championsCalendarToggle').click();
  assert.equal(get('#championsCalendarPanel').getAttribute('aria-hidden'),'false');
  for(const [i,button] of all('#stadiumGroups button').entries()){
    button.click();
    const group=get('#groupGrid .champions-group:not(.st-other-group)');
    assert.equal(group.querySelector('h3').textContent,champions.groups[i].name);
    assert.deepEqual(new Set([...group.querySelectorAll('[data-profile-player]')].map(el=>el.dataset.profilePlayer)),new Set(champions.groups[i].teams));
  }
  const days=all('.champions-group:first-child .champions-day-head').map(el=>el.textContent);
  for(const row of all('#groupGrid .champions-score-row')){
    assert.deepEqual([...row.querySelectorAll('.champions-points-cell')].map(el=>el.dataset.round),days);
    assert.equal(row.querySelectorAll('strong').length,4);
  }
  get('#championsCalendarPanel .is-final strong').textContent='Liga J36';
  renderChampions();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(get('#bracket .round:last-child strong').textContent,'Liga J36');
  assert.equal(get('#stadiumGroups [aria-pressed=true]').textContent,champions.groups.at(-1).name);
  setHistoryHubView('seasons');
  for(const entry of historicalTables.seasonArchive){
    const select=get('#seasonSelect');
    select.value=entry.season;
    select.dispatchEvent(new w.Event('change'));
    const results=entry.results||[];
    assert.equal(all('#seasonContent .season-result-row').length,results.filter(r=>r.division===1).length);
    assert.equal(all('#seasonContent .second-team').length,results.filter(r=>r.division===2).length);
  }
  setHistoryHubView('historical');
  for(const tab of all('#history .history-subtabs button')){
    setHistoricalTableView(tab.dataset.hist);
    assert.equal(d.getElementById(tab.getAttribute('aria-controls')).hidden,false);
  }
  for(const option of all('#sortGeneral option')){
    renderGeneral(option.value);
    assert.equal(get('#historicalPodium .historical-podium-1').dataset.profilePlayer,get('#historyGeneralRows [data-profile-player]').dataset.profilePlayer);
    for(const row of all('#historyGeneralRows tr'))assert.equal(row.cells.length,12);
  }
  assert.ok(get('#historyGeneralRows .standings-mini-badge svg'));
  assert.equal(all('#historyPointsRows tr').length,historicalTables.pointsRanking.length);
  assert.equal(all('#seasonChampions article').length,historicalTables.seasonChampions.length);
  for(const card of all('#seasonChampions article'))assert.ok(card.querySelectorAll('img').length<=1);
  assert.equal(all('#championsLegacy article').length,champions.history.length);
  setHistoryHubView('records');
  assert.equal(all('#awardGrid article').length,awards.length);
  assert.equal(all('#recordGrid article').length,Number(get('#recordsMeta b').textContent));
  assert.equal(d.getElementById('playerModal').outerHTML,modal);
  assert.equal(JSON.stringify(w.fixture),before);
});
