'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {analyze,budget}=require('../director/core.mjs');
const {opponent,context}=require('../director/outlook.mjs');
const {purchases,purchaseWindow,rankedMarket}=require('../director/purchases.mjs');
const {pairings}=require('../director/pairings.mjs');
const {fixtures}=require('../director/fixtures.mjs');
const {plan}=require('../director/planner.mjs');
const {outlook}=require('../director/market-view.mjs');
const hour=3600000,now=Date.parse('2026-12-16T01:00:00Z'),M=1000000;
const funds=budget(10*M,0,0);
function scenario(patch={}){
  const player=(id,position,base,score,ownerId='self')=>{
    const history=Array.from({length:10},(_,i)=>({day:i+1,at:now-(30-i)*24*hour,
      role:i===0?'x':'s',base:i===0?null:score+(i%2?1:-1),home:i%2===0,opponent:i%2?'real-betis':'real-sociedad'}));
    return {id,position,name:id,history,scores:history.slice(1).map(g=>g.base),club:'Alavés',
      team:'alaves',own:ownerId==='self',ownerId,value:10*M,clause:10*M,base,fixture:{opponent:'elche',home:true},
      supported:true,probability:90,chance:.9,premiums:{2:base}};
  };
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','MC','DL'].map((p,i)=>player('p'+i,p,4,4));
  const deals=['other',null].flatMap((owner,i)=>[player('hoy'+i,'DL',9,2,owner),
    {...player('fondo'+i,'DL',7,9,owner),clause:6*M,value:6*M,...patch}]);
  return analyze({round:{day:17,start:now+50*hour,cutoff:now+26*hour},players:[...own,...deals],
    capturedAt:now,scoredAt:now,shapes:new Map([['4-5-1',[1,4,5,1]]])});
}

test('380 cruces únicos y 20 equipos por jornada, sin duplicar los adelantos de J23',()=>{
  const seen=new Set();
  for(let day=1;day<=38;day++){
    const pairs=pairings[day]||fixtures.filter(([d])=>d===day).map(([,a,b])=>[a,b]);
    assert.equal(pairs.length,10);
    assert.equal(new Set(pairs.flat()).size,20);
    for(const [home,away] of pairs){
      assert.notEqual(home,away);seen.add(home+'/'+away);
      assert.equal(opponent(home,day,now).opponent,away);
      assert.equal(opponent(away,day,now).home,false);
    }
  }
  assert.equal(seen.size,380);
  assert.equal(opponent('real-madrid',23,now).played,true);
  assert.equal(opponent('atletico-madrid',23,now).played,true);
  assert.equal(opponent('getafe',23,now).played,false);
  assert.deepEqual([17,35,36,37,38].map(purchaseWindow),[5,4,3,2,1]);
});
test('rival y campo proceden de notas de la posición, excluyen ausencias y limitan correcciones',()=>{
  const p={scores:[9,1],position:'DL',history:[
    {opponent:'a',home:true,base:9},{opponent:'b',home:false,base:1},{opponent:'a',home:true,base:null}]};
  const f=context([p,{position:'PT',history:[{opponent:'a',home:true,base:-10}]}]);
  const a=f(p,{opponent:'a',home:true}),b=f(p,{opponent:'b',home:false});
  assert.equal(a.n,1);assert.ok(a.adjust>0&&b.adjust<0&&a.adjust<=2);
  assert.equal(f(p,{played:true}),null);
});
test('la compra con mejor acumulado puede perder hoy en ambos mercados y los 19 perfiles',()=>{
  for(let id=1;id<=19;id++){
    const r={...scenario(),participantId:id},before=structuredClone(r);
    for(const free of [false,true]){
      const {pick,list}=purchases(r,funds,free,now);
      assert.equal(pick.id,'fondo'+Number(free));
      assert.ok(list[1].gain>pick.gain);
      assert.equal(pick.weekly.length,5);
      assert.ok(Math.abs(pick.weekly.reduce((a,b)=>a+b,0)-pick.planGain)<1e-7);
      assert.equal(pick.projection.games.length,4);
      assert.ok(new Set(pick.projection.games.map(s=>s.normal.base)).size>1);
      const html=outlook(pick,pick.projection,String,pick.weekly);
      for(let d=17;d<=21;d++)assert.ok(html.includes('J'+d));
      assert.doesNotMatch(html,/NaN|undefined/);
      const options=plan(r,{now,cash:6*M,source:free?'free':'clause',sell:false});
      assert.equal(options.horizon,5);
      assert.equal(options.prudent.adds[0].id,pick.id);
      assert.ok(Math.abs(options.prudent.sum-options.stay.sum-pick.planGain)<1e-7);
      assert.equal(options.prudent.weeks.length,4);
    }
    assert.deepEqual(r,before);
  }
});
test('la mejora no autoriza gastar reservas, comprar bajas ni saltar el cierre o el 70 %',()=>{
  const r=scenario();
  for(const free of [true,false]){
    assert.equal(purchases(r,budget(7*M,0,2*M),free,now).pick,null);
    assert.equal(purchases(r,funds,free,now,'PT').pick,null);
    assert.equal(purchases(r,funds,free,now+24*hour).pick,null);
    for(const patch of [{status:'suspended'},{status:'injured'},{status:'doubt'},{probability:69},
        {probability:null},{unlistedBy:3},{scores:[9]}]){
      assert.equal(purchases(scenario(patch),budget(6*M,0,0),free,now).pick,null);
    }
  }
  const late={...r,round:{...r.round,cutoff:now}};
  assert.equal(purchases(late,funds,false,now).pick,null);
  assert.ok(purchases(late,funds,true,now).pick);
  assert.equal(purchases({...r,scoredAt:now-8*24*hour},funds,true,now).pick,null);
});
test('vacante sin once de referencia, última jornada y partido adelantado no inventan puntos',()=>{
  const r=scenario();
  const short=analyze({...r,participantId:4,players:r.players.filter(p=>p.id!=='p10')});
  const pick=purchases(short,funds,true,now).pick;
  assert.ok(pick.teamTotal>0&&pick.completes);
  assert.equal(pick.planGain,null);
  const end={...r,round:{...r.round,day:38}};
  assert.equal(purchases(end,funds,false,now).pick.id,'hoy0');
  const j19={...r,round:{...r.round,day:19},deals:r.deals.map(p=>({...p,team:'real-madrid'}))};
  const early=rankedMarket(j19,now).deals[0];
  assert.equal(early.projection.games.at(-1).normal,null);
  assert.equal(early.weekly.at(-1),0);
});
