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

test('Mister sin ficha en directo mantiene el total bruto y exige la ficha del club ya habilitado', {timeout:45000}, async()=>{
 const {JSDOM}=require('jsdom');
 const {source}=require('../scripts/mister-market/matchday-reader.cjs');
 const members=Array.from({length:19},(_,i)=>'<a class="btn btn-sw-link user" href="users/'+(i+1)+'"><span class="points">8</span><span class="info"><b class="name">Equipo '+i+'</b></span></a>').join('');
 const cards=Array.from({length:11},(_,i)=>'<a class="lineup-player" data-id_manager="1" data-id_gameweek="30" data-id_player="'+(i+1)+'"><span class="name">Jugador '+i+'</span><img class="team-logo" src="/teams/5.png"><span class="points">'+(i===0?'8':'-')+'</span></a>');
 const lines=[cards.slice(0,3),cards.slice(3,7),cards.slice(7,10),cards.slice(10)].map(c=>'<div class="line">'+c.join('')+'</div>').join('');
 const page='<a class="active" href="/action/change?id_community=649733">Liga</a><button class="active" data-tab="gameweek"></button><a class="selected" data-partial href="/standings?gw=30">J17</a>'+members+'<div class="team-lineup"><div class="lineup-starting">'+lines+'</div></div>';
 async function capture(status,score='8',official=8){
   const sample=page.replace('/teams/5.png"><span class="points">8','/teams/5.png"><span class="points">'+score)
      .replace('href="users/1"><span class="points">8','href="users/1"><span class="points">'+official);
   const {window}=new JSDOM(sample,{url:'https://mister.mundodeportivo.com/standings',runScripts:'outside-only'});
   try{
     window.document.addEventListener('click',e=>e.preventDefault());
     Object.defineProperty(window.HTMLElement.prototype,'offsetWidth',{get(){return 12}});
     const fixture={home:'celta-vigo',away:'atletico-madrid',status};
     const reader=await window.eval(source(17,'2026/27',false,status?[fixture]:undefined));
     return await reader.run(0,1,false);
   }finally{window.close()}
 }
 assert.equal((await capture()).failure,'stats_missing');
 assert.equal((await capture('finished')).failure,'stats_missing');
 const result=await capture('live');
 assert.equal(result.managers[0].points,8);
 assert.equal(result.managers[0].lineup[0].deferredStats,true);
 assert.equal(result.managers[0].lineup[0].displayedPoints,8);
 assert.equal((await capture('cooling')).managers[0].lineup[0].deferredStats,true);
 assert.equal((await capture('finished','',0)).failure,'score');
 assert.equal((await capture(undefined,'',0)).failure,'score');
 for (const score of ['', 'En juego', '8']) {
   const pending=(await capture('live',score,0)).managers[0].lineup[0];
   assert.equal(pending.status,'pending');assert.equal(pending.didPlay,null);
   assert.equal(pending.displayedPoints,0);
 }
 const mismatch=(await capture('live','8',4)).managers[0];
 assert.equal(mismatch.lineup[0].displayedPoints,8);
 assert.ok(mismatch.warnings.some(s=>s.includes('tabla de Mister')));
});
