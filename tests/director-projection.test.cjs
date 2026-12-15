'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {timeline,fixtures,clubByCode}=require('../director/fixtures.mjs');
const {decode,weights,project}=require('../director/projection.mjs');
const {simulate,trials}=require('../director/simulate.mjs');
const {bonus,reprice}=require('../director/core.mjs');
const {assess}=require('../director/brief.mjs');
const {breakdown,comparison}=require('../director/insights.mjs');
const now=Date.parse('2026-12-14T18:00:00Z'),season='2026-27';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b);
const team='villarreal',games=timeline();
const codes=new Map(Array.from({length:1500},(_,i)=>[clubByCode(i),i]));
const entry=(day,points)=>day+':'+points+':'+codes.get(games.get(team+'/'+day).opponent);
const points=[entry(1,'x'),entry(2,'-1s'),entry(3,'0b'),entry(4,'7s'),entry(5,'u'),entry(6,'x')].join(',');
const round={day:17,start:Date.parse('2026-12-19T13:00:00Z')};
const player={id:'test',position:'DF',name:'<jugador>',person:{id:'one'},team,fixture:{home:false,opponent:'osasuna'}};
function get(chance,card=points,includeReference=false){
  const scoring={season,at:new Date(now).toISOString(),cards:{test:card}};
  return project([{...player,chance,probability:chance*100}],{scoring,now,round,market:{season},includeReference}).players[0];
}
test('la cronología comprueba cada rival y respeta adelantos, aplazamientos y el primer partido',()=>{
  assert.equal(new Set(fixtures.map(([d,h])=>h+'/'+d)).size,162);
  for(const [d,h,a] of fixtures){
    assert.equal(games.get(h+'/'+d).opponent,a);assert.equal(games.get(a+'/'+d).opponent,h);
    assert.ok(codes.has(h)&&codes.has(a));
  }
  const early=fixtures.find(g=>g[0]===23);
  const card='23:7s:'+codes.get(early[2]);
  assert.deepEqual(decode(card,early[1],games,early[3]*1000+60000,15),[]);
  assert.deepEqual(decode(card,early[1],games,now,17).map(x=>x.base),[7]);
  assert.deepEqual(decode(card,early[1],games,now,23),[]);
  assert.deepEqual(decode('1:18s:999',team,games,now,17),[]);
  assert.deepEqual(decode(points+','+entry(2,4),team,games,now,17),[]);
  const late=games.get('athletic-club/8');
  assert.ok(late.at>games.get('athletic-club/15').at);
  assert.deepEqual(decode('8:12s:14','athletic-club',games,late.at-1,16),[]);
});
test('media de Mister incluye negativos, ceros y suplentes, sin convertir ausencias en notas',()=>{
  const p=get(.8);assert.deepEqual(p.scores,[-1,0,7]);assert.equal(p.average,2);
  assert.equal(p.parts[0].n,3);assert.equal(p.history.length,6);
  assert.equal(get(.8,entry(1,'x')).supported,false);
  assert.equal(get(0).supported,false);assert.equal(reprice(get(.59),1).eligible,false);
  assert.equal(reprice(get(.6),1).eligible,true);
  assert.equal(project([],{now,round,scoring:{season:'2025-26'},market:{season}}),null);
});
test('desde el 70 % inclusive, 95 % idéntico y titularidad al 5 % sin segundo descuento',()=>{
  const a=get(.70),b=get(1);
  assert.equal(a.parts.length,6);
  assert.equal(a.byRole,false);
  assert.equal(get(.70,points,true).previousBase,a.base);
  assert.equal(weights.starter,5);assert.equal(Object.values(weights).reduce((x,y)=>x+y),100);
  assert.deepEqual(a.parts.slice(0,-1),b.parts.slice(0,-1));
  near(b.base-a.base,(b.parts.at(-1).value-a.parts.at(-1).value)*.05);
  for(const p of [a,b]){
    near(p.parts.reduce((sum,x)=>sum+x.value*x.weight/100,0),p.base);
    near(p.scenarios.start+p.scenarios.sub+p.scenarios.unused,1);
    near(p.outcomes.reduce((sum,[,w])=>sum+w,0),1);
    near(p.scenarios.outcomes.reduce((sum,[,w])=>sum+w,0),1);
    for(const price of [4999999,5000000,10000000,10000001]){
      near(reprice(p,price).extra,p.outcomes.reduce((s,[n,w])=>s+w*bonus(n,price),0));
    }
  }
});
test('por debajo del 70 % usa el escenario completo una sola vez y conserva la base anterior solo para el cierre',()=>{
  for(const chance of [.01,.27,1/3,.60,.6999]){
    const p=get(chance),close=get(chance,points,true),high=get(1);
    assert.equal(p.byRole,true);
    assert.equal('previousBase' in p,false);
    assert.equal(close.base,p.base);
    assert.deepEqual(p.parts.map(p=>p.key),['startRole','reserveRole']);
    assert.deepEqual(p.outcomes,p.scenarios.outcomes);
    near(p.base,p.parts.reduce((n,x)=>n+x.value*x.weight/100,0));
    near(p.base,p.scenarios.outcomes.reduce((n,[x,w])=>n+x*w,0));
    near(close.previousBase,high.base+(p.base-high.parts.at(-1).value)*.05);
    near(p.scenarios.start+p.scenarios.sub+p.scenarios.unused,1);
    for(const price of [4999999,5000000,10000000,10000001])
      near(reprice(p,price).extra,p.outcomes.reduce((s,[n,w])=>s+w*bonus(n,price),0));
    const d=new JSDOM(breakdown(p)).window.document;
    assert.equal(d.querySelectorAll('.dd-chances b').length,3);
    assert.match(d.body.textContent,/menos del 70 %/);
    assert.doesNotMatch(d.body.textContent,/undefined|NaN|333333/);
  }
});
test('10.000 simulaciones reproducibles, empates repartidos, compara extra y no total',()=>{
  const cap=(id,mult,n)=>({id,eligible:true,mult,outcomes:[[n,1]]});
  const draw=captains=>simulate({round,captains});
  const pair=[cap('a',3,5),cap('b',2,10)];
  assert.equal(trials,10000);
  const [a,b]=draw(pair);
  assert.equal(a.win,.5);assert.equal(b.win,.5);assert.equal(a.high,0);assert.equal(b.high,1);
  const result=draw([cap('a',3,6),cap('b',1.5,16),cap('c',3,-1)]);
  assert.equal(result[0].win,1);assert.equal(result[1].win,0);assert.equal(result[2].low,1);
  const mixed={...cap('x',2,10),scenarios:{outcomes:[[0,.3],[5,.7]]}};
  const first=draw([mixed]);assert.ok(Math.abs(first[0].low-.3)<.02);
  assert.deepEqual(first,draw([structuredClone(mixed)]));
  assert.deepEqual(draw([]),[]);
});
test('explicación móvil con notas, seis pesos, riesgo y nombres escapados',()=>{
  const p=reprice(get(.8),3000000),result={round,captains:[p],xi:{captain:p}};
  const html=breakdown(p)+comparison(result,x=>x.replaceAll('<','&lt;'));
  const d=new JSDOM(html).window.document;
  assert.equal(d.querySelectorAll('.dd-bars span').length,6);
  assert.equal(d.querySelectorAll('.dd-sum>div').length,8);
  assert.equal(d.querySelector('jugador'),null);
  for(const [start,sub] of [[2/3,.016],[.334,.333],[.755,.145],[0,0],[1,0]]){
    const captain={...p,scenarios:{...p.scenarios,start,sub,unused:1-start-sub}};
    const view=new JSDOM(comparison({...result,xi:{captain}},()=>'')).window.document;
    const shares=[...view.querySelectorAll('.dd-chances b')].map(el=>parseInt(el.textContent,10));
    assert.equal(shares.length,3);assert.equal(shares.reduce((a,b)=>a+b,0),100);
    assert.ok(shares.every(x=>x>=0&&x<=100));
  }
  assert.match(d.body.textContent,/10\.000 simulaciones/);assert.match(d.body.textContent,/5 %/);
});
test('el informe contrasta ficha y resultado, respeta ausencias y deja desacuerdos pendientes',()=>{
  const xi=Array.from({length:11},(_,i)=>({team,id:String(i),player:'p'+i,mult:3}));
  const select={xi,captain:'0',alt:'1'},r={day:3,model:select,pick:select};
  const scoring={season,at:new Date(now).toISOString(),cards:Object.fromEntries(xi.map((p,i)=>[p.id,entry(3,i?'2s':'x')]))};
  const model={playersByMisterId:new Map()};
  const report=()=>assess(r,model,[],scoring);
  assert.equal(report().total,20);assert.equal(report().extra,0);assert.equal(report().altExtra,4);
  scoring.cards[0]=entry(3,'u');assert.equal(report().total,null);
  scoring.cards[0]=entry(3,'4s');assert.equal(report().total,32);
  model.playersByMisterId.set('0',{matchdays:[{matchday:3,points:2}]});assert.equal(report().total,null);
});
