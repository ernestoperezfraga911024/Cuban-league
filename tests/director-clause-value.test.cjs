'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {compareClauses}=require('../director/clause-value.mjs');
const {mountClauses,clauseFilters}=require('../director/clause-section.mjs');

const now=Date.parse('2026-12-20T17:00Z'),hour=3600000;
const managers=Array.from({length:20},(_,i)=>({participantId:i+1,id:'m'+(i+1),name:'Equipo '+(i+1)}));
const market={managers:[...managers,{id:'out',participantId:5,active:false}]};
function player(id,clause,changes={}){
  return {id:String(id),name:'Jugador '+id,ownerId:'m2',own:false,owner:'Equipo 2',position:'DF',club:'Cádiz',clause,
    history:Array.from({length:10},(_,i)=>({role:'s',day:i+1,base:5})),probability:null,...changes};
}
function fixture(){
  const players=[player(1,5e6,{own:true,ownerId:'m1',owner:'Equipo 1'}),player(2,8e6),player(3,10e6),player(4,99e6)];
  return {players,round:{day:18,start:now+48*hour,cutoff:now+24*hour},participantId:1,capturedAt:now,scoredAt:now};
}
const offer=(r,id='1')=>compareClauses(r,market).items.find(x=>x.p.id===id);

test('compara jugadores de campo por nivel y rol sin depender del precio simulado, bono, presupuesto ni dueño',()=>{
  const r=fixture();
  r.players.push(player(5,50000,{ownerId:null}),player(6,0),player(7,1e7,{ownerId:'m20'}),player(8,1e8,{ownerId:'out'}),
    player(9,1e8,{position:'PT'}),player(10,1e8,{history:player(0).history.slice(0,4)}),
    player(11,1e8,{history:player(0).history.map(x=>({...x,base:9}))}),
    player(12,1e8,{history:player(0).history.map(x=>({...x,role:'b'}))}));
  r.players[1].position='DL';
  r.players[2].position='MC';
  const copy=structuredClone(r);
  const item=offer(r);
  assert.equal(item.reference,10e6);
  assert.equal(item.discount,.5);assert.equal(item.saving,5e6);
  assert.deepEqual(item.peers.map(x=>x.p.id),['2','3','4']);
  assert.deepEqual(item.peers.map(x=>x.p.position),['DL','MC','DF']);
  assert.deepEqual(r,copy);
  for(let id=1;id<=19;id++){
    const players=r.players.map(p=>({...p,own:p.ownerId==='m'+id,value:id*1e6,price:1,mult:3,extra:999}));
    assert.equal(offer({...r,participantId:id,players}).reference,item.reference);
  }
  assert.equal(compareClauses({...r,participantId:20},market),null);
  assert.equal(compareClauses({...r,participantId:2},market),null);
});

test('un delantero puede tener solo defensas y medios de referencia, los porteros siempre van aparte',()=>{
  const r=fixture();
  r.players[0].position='DL';
  r.players[2].position='MC';
  r.players.push(...[1,2,3,4].map(i=>player('g'+i,i*1e6,{position:'PT'})));
  assert.equal(offer(r).reference,10e6);
  assert.deepEqual(offer(r,'g1').peers.map(q=>q.p.id),['g2','g3','g4']);
});

test('exige tres referencias, nunca se incluye a sí mismo, limita a siete y no premia empates',()=>{
  const r=fixture();
  r.players.pop();
  assert.equal(compareClauses(r,market).comparable,0);
  r.players.push(player(4,10e6),player(5,40e6));
  assert.equal(offer(r).reference,10e6);
  assert.equal(offer(r,'3'),undefined);
  r.players.push(...Array.from({length:9},(_,i)=>player(100+i,10e6)));
  const first=offer(r);
  assert.equal(first.peers.length,7);
  r.players.reverse();
  assert.deepEqual(offer(r),first);
  assert.ok(!first.peers.some(q=>q.p.id==='1'));
});

test('conserva negativos y ceros, modera un partido extraordinario y distingue bajas de suplencias',()=>{
  const r=fixture();
  for(const p of r.players){
    p.history=[{role:'s',base:-2},{role:'s',base:0},{role:'s',base:4},{role:'s',base:4},
      {role:'b',base:29},{role:'x',base:null},{role:'u',base:null},{role:'x',forced:true,day:17}];
  }
  const a=offer(r);
  assert.equal(a.played,5);assert.equal(a.n,6);assert.equal(a.starts,4);
  assert.equal(a.average,14/6);assert.equal(a.recent,16/5);assert.equal(a.middle,2);
  assert.match(a.warning,/Baja en J17/);
  r.players[0].history[4].base=70;
  assert.equal(offer(r).level,a.level);
  r.players[0].status='available';
  assert.equal(offer(r).warning,'');
  for(const [update,expected] of [[{status:'injured'},/Lesionado/],[{status:'doubt'},/duda/],
    [{status:'suspended'},/Sancionado/],[{status:'available',probability:0},/0 %/],[{unlistedBy:3},/Fuera/]]){
    Object.assign(r.players[0],update);
    assert.match(offer(r).warning,expected);
  }
});

test('las oportunidades filtran sin alterar los comparables y mantienen el detalle al cierre',t=>{
  const dom=new JSDOM('<section></section>'),w=dom.window,host=w.document.querySelector('section');
  const controller=new w.AbortController();
  t.after(()=>{controller.abort();w.close();});
  t.mock.method(Date,'now',()=>now);
  const r=fixture(),state=clauseFilters();
  state.view='offers';
  r.players[2].position='DL';
  r.players[3].position='MC';
  r.players[0].name='<img src=x> Pérez';
  r.players[1].owner='<script>';r.players[1].status='doubt';
  const ui={market,signal:controller.signal,portrait:()=>'',time:()=>'',escape:s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;')};
  const refresh=mountClauses(host,r,ui,state);
  refresh(now);
  const find=s=>host.querySelector(s);
  const set=(s,value,event='change')=>{
    const el=find(s);el.value=value;el.dispatchEvent(new w.Event(event,{bubbles:true}));
  };
  assert.equal(find('.co-count').textContent,'1 oportunidad');
  assert.equal(find('script,img'),null);
  assert.match(find('.co-list').textContent,/Tu plantilla/);
  set('[data-co=group]','all');
  assert.equal(find('.co-count').textContent,'2 oportunidades');
  set('[data-co=scope]','rivals');
  assert.match(find('.co-warning').textContent,/duda/);
  set('[data-co=position]','PT');
  assert.equal(find('.co-card'),null);
  set('[data-co=position]','DF');
  set('[data-co=scope]','all');
  set('input[type=text]','4,9','input');
  assert.equal(find('.co-card'),null);
  set('input[type=text]','5','input');
  set('input[type=search]','perez','input');
  assert.equal(find('.co-count').textContent,'1 oportunidad');
  assert.match(find('.co-comparison').textContent,/10\.000\.000/);
  assert.match(find('.co-comparison').textContent,/DL · Equipo 2/);
  assert.match(find('.co-comparison').textContent,/MC · Equipo 2/);
  const detail=find('.co-card');
  detail.open=true;
  refresh(r.round.cutoff-1000);
  assert.equal(find('.co-card'),detail);
  r.capturedAt+=hour;
  refresh(r.round.cutoff);
  assert.match(find('.co-window').textContent,/cerradas/);
  assert.equal(find('.co-card').open,true);
  refresh(r.capturedAt+24*hour);
  assert.equal(find('.co-card'),null);
  assert.match(host.textContent,/Actualizar/);
});
