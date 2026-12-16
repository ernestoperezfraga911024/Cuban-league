'use strict';
const {fixtureOf}=require('../../scripts/forecast/editorial-producer.cjs');
function example(team='alaves') {
  const now=Date.now(),at=new Date(now).toISOString();
  const fixture={key:'laliga-2026-27-j13-alaves-test-away',season:'2026-27',home:'alaves',away:'test-away',matchday:13,kickoff_at:new Date(now+86400000).toISOString().replace(/\.\d+Z$/,'Z')};
  const roster=Array.from({length:14},(_,i)=>({id:team+'-'+(i+1),name:'Test player '+(i+1),team}));
  const packet={team,expected_fixture:fixture,docs:{},observations:{},rankings:[],predictions:[],p11_attempted_at:at};
  const review={fixture,availability_reviewed:true,confirmed_out:[],sources:{},predicted11:{fixture_verified:false,reason:'Acceso público no disponible en este test local.'},selection:{formation:'4-2-3-1',players:roster.slice(0,11).map(p=>({id:p.id,alternative_id:roster[11].id}))}};
  for(const id of ['futbolfantasy','jornadaperfecta','comuniate']) {
    const doc={url:'https://www.'+id+'.com/partidos/test',fetched_at:at,sha256:'a'.repeat(64)};
    packet.docs[id]=doc;if(id==='comuniate')packet.docs.comuniate_team=doc;
    packet.observations[id]=roster.slice(0,11).map(p=>({name:p.name,probability:null}));
    review.sources[id]={fixture_sha256:doc.sha256,lineup_sha256:doc.sha256,season:fixture.season,observed_fixture:fixtureOf(fixture),forecast:true,alternatives_complete:true,alternatives:[{name:roster[11].name,probability:null}]};
  }
  packet.comuniate_alternatives={...packet.docs.comuniate_team,players:structuredClone(review.sources.comuniate.alternatives)};
  let offset=0;
  const points=[1,4,2,3,1].flatMap((count,y)=>Array.from({length:count},(_,i)=>({name:roster[offset++].name,kind:'starter',x:100*(i+.5)/count,y})));
  packet.layouts={jornadaperfecta:{...packet.docs.jornadaperfecta,points}};
  review.selection.layout={rows:[1,4,2,3,1].map(()=>({source:'jornadaperfecta',sha256:packet.docs.jornadaperfecta.sha256}))};
  return {packet,review,roster,window:{notBefore:at,observedAt:at,expiresAt:new Date(now+7200000).toISOString()}};
}
module.exports={example};

function clubBallot(x) {
 const at=x.window.notBefore;
 const leader={id:'2',rank:1,url:'https://www.predicted11.com/es/usuario/leader'};
 x.packet.rankings=[{kind:'club',url:'https://www.predicted11.com/es/laliga/ranking-equipo/'+x.packet.team,fetched_at:at,authors:[leader]}];
 x.packet.docs.p11match={url:'https://www.predicted11.com/es/laliga/partido/test',fetched_at:at,sha256:'b'.repeat(64)};
 x.review.predicted11={fixture_verified:true,fixture_sha256:'b'.repeat(64),season:'2026-27',observed_fixture:fixtureOf(x.review.fixture)};
 x.packet.predictions=[{author_id:leader.id,url:leader.url,fetched_at:at,ballot_fetched_at:at,status:'complete_unvalidated',data:{participacion:x.roster.slice(0,11).map(p=>({nombre:p.name}))}}];
}
module.exports.clubBallot=clubBallot;

function priorityExample(){
 const x=example();
 for(const [source,starter,alternative] of [['futbolfantasy',50,50],['jornadaperfecta',60,40],['comuniate',50,null]]){
  x.packet.observations[source][6].probability=starter;
  x.review.sources[source].alternatives[0].probability=alternative;
 }
 x.packet.comuniate_alternatives.players=structuredClone(x.review.sources.comuniate.alternatives);
 clubBallot(x);
 x.packet.predictions[0].data.participacion[6]={nombre:x.roster[11].name};
 return x;
}
module.exports.priorityExample=priorityExample;

function uncoveredExample(){
 const x=example();
 const points=structuredClone(x.packet.layouts.jornadaperfecta.points);
 x.packet.layouts.futbolfantasy={...x.packet.docs.futbolfantasy,points};
 x.packet.comuniate_alternatives.players[0].starter=x.roster[0].name;
 for(const src of Object.values(x.packet.observations))src[6].probability=67;
 x.review.selection.players[6]={id:x.roster[6].id,no_supported_alternative:true,alternative_ids:[x.roster[7].id]};
 return x;
}
module.exports.uncoveredExample=uncoveredExample;

// A synthetic 49/43 duel with three explicit bench roles and no P11 ballot.
function benchDuel(){
 const x=example(),f=x.review.fixture;
 f.matchday=17;f.key=f.key.replace('j13','j17');
 for(const [id,source] of Object.entries(x.review.sources)){
  Object.assign(source.observed_fixture,{matchday:17,key:f.key});
  x.packet.observations[id][6].probability=43;
  source.alternatives[0].probability=49;
 }
 x.packet.comuniate_alternatives.players=structuredClone(x.review.sources.comuniate.alternatives);
 return x;
}
module.exports.benchDuel=benchDuel;
