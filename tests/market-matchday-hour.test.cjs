'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {plan}=require('../scripts/mister-market/matchday-worker.cjs');
const {provisionalSnapshot}=require('../scripts/mister-market/matchday-hour.cjs');
const at='2026-12-20T15:56:00Z';
const games=Array.from({length:10},(_,i)=>({
 home:'h'+i,away:'a'+i,kickoff:i<4?'2026-12-19T18:00:00Z':i===4?'2026-12-20T13:00:00Z':
   i===5?'2026-12-20T15:15:00Z':'2026-12-20T17:30:00Z',status:i<5?'finished':i===5?'live':'scheduled'
}));
test('el final de un encuentro no espera al que sigue en juego, ni anticipa datos de los demás',()=>{
 const target={day:17,played:4,phase:'playing',eligible:games.slice(0,4)};
 assert.equal(plan(target,games,at).read,false);
 assert.equal(plan(target,games,at).games[4].status,'cooling');
 target.eligible.push(games[4]);
 const r=plan(target,games,at);
 assert.ok(r.read);assert.equal(r.final,false);assert.equal(r.phase,'playing');
 assert.equal(plan({...target,played:5},games,at).read,false);
 assert.equal(plan({...target,played:5,review:true},games,at).read,true);
 assert.equal(plan({...target,eligible:undefined},games,at).phase,'retry');
 assert.equal(plan(target,games.map((g,i)=>i===5?{...g,status:'unknown'}:g),at).phase,'retry');
 assert.equal(plan(target,games.map((g,i)=>i===6?{...g,status:'postponed'}:g),at).phase,'postponed');
 assert.equal(plan(target,games.map((g,i)=>i===4?{...g,kickoff:'2026-12-20T13:10:00Z'}:g),at).read,false);
 const all=games.map(g=>({...g,status:'finished'}));
 const end={...target,eligible:all,played:9};
 assert.equal(plan(end,all,'2026-12-20T23:30:00Z').final,false);
 assert.equal(plan({...end,played:10,phase:'verifying',confirmedOn:'2026-12-20'},all,'2026-12-21T11:30:00Z').final,true);
});
test('un capitán ya multiplicado, una posición vacía y el saldo negativo se conservan sin adelantar goles, tarjetas ni puntos en directo',()=>{
 const lineup=[['h4',12],['a5',9],['',-4]].map(([club_id,displayed_points],i)=>({club_id,player_id:'p'+i,slot_number:i+1,displayed_points,is_captain:i===0,captain_multiplier:i===0?3:1}));
 const source={rows:[{mister_rank:1,misterManagerId:'1',lineup,points:17},{mister_rank:2,misterManagerId:'2',lineup:[],negative_balance_no_score:true,points:0}],
   playerGoals:{players:{p0:1,p1:2}},digest:'unfiltered'};
 const payload={managers:[{misterManagerId:'1',lineup:lineup.map((s,i)=>({slotNumber:i+1,isEmpty:i===2,status:i===2?'empty':'scored',displayedPoints:s.displayed_points,
   goals:i+1,redCard:i===1?1:0,cleanSheet:i===1?1:0}))},{misterManagerId:'2',lineup:[]}]};
 const snap=provisionalSnapshot(source,payload,games);
 assert.equal(snap.rows[0].points,8);assert.equal(snap.rows[0].goals,1);
 assert.equal(snap.rows[0].lineup[0].captain_multiplier,3);
 assert.equal(snap.rows[0].clean_sheets,0);assert.equal(snap.rows[0].red_cards,0);assert.equal(snap.rows[1].points,0);
 assert.equal(snap.playerGoals.players.p1,undefined);assert.equal(source.rows[0].points,17);
 assert.equal(snap.rows[0].lineup[1].displayed_points,0);
 payload.managers[0].lineup[0].status='pending';
 assert.throws(()=>provisionalSnapshot(source,payload,games),/matchday_score_pending/);
});

test('se agrupan dos finales elegibles, un tercero espera su propio reloj y un cambio de fecha invalida el reloj anterior',()=>{
 const fixtures=games.map(g=>({...g,status:'finished'}));
 const t={day:17,played:5,phase:'playing',eligible:fixtures.slice(0,7)};
 const next=plan(t,fixtures,'2026-12-20T20:45:00Z');
 assert.equal(next.read,true);assert.equal(next.games.filter(g=>g.status==='finished').length,7);
 assert.equal(next.games[7].status,'cooling');
 fixtures[6].kickoff='2026-12-20T17:31:00Z';
 // Replace, rather than mutate, the clock as a server-issued snapshot.
 t.eligible[6]={...t.eligible[6],kickoff:'2026-12-20T17:30:00Z'};
 assert.equal(plan(t,fixtures,'2026-12-20T20:45:00Z').games[6].status,'cooling');
});
