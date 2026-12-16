const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const {officialDates}=require('../scripts/mister-market/matchday-fixtures.cjs');
const read=file=>readFileSync(path.resolve(__dirname,'..',file),'utf8');

function page(t){
  const dom=new JSDOM(read('index.html'),{url:'https://example.test',runScripts:'outside-only'});
  const w=dom.window;
  t.after(()=>w.close());
  w.eval(read('league-roster.js'));
  w.fixture=JSON.parse(read('data.json'));
  w.CUBAN_LEAGUE_SUPABASE={url:'https://example.test',publishableKey:'unit-test'};
  w.eval(read('app.js').replace(/init\(\);\s*$/,`
    DATA=window.CubanRoster.project(window.fixture);
    window.fixtureAPI={
      roster:activeParticipants(),ends:MONTH_ENDS_2026_27,
      set(rows,milestones=[]){
        LIVE_MATCHDAY_ROWS=normalizeMatchdayRows(rows);
        PUBLISHED_MATCHDAYS=[...new Set(LIVE_MATCHDAY_ROWS.map(r=>r.matchday))].sort((a,b)=>a-b);
        LIVE_STATS_HAS_SYNCED=true;LIVE_STATS_STATUS='ready';
        MATCHDAY_MILESTONES=normalizeMatchdayMilestones(milestones);
        SELECTED_MATCHDAY=preferredMatchday();
      },
      league:cumulativeStandings,month:monthlyAchievementAwards,winter:winterAchievementAwards,
      badges:buildAchievementSnapshot,read:fetchPublishedStatsRows,calendar:buildCompetitionCalendar,
      cup:buildCupTournament,renderCup,renderClassificationMatchday,renderMatchdayCenter,
      lineup:day=>matchdayLineupProvisionalMarkup(matchdayLineupOfficialStats('Ernesto',day))
    };
  `));
  const api=w.fixtureAPI;
  const day=(matchday,phase='closed')=>api.roster.map((p,i)=>({
    participant_name:p.name,matchday,mister_rank:i+1,matchday_phase:phase,
    points:50-i,has_postponed_matches:phase!=='closed'
  }));
  assert.equal(api.roster.length,19);
  return {w,api,day,doc:w.document};
}

test('new phases reach Jornada, Copa and Champions with the same provisional rule',t=>{
  const {api,day,doc}=page(t);
  for(const [phase,label] of [['playing','En juego'],['advanced','Adelantada'],['postponed','Aplazada'],['verifying','En verificación']]){
    api.set([...day(4),...day(5),...day(6),...day(7,phase)]);
    const record=api.calendar().days[6];
    for(const kind of ['league','cup','champions'])assert.equal(record.events.find(e=>e.kind===kind).detail,'Provisional · '+label);
    assert.ok(api.lineup(7).includes(label));
    assert.equal(api.cup().rounds[3].eliminated,null);
    api.renderCup();
    assert.ok(doc.getElementById('cupHeroStatus').textContent.includes(label));
    if(phase!=='postponed')assert.doesNotMatch(doc.getElementById('cupDanger').textContent,/aplazad/i);
  }
  api.set([...day(4),...day(5),...day(6),...day(7)]);
  assert.equal(api.cup().rounds[3].status,'confirmed');
});

test('an early J23 remains available and counted but does not displace J17',t=>{
  const {api,day,doc}=page(t);
  api.set([...day(17,'verifying'),...day(23,'advanced')]);
  api.renderClassificationMatchday();api.renderMatchdayCenter();
  for(const id of ['classificationMatchdaySelect','publicMatchdaySelect']){
    const select=doc.getElementById(id);
    assert.equal(select.value,'17');
    assert.ok(select.querySelector('option[value="23"]'));
  }
  assert.equal(api.league(23)[0].points,100);
  assert.equal(api.calendar().latest,17);
  assert.equal(doc.getElementById('matchdayStatus').textContent,'Provisional · En verificación');
  assert.match(doc.getElementById('classificationMatchdaySummary').textContent,/provisional/i);
});

test('J17 closes December and winter once and only when the respective rounds are complete',t=>{
  const {api,day}=page(t);
  const dates=officialDates.slice(1);
  const markers=dates.map((dt,i)=>({
    matchday:i+1,matchday_date:i===22?'2026-12-04':dt,
    is_month_end:dt.slice(0,7)!==dates[i+1]?.slice(0,7),is_year_end:i===16
  }));
  assert.deepEqual(Array.from(api.ends),markers.filter(m=>m.is_month_end).map(m=>m.matchday));
  const rows=dates.slice(0,17).flatMap((_,i)=>day(i+1));
  const early=day(23,'advanced');early[1].points=500;
  const december=()=>api.month().find(x=>x.month==='2026-12');
  for(const incomplete of [rows.filter(r=>r.matchday!==16),rows.slice(0,-1)]){
    api.set([...incomplete,...early],markers);
    assert.equal(december(),undefined);assert.equal(api.winter().length,0);
  }
  api.set([...rows.filter(r=>r.matchday!==17),...day(17,'verifying'),...early],markers);
  assert.equal(december().provisional,true);
  assert.equal(api.winter().length,0);
  assert.equal(api.badges().players.get('Ernesto').get('player_month').meta.includes('diciembre'),false);
  api.set([...rows.filter(r=>r.matchday!==8),...day(8,'postponed'),...early],markers);
  assert.equal(december().provisional,false);assert.equal(api.winter().length,0);
  api.set([...rows,...early],markers);
  assert.equal(december().points,150);
  assert.equal(api.winter().length,1);assert.equal(api.winter()[0].points,850);
  assert.equal(api.winter()[0].name,'Ernesto');
  api.set(dates.flatMap((_,i)=>day(i+1)),markers);
  assert.equal(api.month().length,10);
  assert.deepEqual(Array.from(api.month().find(x=>x.month==='2027-02').matchdays),[23,24,25,26]);
});

test('a database that lacks matchday_phase still returns the original provisional flag',async t=>{
  const {w,api,day}=page(t);
  const queries=[];
  const pending=day(4,'postponed').map(({matchday_phase,...r})=>r);
  w.fetch=async url=>{
    const select=new URL(url).searchParams.get('select').split(',');
    queries.push(select);
    return select.includes('matchday_phase')?{ok:false,status:400}:{ok:true,json:async()=>pending};
  };
  api.set(await api.read('2026/27'));
  assert.equal(queries.length,2);
  assert.ok(queries.every(q=>q.includes('has_postponed_matches')));
  assert.equal(api.cup().rounds[0].status,'provisional');
});
