'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scout}=require('../director/market-scout.mjs');
const {bestXI,reprice}=require('../director/core.mjs');
const {roles}=require('../director/continuity.mjs');
const {strategy}=require('../director/strategy.mjs');

const day=17,shapes=new Map([['4-4-2',[1,4,4,2]]]);
function player(id,position,points=3,value=8e6,cost=2e6){
  const history=Array.from({length:10},(_,i)=>({day:i+1,role:i?'s':'b',base:i?points:1}));
  return reprice({id,name:id,position,history,cost,value,scores:[points,points],
    base:points,supported:true,chance:.95,probability:95,
    premiums:{3:points*2,2:points,1.5:Math.round(points*1.5)-points}},value);
}
const team=()=>['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'].map((pos,i)=>player('p'+i,pos));
function fixture(pool,market,horizon=3){
  const players=[...pool,...market],byId=roles(players);
  const engine=strategy({players,byId,shapes,day,horizon,method:'schedule',cut:0});
  const evaluate=(squad,adds=[])=>{
    const xi=bestXI(squad,shapes);
    if(!xi)return null;
    const forecast=engine.evaluate(squad,xi,adds);
    if(horizon===1)forecast.sum=xi.total;
    return {xi,...forecast};
  };
  return {pool,market,budget:5e6,stay:evaluate(pool),evaluate,day,horizon,byId};
}
test('cada posición compara una compra aislada con su once de partida, sin vender ni sumar fijos',()=>{
  const pool=team(),market=[player('fijo','DL',7,8e6,5e6),player('caro','DF',7,8e6,4e6),
    player('mejor','DF',7),player('saldo','PT',20,8e6,5000001),player('suplente','MC',1)];
  const input=fixture(pool,market,1);
  const snapshot=structuredClone({pool,market});
  const checks=[];
  const result=scout({...input,market:[...market,pool[0]],pinned:['fijo'],evaluate:(squad,adds)=>{
    assert.deepEqual(squad,[...pool,...adds]);assert.equal(adds.length,1);
    checks.push(adds[0].id);
    return input.evaluate(squad,adds);
  }});
  assert.deepEqual(checks,['fijo','caro','mejor','suplente']);
  assert.deepEqual(result.positions.map(p=>[p.id,p.position,p.gain]),[['mejor','DF',8],['fijo','DL',8]]);
  assert.equal(result.captains[0].bonusGain,4);
  assert.equal(result.captains[0].weeks,1);
  assert.equal(result.captains.length,3);
  assert.deepEqual({pool,market},snapshot);
});
test('un once incompleto solo informa altas que cierran la vacante, sin inventar una ganancia',()=>{
  const input=fixture(team().slice(1),[player('suplente','DF'),player('portero','PT')]);
  assert.deepEqual(scout(input),{positions:[],captains:[],missing:['PT']});
  assert.deepEqual(scout({...input,budget:-1}),{positions:[],captains:[],missing:[]});
  assert.deepEqual(scout({...input,evaluate:()=>({sum:null})}),{positions:[],captains:[],missing:[]});
});
test('el radar cuenta el bonus frente al capitán de cada jornada y respeta el cambio de tramo',()=>{
  const pool=team(),candidate=player('cap','DL',4,4941000);
  pool[1]=player('actual','DF',6);
  candidate.future={price:{day:18,from:3,to:2,value:5000000}};
  const input=fixture(pool,[candidate]);
  input.byId.get(candidate.id).alert={name:'Rival',withStarts:1,withN:5};
  const radar=scout(input),row=radar.captains[0];
  assert.equal(row.weeks,1);
  assert.equal(row.mult,3);
  assert.equal(row.bonusGain,2);
  assert.equal(row.gain,radar.positions[0].gain);
  assert.match(row.trend,/×3 hasta J17.*×2 desde J18/);
  assert.match(row.reason,/Rival/);
});
test('la comparación incluye capitanes futuros, incluso si hoy no son la primera opción',()=>{
  const pool=team(),p=player('futuro','MC',4,5020000);
  pool[1]=player('actual','DF',6);
  p.future={price:{day:18,from:2,to:3,value:4999999}};
  const input=fixture(pool,[p]),row=scout(input).captains[0];
  const plan=input.evaluate([...pool,p],[p]);
  assert.equal(row.mult,3);
  assert.equal(row.weeks,2);
  assert.equal(row.bonusGain,plan.weeks.reduce((n,w,i)=>n+(w.captain.extra-input.stay.weeks[i].captain.extra),0));
  assert.match(row.trend,/×2 hasta J17.*×3 desde J18/);
  assert.match(row.reason,/Titular en 9 de 10/);
  const picks=scout(fixture(team(),[1,2,3,4].map(k=>player('c'+k,'MC',5+k))));
  assert.deepEqual(picks.captains.map(p=>p.id),['c4','c3','c2']);
});
