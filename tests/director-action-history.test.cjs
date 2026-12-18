'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {closedActions,playerActions}=require('../director/action-history.mjs');
const {project}=require('../director/projection.mjs');
const {breakdown}=require('../director/insights.mjs');
const season='2026-27',now=Date.parse('2026-12-18T15:30:00Z');
const round={day:17,start:Date.parse('2026-12-19T13:00Z')};
const at='2026-12-17T18:32:00Z';
const team='real-madrid',fixture={opponent:'getafe',home:true};
const receipt=[15,50,7,'s','gaay',{minutes:90,keypasses:0,xg:0.43,sofa:7.8,secret:'<bad>'}];
const candidates=Array.from({length:19},(_,i)=>({id:String(800000+i),ownerId:i+1,team,
  fixture,position:'MC',chance:.8,probability:80}));
const scoring={season,cards:Object.fromEntries(candidates.map(p=>[p.id,'16:7s:50'])),at:'2026-12-15T08:00Z'};
const batch={day:16,at,players:Object.fromEntries(candidates.map(p=>[p.id,receipt]))};
const packet={...scoring,actionHistory:{version:1,rounds:[batch]}};
const run=(info,extra={})=>project(candidates,{now,round,market:{season},scoring:info,...extra}).players;

test('las 19 plantillas comparten acciones con puntos sin brazalete. Sin bonificación doble ni campos privados',()=>{
  const base=run(scoring),fresh=run(packet),reference=run(packet,{skipActions:true});
  assert.equal(new Set(fresh.map(p=>p.ownerId)).size,19);
  for(const [i,p] of fresh.entries()){
    assert.equal(p.closedActions.goals,1);
    assert.equal(p.closedActions.assists,2);
    assert.equal(p.closedActions.rows[0].metrics.keypasses,0);
    assert.equal(p.closedActions.rows[0].metrics.saves,undefined);
    assert.equal(p.closedActions.rows[0].metrics.secret,undefined);
    assert.equal(p.base,base[i].base);assert.deepEqual(p.premiums,base[i].premiums);
    assert.equal(reference[i].closedActions,undefined);
    const html=breakdown(p);
    assert.match(html,/Acciones registradas · J16/);assert.match(html,/Asistencia ×2/);
    assert.match(html,/Pases clave 0/);assert.doesNotMatch(html,/Paradas|<bad>/);
  }
});

test('ignora acciones futuras, duplicadas, de otra temporada, equipo, rival, puntuación o papel',()=>{
  for(const rounds of [[batch,batch],[{...batch,day:17}],[{...batch,at:new Date(now+1).toISOString()}],
     [{...batch,at:'2026-12-12T10:00Z'}]]){
    assert.ok(!run({...packet,actionHistory:{version:1,rounds}})[0].closedActions);
  }
  assert.deepEqual(closedActions({...packet,season:'2025-26'},round,now),[]);
  const p=run(packet)[0];
  for(const [i,value] of [1,2,8,'b','g<script>'].entries()){
    const row=receipt.slice();row[i]=value;
    assert.equal(playerActions([{...batch,at:Date.parse(at),players:{[p.id]:row}}],p,p.history),null);
  }
});
test('la media sin acciones decisivas exige minutos observados, tres titularidades comparables y orden de juego',()=>{
  const p=candidates[0],played=[],batches=[];
  for(const [i,minutes] of [90,60,72,59,null,90,90].entries()){
    const day=[17,18,23,19,20,21,22][i],role=i===6?'b':'s';
    played.push({day,opponent:'osasuna',at:i,base:i,role});
    batches.push({day,at:10,players:{[p.id]:[15,50,i,role,i===5?'r':'',{minutes}]}});
  }
  const stats=playerActions(batches,p,played);
  assert.equal(stats.quietN,3);assert.equal(stats.quietMean,1);
  assert.equal(stats.rows[0].day,22);
  assert.equal(playerActions(batches.slice(1),p,played).quietMean,null);
});
