'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {bestXI,reprice}=require('../director/core.mjs');
const {evaluatePilot}=require('../director/market-notices.mjs');
const {reviewSide,sideFor}=require('../director/league-notices.mjs');
const {kinds,marketKinds,owner}=require('../director/alerts.mjs');
const now=Date.parse('2026-12-17T14:00:00Z'),day=86400000;
const at=ms=>new Date(ms).toISOString();
function scene(){
  function player(id,ownerId,position,base,value=6e6){
    const history=Array.from({length:12},(_,i)=>({role:i?'s':'b',at:now-(15-i)*day,
      day:i+1,home:!!(i%2),base:i?base:1}));
    return {id,name:id,ownerId,own:ownerId===owner,position,team:'team-'+id,base,history,scores:[base,base],
      value,chance:.95,probability:95,supported:true,premiums:{3:2*base,2:base,1.5:base/2}};
  }
  const players=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'].map((pos,i)=>
    player('p'+i,owner,pos,i===9?9:3));
  players.push(player('Libre',null,'DF',7,3e6),player('Alternativa','2','DF',7,3e6),
    player('Relevo','3','DL',9),player('Caro','3','MC',6));
  const shapes=new Map([['4-4-2',[1,4,4,2]]]);
  const own=players.filter(p=>p.own).map(p=>reprice(p,p.value));
  const team={players,participantId:1,shapes,own,xi:bestXI(own,shapes),scoredAt:now,capturedAt:now,
    round:{start:now+2*day,cutoff:now+day,day:17}};
  const board={players:players.map(({id,ownerId,position})=>({id,ownerId,position,
    clause:({p9:5e6,Alternativa:4e6,Relevo:8e6,Caro:30e6})[id]||32e6})),
    managers:[owner,'2','3','20'].map((id,i)=>({id,name:['Ernesto','Rival','Otro','Retirado'][i],participantId:i===3?20:i+1})),
    funds:{marketAt:at(now),observedAt:at(now),status:'ok',balance:9999999},events:[]};
  const packet={at:at(now),date:'2026-12-17',marketAt:at(now),events:[],day:17,kickoff:at(team.round.start),board};
  return {team,board,packet};
}
const sale=(amount,patch={})=>({from:'2',to:'3',amount,date:'2026-12-17',playerId:'Relevo',...patch});
const run=({team,packet},previous,enabled=kinds)=>evaluatePilot(previous,packet,team,enabled);
function quiet(){
  const x=scene();
  x.team.players.find(p=>p.id==='Libre').probability=50;
  x.board.players.find(p=>p.id==='p9').clause=9e6;
  return run(x,null).state;
}
test('first read, both upgrade paths and individual settings are silent for historical events',()=>{
  const x=scene();x.board.events=[sale(25e6)];
  const before=structuredClone(x);
  for(const prev of [null, {team:quiet().team}]){
    const first=run(x,prev);
    assert.deepEqual(first.lines,[]);
    assert.deepEqual(first.checks,{cash:true,sports:true,budget:true});
    assert.ok(first.state.market.signing.ids.includes('Libre'));
    assert.ok(first.state.market.protect.ids.includes('p9'));
    assert.deepEqual(run(x,first.state).lines,[]);
    assert.doesNotMatch(JSON.stringify(first.state),/9999999|funds|balance|budget|estimate/);
  }
  assert.deepEqual(x,before);
  const result=run(x,quiet());
  assert.equal(result.lines.length,3);
  assert.ok(result.marketOnly);
  for(const k of marketKinds)assert.equal(run(x,quiet(),[k]).lines.length,1);
  const disabled=run(x,quiet(),['xi']);
  assert.deepEqual(disabled.lines,[]);
  assert.deepEqual(run(x,disabled.state).lines,[]);
  assert.deepEqual(run(x,run(x,run(x,quiet()).state).state).lines,[]);
});
test('another side gets the three market alerts with its own optional price cap and no private budget',()=>{
  const {team,board,packet}=scene();
  delete board.funds;
  team.participantId=4;board.managers[0].participantId=4;
  const side=sideFor(board,4);
  const device={...side,enabled:marketKinds,baseline:{...quiet(),managerId:side.managerId}};
  board.events=[sale(25e6)];
  const run=limit=>reviewSide(packet,team,side,{...device,limit});
  assert.equal(run(null).lines.length,3);
  assert.equal(run(2e6).lines.length,2);
  assert.match(run(3e6).lines.join(' '),/Comprueba saldo y subasta/);
  assert.doesNotMatch(run(3e6).lines.join(' '),/Tope orientativo 4 M/);
  assert.throws(()=>reviewSide(packet,team,side,{...device,id:2}),/invalid_side/);
  team.own[0].ownerId='3';
  assert.throws(()=>run(null),/wrong_squad/);
});
test('new free player has an affordable comparative bid and a multi-week gain, no invented auction',()=>{
  const x=scene(),prev=quiet(),options=['signing'];
  const msg=run(x,prev,options).lines.join('');
  assert.match(msg,/Libre libre · 3 M.+mejora 5 de 5.+4 M/);
  const original=x.team.players.find(p=>p.id==='Libre');
  for(const patch of [{status:'injured'},{status:'doubt'},{status:'suspended'},{probability:69},
    {scores:[2]},{value:12000000},{unlistedBy:3},{history:[]},{base:2,history:original.history.map(h=>({...h,base:2})),premiums:{3:0,2:0,1.5:0}}]){
    const changed=scene();
    Object.assign(changed.team.players.find(p=>p.id==='Libre'),patch);
    assert.deepEqual(run(changed,prev,options).lines,[]);
  }
  const other=x.board.players.find(p=>p.id==='Alternativa');
  other.clause=2e6;
  assert.deepEqual(run(x,prev,options).lines,[]);
  other.clause=4e6;
  x.board.funds.balance=3500000;
  assert.match(run(x,prev,options).lines[0],/Puja sugerida al valor/);
  Object.assign(x.board.funds,{status:'rounded',balance:null,estimate:3000000,unit:100000});
  assert.deepEqual(run(x,prev,options).lines,[]);
  Object.assign(x.board.funds,{estimate:5000000,marketAt:at(now-3600000)});
  assert.deepEqual(run(x,prev,options).lines,[]);
  x.board.funds=null;
  assert.deepEqual(run(x,prev,options).lines,[]);
});
test('protection requires an actual costly comparable substitute and an open clause window',()=>{
  const x=scene(),prev=quiet(),options=['protect'];
  const q=id=>x.board.players.find(p=>p.id===id);
  assert.match(run(x,prev,options).lines[0],/p9.+5 M.+Relevo.+8 M/);
  q('Relevo').clause=6999999;
  assert.deepEqual(run(x,prev,options).lines,[]);
  q('p9').clause=1e7;q('Relevo').clause=12500000;
  assert.deepEqual(run(x,prev,options).lines,[]);
  q('Relevo').clause=13e6;
  assert.equal(run(x,prev,options).lines.length,1);
  q('Relevo').clause=null;
  assert.deepEqual(run(x,prev,options).lines,[]);
  q('Relevo').clause=13e6;
  x.team.round.cutoff=now;
  assert.deepEqual(run(x,prev,options).lines,[]);
  x.team.round.cutoff=now+day;
  const sub=x.team.players.find(p=>p.id==='Relevo');
  sub.ownerId=q('Relevo').ownerId=owner;sub.own=true;
  x.team.own.push(reprice(sub,sub.value));
  assert.deepEqual(run(x,prev,options).lines,[]);
});
test('a different position is eligible when the full XI can change formation',()=>{
  const x=scene(),prev=quiet();
  x.team.shapes.set('4-5-1',[1,4,5,1]);
  const peer=x.team.players.find(p=>p.id==='Relevo');
  peer.position='MC';peer.base=12;
  peer.history.forEach(g=>{if(g.role==='s')g.base=12;});
  x.board.players.find(p=>p.id==='Relevo').position='MC';
  assert.match(run(x,prev,['protect']).lines[0],/Relevo \(MC\).+Cambia el esquema/);
});
test('gross proceeds are grouped by seller and Madrid date, spending reduces exposure without assuming a balance',()=>{
  const x=scene(),prev=quiet(),options=['windfall'];
  x.team=null;
  x.board.events=[sale(11e6),sale(9e6,{playerId:'p10'}),sale(30e6,{from:owner}),sale(50e6,{from:'20'}),
    sale(50e6,{date:null}),sale(50e6,{date:'2026-12-14'}),sale(30e6,{from:'3',to:'3'})];
  const result=run(x,prev,options);
  assert.equal(result.lines.length,1);
  assert.match(result.lines[0],/Rival cobró 20 M.+1 cláusula tuya/);
  assert.doesNotMatch(result.lines[0],/saldo|presupuesto|va a fichar/);
  x.board.events.reverse().forEach(e=>e.reference='rebuild');
  assert.deepEqual(run(x,result.state,options).lines,[]);
  x.board.events.push(sale(17e6,{from:'3',to:'2'}));
  assert.doesNotMatch(run(x,prev,options).lines[0],/tuya/);
  x.packet.date='2026-12-18';
  assert.deepEqual(run(x,result.state,options).lines,[]);
  x.board.events=[sale(19999999),sale(19e6,{date:'2026-12-18'}),sale(19e6,{from:'3',to:'2'})];
  assert.deepEqual(run(x,prev,options).lines,[]);
});
test('stale, mixed and incomplete data preserve the six original alerts and never reset the market memory',()=>{
  const x=scene(),prev=quiet();
  const valid=run(x,prev);
  x.packet.marketAt=at(now-day);
  x.team.own[0].status='injured';
  const gap=run(x,valid.state);
  assert.equal(gap.marketOnly,false);
  assert.deepEqual(gap.lines,['p0 se ha lesionado.']);
  assert.deepEqual(gap.state.market,valid.state.market);
  x.packet.marketAt=at(now);
  assert.deepEqual(run(x,gap.state).lines,[]);
  x.team.scoredAt=now-day*7;
  assert.deepEqual(run(x,prev,marketKinds).lines,[]);
  x.team.scoredAt=now;
  x.board.players[0].ownerId='3';
  assert.deepEqual(run(x,prev,marketKinds).lines,[]);
  x.board.managers[0].participantId=2;
  x.board.events=[sale(22e6)];
  assert.deepEqual(run(x,prev,marketKinds).lines,[]);
});
