'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {discoverFixture}=require('../scripts/forecast/fixture-discovery.cjs');
const {compile}=require('../scripts/forecast/editorial-producer.cjs');
const {example}=require('./fixtures/forecast-producer.cjs');
const co='https://www.comuniate.com/equipos/3/barcelona-alineacion';
const ff='https://www.futbolfantasy.com/laliga/equipos/barcelona';
const jp='https://www.jornadaperfecta.com/onces-posibles/';
const item={team:'fc-barcelona',comuniate_team_url:co,needs_fixture:true,paused:false};
const clock={slotAt:'2026-12-08T11:00:00Z',observedAt:'2026-12-08T11:01:00Z'};
function card(league='LaLiga',date='2026-12-12T18:30:00+01:00') {
  return `<article class="cm-match--upcoming"><a class="cm-match__link" href="/partido/26/1/16/malaga-barcelona"
    aria-label="Málaga - Barcelona, Visitante"><img class="cm-match__competition-icon" alt="${league}">
    <span class="cm-match__round">J16</span><time datetime="${date}"></time></a></article>`;
}
function pages(){
  return {[co]:card('Copa del Rey')+card(),[ff]:'<a class="team-match-preview" href="/partidos/123-malaga-barcelona">Previa</a>',
    [jp]:'<a class="jp-ui-match__link" href="/partido/123/malaga-barcelona"><i class="jp-ui-match__team"><img alt="Málaga"></i><i class="jp-ui-match__team"><img alt="Barcelona"></i><i class="jp-ui-match__round-label">J 16</i></a>'};
}
function discover(bodies,window=clock){
  const reads=[],captures=[];
  const reader={async read(url){reads.push(url);if(!bodies[url])throw Error('HTTP 403');return {body:bodies[url],url};}};
  return {reads,captures,result:discoverFixture(item,{...window,reader,capture:async page=>captures.push(page.url)})};
}
test('a null fixture yields three observed match links, independent of cup matches and URL IDs',async()=>{
  const {result,reads,captures}=discover(pages()), f=await result;
  assert.deepEqual(captures,reads);
  assert.deepEqual(f,{home:'malaga',away:'fc-barcelona',key:'laliga-2026-27-j16-malaga-fc-barcelona',matchday:16,
    season:'2026-27',kickoff_at:'2026-12-12T17:30:00Z',source_urls:{futbolfantasy:new URL('/partidos/123-malaga-barcelona',ff).href,
      jornadaperfecta:new URL('/partido/123/malaga-barcelona',jp).href,comuniate:new URL('/partido/26/1/16/malaga-barcelona',co).href}});
});
test('closed slots do no reads; a closed match, missing timezone or earlier incomplete card cannot be skipped',async()=>{
  for(const slotAt of ['2026-12-12T19:00:00Z','2026-12-13T11:00:00Z',null]){
    const d=discover(pages(),{...clock,slotAt});await assert.rejects(d.result,/turno/);assert.deepEqual(d.reads,[]);
  }
  const bodies=pages();bodies[co]=card('LaLiga','2026-12-08T21:00:00+01:00')+card();
  const d=discover(bodies,{...clock,slotAt:'2026-12-08T19:00:00Z'});await assert.rejects(d.result,/cerrado/);assert.deepEqual(d.reads,[co]);
  bodies[co]=card('LaLiga','2026-12-12T18:30:00')+card();await assert.rejects(discover(bodies).result,/incompleto/);
});
test('rejects wrong team, wrong round, multiple match links, foreign origins, and reports individual source denial',async()=>{
  for(const change of [b=>b[jp]=b[jp].replace('J 16','J 17'),b=>b[co]=card().replace('Málaga - Barcelona','Málaga - Getafe'),
    b=>b[jp]+=b[jp].replace('/123/','/999/'),b=>b[ff]=b[ff].replace('href="/','href="https://www.comuniate.com/'),
    b=>b[co]=card().replace('/26/','/25/')]){
    const b=pages();change(b);await assert.rejects(discover(b).result);
  }
  const b=pages();delete b[jp];const window={...clock,denied:new Map()};
  await assert.rejects(discover(b,window).result,/jornadaperfecta.*HTTP 403/);
  const next=discover(b,window);await assert.rejects(next.result,/jornadaperfecta.*HTTP 403/);
  assert.equal(next.reads.includes(jp),false);
});
test('review cannot switch the discovered match even if Predicted11 is unavailable',()=>{
  const x=example();x.packet.calendar_discovered=true;x.packet.expected_fixture={...x.packet.expected_fixture,matchday:14};
  assert.throws(()=>compile(x.packet,x.review,x.roster,x.window),/distinto del calendario/);
});
