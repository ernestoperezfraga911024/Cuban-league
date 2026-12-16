'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {example,clubBallot}=require('./fixtures/forecast-producer.cjs');
const {compile}=require('../scripts/forecast/editorial-producer.cjs');
const {layout}=require('../scripts/forecast/collect-team.cjs');
const {geometry}=require('../scripts/forecast/lineup-layout.cjs');
const produce=x=>compile(x.packet,x.review,x.roster,x.window);

function field(x,source,lines) {
  const doc=x.packet.docs[source==='comuniate'?'comuniate_team':source];
  const points=lines.flatMap((row,index)=>row.map((n,i)=>({
    kind:'starter',name:x.roster[n].name,x:100*(i+0.5)/row.length,y:lines.length-index
  })));
  x.packet.layouts[source]={...doc,points};
  return {rows:lines.map(()=>({source,sha256:doc.sha256}))};
}
const fourThreeThree=[[0],[1,2,3,4],[6,7,11],[5,9,8]];
const fourFourTwo=[[0],[1,2,3,4],[5,6,7,8],[9,10]];
function duel() {
  const x=example('atletico-madrid'), {review:r,packet:p,roster}=x;
  const id=n=>roster[n].id, name=n=>roster[n].name;
  r.fixture.home=p.team;
  r.fixture.matchday=17;
  r.fixture.key='laliga-2026-27-j17-atletico-madrid-test-away';
  for(const [source,s] of Object.entries(r.sources)){
    Object.assign(s.observed_fixture,r.fixture);
    const jp=source==='jornadaperfecta', ff=source==='futbolfantasy';
    const obs=p.observations[source];
    obs[5].probability=ff?70:jp?60:null;
    obs[9].probability=jp?null:50;
    if(!jp) obs[10]={name:name(11),probability:ff?70:null};
    s.alternatives=[{name:name(jp?11:10),probability:ff?50:jp?40:null}];
  }
  p.comuniate_alternatives.players=[{starter:name(9),...r.sources.comuniate.alternatives[0]}];
  r.selection={formation:'4-4-2',players:fourFourTwo.flat().map(n=>({id:id(n)})),
    layout:field(x,'jornadaperfecta',fourFourTwo)};
  r.selection.players[5].alternative_ids=[id(11)];
  r.selection.players[9].alternative_ids=[id(10)];
  Object.assign(r.selection.players[10],{no_supported_alternative:true,alternative_ids:[id(9)]});
  field(x,'futbolfantasy',fourThreeThree);
  field(x,'comuniate',fourThreeThree);
  const ff=p.layouts.futbolfantasy.points;
  [87,66,70,70,66,42,56,42,27,18,27].forEach((y,i)=>ff[i].y=y);
  const jp=p.layouts.jornadaperfecta.points;
  jp.push({...jp[5],kind:'alternative',name:name(11)});
  ff.push({...ff[9],kind:'alternative',name:name(10)});
  return x;
}

test('J17 Atlético: stronger compatible XI, then explicit review of Cardoso without an eligible alternative',()=>{
  const x=duel(),before=structuredClone(x),id=i=>x.roster[i].id;
  let issue;
  assert.throws(()=>produce(x),e=>{
    issue=e.issues[0];
    assert.deepEqual(issue.pending,[id(11)]);
    assert.equal(issue.formation,'4-3-3');
    const [base,ff]=issue.comparison.considered;
    assert.equal(ff.sum-base.sum,9);
    assert.equal(ff.support-base.support,1);
    return /67%/.test(e.message);
  });
  assert.deepEqual(x,before);
  const players=issue.players;
  players.find(p=>p.id===id(11)).no_supported_alternative=true;
  x.review.selection={formation:issue.formation,players,layout:{rows:issue.rows}};
  const out=produce(x),xi=out.payload.proposal.players;
  assert.deepEqual(xi.map(p=>p.id),fourThreeThree.flat().map(id));
  assert.equal(xi[7].probability,67);
  assert.deepEqual(xi[7].unavailable_options,[id(5)]);
  assert.equal(xi[9].alternative.id,id(10));
  assert.equal(out.payload.proposal.candidates.find(p=>p.id===id(10)).probability,58);
  assert.deepEqual(out.layout.promotions,[]);
  assert.equal(out.payload.j17_pairs.length,11);
  assert.equal(out.payload.proposal.formation,'4-3-3');
});

