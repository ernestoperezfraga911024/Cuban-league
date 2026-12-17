'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {projectMarket,pricesFor}=require('../director/future.mjs');
const {windowEnd,returnsFor,comebackSample}=require('../director/returns.mjs');
const {reprice}=require('../director/core.mjs');
const {scenario}=require('../director/market-scenario.mjs');
const {optimize}=require('../director/optimizer.mjs');
const now=Date.parse('2026-12-17T20:30Z'),day=86400000;
const round={day:17,start:Date.parse('2026-12-19T13:00Z'),cutoff:Date.parse('2026-12-18T13:00Z')};
const calendar=[{day:18,games:[['other','home','2027-01-02T20:00Z']]},
  {day:19,games:[['home','other','2027-01-10T20:00Z']]}];
const report={team:'home',player_id:'wing',season:'2026-27',matchday:17,status:'injured',
  published_at:'2026-12-17T19:00Z',detail:'Lesión. Plazo estimado hasta finales de diciembre.'};
const priceDays=[15,16,17].map((d,i)=>({day:'2026-12-'+d,captured_at:'2026-12-'+d+'T20:00Z',
  prices:{striker:[4525000,4731000,4941000][i],other:[10100000,10060000,10020000][i]}}));
const opts={now,calendar,health:[report],priceDays};
const p=(id,position,points,value=12e6)=>reprice({id,name:id,team:'home',person:{id},position,value,
  base:points,scores:[points,points],chance:.95,probability:95,supported:true,
  history:Array.from({length:12},(_,i)=>({day:i+1,at:now-(16-i)*day,role:i?'s':'b',base:i?points:1})),
  premiums:{3:points*2,2:points,1.5:Math.round(points*1.5)-points}},value);
