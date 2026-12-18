'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {rank}=require('../forecast-comparison.js');
const {clubWeights}=require('../scripts/forecast/source-weights.cjs');
const sources=['cuban','comuniate','predicted11','futbolfantasy','jornadaperfecta'];
test('same denominator in each ranking, including a missing club leader, distinct locks and a withdrawal',()=>{
 const batch=(mode,j,team,n)=>sources.map(id=>[mode,j,team,id,n,'2026-12-18T05:00Z']);
 const rows=[...batch('round',17,'alaves',9),...batch('round',17,'getafe',11).slice(0,4),...batch('game',17,'alaves',10),...batch('round',18,'mallorca',8)];
 assert.equal(rank(rows,'round',17).list[0].hits,9);
 assert.equal(rank(rows,'round',17).total,2);
 assert.equal(rank(rows,'round',17).common,1);
 assert.equal(rank(rows,'round',null).common,2);
 assert.equal(rank(rows,'game',17).list[0].hits,10);
 assert.equal(rank(rows,'round',17,'getafe').common,0);
 assert.throws(()=>rank([...rows,rows[0]],'round',17));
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
