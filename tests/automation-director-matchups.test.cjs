'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {positionContext}=require('../director/defense-context.mjs');
const {compare}=require('../director/lineups.mjs');
const {bestXI}=require('../director/core.mjs');
const {profile,checkCoverage}=require('../scripts/director-matchups.cjs');
test('Una lista de 19 revisados no sustituye el análisis de cada plantilla',()=>{
  const reviewed=Array.from({length:19},(_,n)=>n+1);
  const group={teams:reviewed.map(id=>({participant:{id}}))};
  const changes=reviewed.map(id=>({id,reason:'Partido y rival',risk:'Alternativa de la plantilla',sources:['https://example.org/']}));
  assert.doesNotThrow(()=>checkCoverage(group,{reviewed,changes}));
  changes[3].sources=[];changes[17].risk=' ';changes.pop();
  assert.throws(()=>checkCoverage(group,{reviewed,changes}),/missing_matchup_reports_4_18_19/);
});
const game=(day,base,opponent='rival',role='s',home=false)=>({day,at:day*86400000,opponent,home,role,base});
const fixture={home:false,opponent:'rival'};
function player(position,id,team='local'){
  return {id:String(id),name:'P'+id,team,position,fixture,history:[game(1,3),game(2,4,'a'),game(3,8,'b')],
    base:4,eligible:true,extra:id===1?8:2,probability:90,supported:true,chance:.9,scenarios:{start:.9,sub:0,unused:.1}};
}
test('El estudio empareja al mismo futbolista en la misma sede y selecciona figuras según la posición',()=>{
  const own=['PT','DF','MC','DL'].map((pos,i)=>player(pos,i+1));
  const stars=['PT','DF','DF','MC','MC','MC','DL','DL','DL'].map((pos,i)=>{
    const p=player(pos,100+i,'rival');
    p.history=[game(1,i+1,'local',i===0?'b':'s',true),game(2,4,'other','s',true)];
    return p;
  });
  const extra=player('PT',22,'extra');
  extra.history=[game(1,-3),game(2,0,'a'),game(3,9,'b','s',true),game(4,6,'c','b')];
  const r={scoredAt:100,own,players:[...own,...stars,extra]};
  const cache=new Map(),get=role=>positionContext(r,role,cache)[0];
  assert.deepEqual(get('DL').primary.map(p=>p.name),['P100','P102','P101']);
  assert.equal(get('DL').rotation.n,1);assert.equal(get('DL').full,null);
  assert.deepEqual(get('MC').primary.map(p=>p.name),['P105','P104','P103']);
  assert.deepEqual(get('PT').primary,get('DF').primary);
  assert.deepEqual(get('PT').paired,{n:1,worse:1,against:3,rest:6});
  assert.equal(get('PT').against.n,2);assert.equal(get('PT').against.mean,0);
  assert.equal(get('PT').full.n,1);assert.equal(get('PT').rotation,null);
});
test('Compara incluso el segundo suplente, los cambios de dibujo y el capitán del banquillo sin alterar el plan base',()=>{
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL','DF','DF','MC'].map((pos,i)=>player(pos,i+1));
  own[11].base=2;own[12].base=1;own[13].supported=false;own[13].status='suspended';
  const shapes=new Map([['4-4-2',[1,4,4,2]],['5-3-2',[1,5,3,2]]]);
  const r={scoredAt:1,own,players:own,shapes,round:{day:17},xi:bestXI(own,shapes)};
  const pool=new Map(),before=compare(r,pool);
  const result=profile({participant:{id:1},result:r},pool,new Map(),{});
  const swaps=result.scenarios.filter(s=>s[0].includes('13'));
  assert.ok(swaps.some(s=>s[1][0]==='2'&&s[2]==='4-4-2'));
  assert.ok(swaps.some(s=>s[1][0]==='6'&&s[2]==='5-3-2'));
  assert.ok(swaps.some(s=>s[3]==='13'));
  assert.ok(!result.scenarios.some(s=>s[0].includes('14')||s[3]==='14'));
  assert.deepEqual(compare(r,pool),before);
  assert.equal(new Set(result.scenarios.map(s=>JSON.stringify(s.slice(0,4)))).size,result.scenarios.length);
  assert.equal(result.roster.length,14);
  assert.ok(!JSON.stringify(result).includes('owner'));
  const draft={...r,xi:null,draft:{...r.xi,lineup:own.slice(1,11),gaps:['PT'],captain:own[1]}};
  const incomplete=profile({participant:{id:2},result:draft},pool,new Map(),{});
  assert.deepEqual(incomplete.gaps,['PT']);assert.deepEqual(incomplete.scenarios,[]);
});
