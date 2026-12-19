'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {rank}=require('../forecast-comparison.js');
const {clubWeights}=require('../scripts/forecast/source-weights.cjs');
const sources=['cuban','comuniate','predicted11','futbolfantasy','jornadaperfecta'];
const batch=(mode,j,team,n)=>sources.map(id=>[mode,j,team,id,n,'2026-12-18T05:00Z']);
const withoutP11=rows=>rows.filter(row=>row[3]!=='predicted11');
test('a missing required source still excludes the XI, with independent day, team and cutoff filters',()=>{
 const rows=[...batch('round',17,'alaves',9),...batch('round',17,'getafe',11).slice(0,4),...batch('game',17,'alaves',10),...batch('round',18,'mallorca',8)];
 assert.equal(rank(rows,'round',17).list[0].hits,9);
 assert.equal(rank(rows,'round',17).total,2);
 assert.equal(rank(rows,'round',17).common,1);
 assert.equal(rank(rows,'round',null).common,2);
 assert.equal(rank(rows,'game',17).list[0].hits,10);
 assert.equal(rank(rows,'round',17,'getafe').common,0);
 assert.throws(()=>rank([...rows,rows[0]],'round',17));
});
test('Racing counts for four sources without giving Predicted11 a zero or an invented XI',()=>{
 for(const mode of ['round','game']){
  const rows=[...withoutP11(batch(mode,17,'racing-santander',9)),...batch(mode,17,'sevilla',9)];
  const racing=rank(rows,mode,17,'racing-santander');
  assert.equal(racing.common,1);
  assert.deepEqual(racing.list.map(x=>[x.hits,x.coverage]),[[9,1],[9,1],[9,1],[9,1],[0,0]]);
  assert.equal(racing.list.at(-1).key,'predicted11');
  assert.equal(racing.list.at(-1).at,null);
  const day=rank(rows,mode,17);
  assert.equal(day.common,2);
  assert.deepEqual(day.list.map(x=>[x.hits,x.coverage]),[[18,2],[18,2],[18,2],[18,2],[9,1]]);
  assert.equal(day.list[0].at,null);
  assert.equal(day.list.at(-1).at,'2026-12-18T05:00Z');
 }
});
test('accumulated ranking uses each percentage and only accepts Predicted11 alongside the four required sources',()=>{
 const rows=[...withoutP11(batch('game',16,'racing',7)),...batch('game',17,'racing',9),
  ...batch('game',18,'racing',11).filter(r=>r[3]!=='cuban')];
 const result=rank(rows,'game',null,'racing');
 assert.equal(result.total,3);
 assert.equal(result.common,2);
 assert.deepEqual(result.list.map(x=>[x.key,x.hits,x.coverage]),[
  ['predicted11',9,1],['cuban',16,2],['futbolfantasy',16,2],['comuniate',16,2],['jornadaperfecta',16,2]
 ]);
 assert.equal(rank(rows,'game',18).list.every(x=>x.coverage===0),true);
});
test('a genuine zero still counts and is shown ahead of a missing forecast',()=>{
 const result=rank(withoutP11(batch('game',17,'racing',0)),'game',17);
 assert.equal(result.list[0].coverage,1);
 assert.equal(result.list.at(-1).coverage,0);
});
test('five-point guard for a calibrated profile, never compounds the adjustment',()=>{
 const base=clubWeights('alaves');
 assert.equal(clubWeights('alaves',{...base,comuniate:base.comuniate+5,futbolfantasy:base.futbolfantasy-5}).comuniate,25);
 assert.throws(()=>clubWeights('alaves',{...base,comuniate:base.comuniate+10,futbolfantasy:base.futbolfantasy-10}));
 assert.throws(()=>clubWeights('alaves',{...base,comuniate:35}));
});
test('only exact, unambiguous, team-specific identities count',async()=>{
 const {resolve}=await import('../supabase/functions/forecast-final-reader/reader.mjs');
 const names=Array.from({length:11},(_,i)=>'Nombre '+i);
 const team={roster:names.map((n,i)=>['id-'+i,n]),sources:[]};
 assert.equal(resolve(team,'comuniate',names).length,11);
 assert.throws(()=>resolve(team,'comuniate',names.slice(1)));
 assert.throws(()=>resolve(team,'comuniate',[names[1],...names.slice(1)]));
 team.roster.push(['other','Nombre 1']);
 assert.throws(()=>resolve(team,'comuniate',names));
});
test('FútbolFantasy mixed-case attribute in the deployed parser and HTML case folding both select exactly 11',async()=>{
 const {extract}=await import('../supabase/functions/forecast-final-reader/reader.mjs');
 for(const key of ['data-onceFF','data-onceff']){
  const players=Array.from({length:12},(_,i)=>({
    getAttribute:k=>k===key?(i===11?'alternativa':'titular'):null,
    querySelector:()=>({textContent:'Nombre '+i})
  }));
  const doc={querySelectorAll:selector=>selector==='.match-p11-side.row-visitante'?[{querySelectorAll:()=>players}]:[]};
  const names=extract(doc,'futbolfantasy','visitante',{});
  assert.equal(names.length,11);assert.equal(names[10],'Nombre 10');
  assert.throws(()=>extract(doc,'futbolfantasy','local',{}));
 }
});