function example(){
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'].map((pos,i)=>
    ({...p('p'+i,pos,i===5?5:2,i===5?2e6:12e6),own:true}));
  const wing={...p('wing','DL',12),supported:false,unlistedBy:4,chance:0,status:'injured',eligible:false,probability:null,cost:140e6};
  const striker={...p('striker','DL',8,4941000),cost:56544000};
  return {round,players:[...own,wing,striker],own,deals:[wing,striker],capturedAt:now,scoredAt:now,
    shapes:new Map([['4-4-2',[1,4,4,2]]])};
}
function run(settings={}){
  const r=projectMarket(example(),{...opts,...settings});
  const s=scenario(r,{cash:60e6,moves:[{id:'wing',kind:'out',amount:140e6}]});
  return optimize(s.r,{...s,pinned:['striker'],maxBuys:1,horizon:5,now});
}
test('ventanas en español, cambio de año, jornada actual protegida y evidencia fechada',()=>{
  assert.equal(windowEnd(report.detail,now),'2026-12-31');
  assert.equal(windowEnd('Plazo estimado hasta principios de enero.',now),'2027-01-10');
  assert.equal(windowEnd('Plazo estimado hasta enero 2027.',now),'2027-01-31');
  assert.equal(windowEnd('Plazo estimado hasta enero o febrero.',now),null);
  const r=example();
  assert.equal(returnsFor(r,opts).get('wing').day,18);
  const updated={...report,detail:'Plazo estimado hasta principios de enero.'};
  assert.equal(returnsFor(r,{...opts,health:[updated]}).size,0);
  for(const patch of [{season:'2025-26'},{team:'other'},{status:'doubt'},{matchday:16},
    {published_at:'2026-12-18T12:00Z'},{published_at:'2026-11-30T12:00Z'},{detail:'Sin fecha'}])
    assert.equal(returnsFor(r,{...opts,health:[{...report,...patch}]}).size,0);
  assert.equal(returnsFor(r,{...opts,returns:new Map([['wing',17]])}).size,0);
  r.deals[0].status='suspended';
  assert.equal(returnsFor(r,{...opts,returns:new Map([['wing',18]])}).size,0);
});
test('la muestra cuenta apariciones tras ausencias, sin leer el futuro',()=>{
  const players=['s','s','b'].map(role=>({history:['s','s','s','b','x','x',role,'x','x','s']
    .map((role,i)=>({role,at:now-(8-i)*day}))}));
  assert.deepEqual(comebackSample(players,now),{n:3,starts:2});
});
test('dos movimientos coherentes, ambos umbrales, hora de inicio y actualización nocturna',()=>{
  const r=example();r.players.push({id:'other',value:10020000});
  const m=pricesFor(r,opts);
  const trend=m.get('striker').price;
  assert.deepEqual([trend.day,trend.from,trend.to,trend.delta,trend.gap],[17,3,2,206000,59000]);
  assert.equal(m.get('other').price.to,2);
  const early=now+6*3600000;
  assert.equal(pricesFor({...r,capturedAt:early},{...opts,now:early}).get('striker').price.day,17);
  assert.equal(pricesFor({...r,round:{...round,start:now+3600000}},opts).get('striker').price.day,18);
  const noHistory=pricesFor(r,{...opts,priceDays:priceDays.slice(1)}).get('striker');
  assert.equal(noHistory.watch.gap,59000);assert.equal(noHistory.price,undefined);
  const reversed=structuredClone(priceDays);
  reversed[0].prices.striker=4800000;
  assert.equal(pricesFor(r,{...opts,priceDays:reversed}).get('striker').price,undefined);
  assert.equal(pricesFor(r,{...opts,now:now+day}).get('striker').price,undefined);
  for(const [value,to] of [[4999999,3],[5000000,2],[10000000,2],[10000001,1.5]]){
    const t=pricesFor(r,{...opts,thresholds:new Map([['striker',{day:17,value}]])}).get('striker');
    assert.equal(t.price.to,to);
  }
});
test('el plan recalcula capitán, protege el presupuesto y aísla cada hipótesis en ambos onces',()=>{
  const r=example(),old=structuredClone(r);
  projectMarket(r,opts);assert.deepEqual(r,old);
  const o=run(),plan=o.plans[0];
  assert.equal(plan.net,56544000);assert.equal(plan.remaining,3456000);
  assert.equal(plan.adds[0].value,4941000);assert.equal(plan.adds[0].mult,2);
  assert.equal(plan.xi.captain.id,'p5');
  assert.ok(!o.initial.xi.lineup.some(p=>p.id==='wing'));
  const player=i=>o.initial.weeks[i].lineup.find(p=>p.id==='wing');
  assert.ok(player(0).chance<player(1).chance);
  assert.ok(o.initial.sum>o.after.sum);
  assert.equal(o.actual.sum,o.after.sum);
  const delayed=run({returns:new Map([['wing',19]])});
  const absent=run({returns:new Map([['wing',39]])});
  assert.ok(delayed.initial.sum<o.initial.sum&&absent.initial.sum<delayed.initial.sum);
  assert.equal(absent.initial.sum,absent.actual.sum);
  assert.equal(delayed.plans[0].sum,plan.sum);
  const hold=run({thresholds:new Map([['striker',{day:17,value:4941000}]])});
  const next=run({thresholds:new Map([['striker',{day:18,value:5000000}]])});
  assert.equal(next.plans[0].xi.captain.id,'striker');
  assert.equal(next.plans[0].weeks[0].captain.id,'p5');
  assert.ok(plan.sum<next.plans[0].sum&&next.plans[0].sum<hold.plans[0].sum);
  for(const [part,expected] of [['vuelve',delayed],['sin regreso',absent],['mantiene',hold],['×2 desde',next]]){
    const alt=plan.outlook.cases.find(t=>t.label.includes(part));
    assert.equal(alt.base,expected.initial.sum);assert.equal(alt.sum,expected.plans[0].sum);
  }
  assert.ok(run({health:[]}).plans[0].outlook.notes.some(q=>q.pending));
});
