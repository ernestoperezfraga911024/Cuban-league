'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parseFixtures,readFixtures,officialDates} = require('../scripts/mister-market/matchday-fixtures.cjs');

// Official J23 pairings, with two advanced fixtures and eight dates without
// times. The match IDs in this offline fixture are synthetic.
const pairs = [
  [[16,'real-sociedad'],[15,'real-madrid']],
  [[4,'fc-barcelona'],[2,'atletico-de-madrid']],
  [[21,'d-alaves','deportivo-alaves'],[6,'rc-celta']],
  [[3,'athletic-club'],[13,'c-a-osasuna','ca-osasuna']],
  [[5,'real-betis'],[17,'sevilla-fc']],
  [[26,'rc-deportivo'],[12,'malaga-cf']],
  [[7,'elche-c-f','elche-cf'],[11,'levante-ud']],
  [[8,'rcd-espanyol','rcd-espanyol-de-barcelona'],[14,'rayo-vallecano']],
  [[9,'getafe-cf'],[20,'villarreal-cf']],
  [[18,'valencia-cf'],[49,'r-racing-club']]
];
function page() {
  const date = '2027-02-07T00:00:00+00:00';
  const matches = pairs.map(([h,a],i) => ({
    id:i+1,subscription:{slug:'laliga-easports-2026'},
    slug:'temporada-2026-2027-laliga-ea-sports-'+(h[2]||h[1])+'-'+(a[2]||a[1])+'-23',
    home_team:{id:h[0],slug:h[1]},away_team:{id:a[0],slug:a[1]},date,status:'PreMatch'
  }));
  for (const [i,time,home_score,away_score] of [[0,'2026-12-02T18:00:00+00:00',0,4],[1,'2026-12-02T20:30:00Z',2,1]])
    Object.assign(matches[i], {status:'FullTime',time,date:time,home_score,away_score});
  return {matches,gameweek:{week:23,date},competition:'primera-division',season:'2026',statusCode:200,
    subscriptionSlug:'laliga-easports-2026',canonical:'https://www.laliga.com/laliga-easports/resultados/2026-27/jornada-23'};
}
function html(data) {
  return '<script type="application/json" id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:data}})+'</script>';
}
const parse = data => parseFixtures(html(data),23,Date.parse('2026-12-16T15:00:00Z'));

test('J23 keeps its February date and both December full-time results without scheduling eight midnight games',()=>{
  const matches = parse(page());
  assert.equal(officialDates[23],'2027-02-07');
  assert.deepEqual(matches.slice(0,2),[
    {home:'real-sociedad',away:'real-madrid',kickoff:'2026-12-02T18:00:00.000Z',status:'finished'},
    {home:'fc-barcelona',away:'atletico-madrid',kickoff:'2026-12-02T20:30:00.000Z',status:'finished'}
  ]);
  assert.equal(matches.length,10);
  assert.ok(matches.slice(2).every(m=>m.status==='scheduled'&&m.kickoff===null));
  const teams = matches.flatMap(m=>[m.home,m.away]);
  assert.deepEqual(teams.sort(),require('../catalog/players.json').clubs.map(c=>c.id).sort());
});

test('round calendar preserves all four published month ends and the December cutoff',()=>{
  assert.equal(officialDates.length,39);
  const closing = [];
  for (let j=1;j<=38;j++) {
    assert.match(officialDates[j],/^202[67]-\d\d-\d\d$/);
    if (j>1) assert.ok(officialDates[j]>officialDates[j-1]);
    if (officialDates[j].slice(0,7)!==officialDates[j+1]?.slice(0,7)) closing.push(j);
  }
  assert.deepEqual(closing,[3,7,10,14,17,22,26,29,33,38]);
  assert.equal(officialDates[17],'2026-12-20');
  assert.equal(officialDates[18],'2027-01-03');
});

test('unfinished, interrupted, live and unrecognized fixtures cannot imply full time from a score',()=>{
  const data = page(), game = data.matches[0];
  for (const [status,expected] of [['FirstHalf','live'],['HalfTime','live'],['SecondHalf','live'],
    ['Postponed','postponed'],['Suspended','postponed'],['Abandoned','unknown'],['PreMatch','unknown'],
    ['FullTime','finished']]) {
    game.status = status;
    assert.equal(parse(data)[0].status,expected);
  }
  for (const score of [undefined,null,-1,'0',1.5]) {
    game.home_score = score;
    assert.equal(parse(data)[0].status,'unknown');
  }
  game.home_score = 0;
  delete game.time;
  assert.equal(parse(data)[0].status,'unknown');
  game.time = game.date = '2027-02-07T16:00:00+01:00';
  assert.equal(parse(data)[0].status,'unknown');
  game.status='PreMatch';
  assert.equal(parse(data)[0].status,'scheduled');
  assert.equal(parse(data)[0].kickoff,'2027-02-07T15:00:00.000Z');
});

test('missing, duplicate, contradictory and foreign fixtures stop the read',()=>{
  for (const edit of [
    d=>d.matches.pop(), d=>d.matches.push(d.matches[0]), d=>d.matches[3].id=d.matches[4].id,
    d=>d.matches[1].away_team=d.matches[0].home_team,
    d=>d.matches[1].home_team.id=1000, d=>d.matches[0].away_team.slug='other',
    d=>d.matches[0].slug=d.matches[1].slug, d=>d.matches[1].subscription.slug='other',
    d=>d.matches[0].time='2026-12-02T18:00:00', d=>d.matches[0].time='2026-12-02T18:00:01Z',
    d=>d.matches[0].time=d.matches[0].date='2026-11-31T18:00:00Z',
    d=>d.gameweek.week=17, d=>d.gameweek.date='2026-12-02T00:00:00Z', d=>d.season='2025',
    d=>d.subscriptionSlug='other', d=>d.competition='segunda-division', d=>d.canonical+='9'
  ]) {
    const data=page();edit(data);
    assert.throws(()=>parse(data),/fixture/);
  }
  assert.throws(()=>parseFixtures(html(page())+html(page()),23),/missing_fixture_data/);
  assert.throws(()=>parseFixtures('<html>Unavailable</html>',23),/missing_fixture_data/);
  assert.throws(()=>parseFixtures('<script id="__NEXT_DATA__">bad json</script>',23),/invalid_fixture_data/);
});

test('anonymous official fetch is bounded to a single valid round and refuses unavailable responses',async t=>{
  const stub=t.mock.method(global,'fetch',async (url,options)=>{
    assert.equal(url,page().canonical);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    return new Response(html(page()),{headers:{'content-type':'text/html; charset=utf-8'}});
  });
  for (const j of [0,39,1.5,'17',undefined]) await assert.rejects(readFixtures(j),/invalid_matchday/);
  assert.equal(stub.mock.callCount(),0);
  assert.equal((await readFixtures(23)).length,10);
  stub.mock.mockImplementation(async()=>new Response('Unavailable',{status:503}));
  await assert.rejects(readFixtures(23),/fixture_source_unavailable/);
});