test('a tie on names and sum favours the best backed drawing, with one vote per real source',()=>{
  const x=example(), lines=[[0],[1,2,3,4],[5,6,7],[8,9,10]];
  field(x,'jornadaperfecta',[[0],[1,2,3,4],[5,6],[7,8,9],[10]]);
  field(x,'futbolfantasy',lines);
  assert.equal(produce(x).payload.proposal.formation,'4-2-3-1');
  field(x,'comuniate',lines);
  const out=produce(x);
  assert.equal(out.payload.proposal.formation,'4-3-3');
  assert.equal(out.layout.comparison.considered.find(t=>t.source==='futbolfantasy').shape_votes,2);
  assert.equal(out.payload.proposal.players.length,11);
  assert.equal(out.payload.j17_pairs,undefined);
  assert.equal(out.payload.comparison,undefined);
});

test('same percentage uses starter support before geometry votes and ignores invalid coordinates',()=>{
  const x=duel();
  x.packet.observations.futbolfantasy[10].probability=50;
  // Both 58%. Keep an evaluated alternative on the new slot.
  const {roster,review,packet}=x;
  review.selection.players[0].alternative_ids=[roster[12].id];
  review.sources.jornadaperfecta.alternatives.push({name:roster[12].name,probability:20});
  const points=packet.layouts.futbolfantasy.points;
  points.push({...points[7],name:roster[12].name,kind:'alternative'});
  review.sources.futbolfantasy.alternatives.push({name:roster[12].name,probability:20});
  packet.layouts.comuniate.sha256='old';
  const out=produce(x),[a,b]=out.layout.comparison.considered;
  assert.equal(a.sum,b.sum);
  assert.equal(b.support,a.support+1);
  assert.equal(out.payload.proposal.formation,'4-3-3');
  assert.deepEqual(out.layout.comparison.omitted,['comuniate']);
  points[1].x=points[2].x;
  assert.equal(produce(x).payload.proposal.formation,'4-4-2');
});

test('Comuniate uses the team pitch, skips non-player rows and keeps the starter literal',()=>{
  const body='<div class="cuerpo_campo"><div></div><div>'+['A','B'].map(n=>
    '<div class="jugador_campo"><div class="nombre_jugador">'+n+'<div class="alternativo">C</div></div></div>').join('')+'</div></div>';
  assert.deepEqual(layout(body,'comuniate').map(p=>[p.name,p.x,p.y]),[['A',25,1],['B',75,1]]);
  assert.deepEqual(layout(body+body,'comuniate'),[]);
});

test('only the approved club ballot can supply a P11 formation, malformed geometry still preserves valid votes',()=>{
  const x=example();
  clubBallot(x);
  const pts=x.packet.layouts.jornadaperfecta.points;
  const ballot=x.packet.predictions[0];
  ballot.data.participacion.forEach((v,i)=>v.jugador_posicion=pts[i].x+'-'+(5-pts[i].y));
  const read=produce(x);
  assert.ok(read.layout.comparison.considered.some(s=>s.source==='predicted11'));
  const row=geometry(x.packet,'predicted11');
  const unverified=structuredClone(x);
  unverified.review.predicted11={fixture_verified:false,reason:'Unverified leader in test.'};
  unverified.review.selection.layout.rows[0]={source:'predicted11',sha256:row.sha256};
  assert.throws(()=>produce(unverified),/sin once validado/);
  ballot.data.participacion[0].jugador_posicion='?';
  const after=produce(x);
  assert.ok(after.layout.comparison.omitted.includes('predicted11'));
  assert.deepEqual(after.payload,read.payload);
});
