'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {bestXI}=require('../director/core.mjs');
const {decisionBasis,dailyReview,signature,decision}=require('../director/daily.mjs');
const {changesFor}=require('../director/review-status.mjs');
const now=Date.parse('2026-12-16T17:00Z');
const iso=t=>new Date(t).toISOString();
const start=now+48*3600000;
function player(id,position,base,extra=1){
  return {id,name:'Jugador '+id,team:'club',position,base,extra,price:100,value:100,mult:3,
    eligible:true,supported:true,chance:.85,probability:85,fixture:{opponent:'other',home:true}};
}
function squad(){
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'].map((role,i)=>
    player(String(i+1),role,5+i/10,i===0?10:i===5?9:1));
  own.push({...player('12','DF',3.5),status:'doubt',eligible:false,probability:35,chance:.35},
    {...player('13','DF',1),probability:35,chance:.35,eligible:false},player('14','PT',3,4),player('15','MC',4));
  return own;
}
const sport={id:1,exclude:['2'],include:['12'],captain:'6',sources:['https://example.org/'],reason:'Relevo con evidencia',risk:'Minutos inciertos'};
function live(own,id=1){
  const shapes=new Map([['4-4-2',[1,4,4,2]]]);
  return {own,shapes,participantId:id,round:{day:17,start},scoredAt:now,capturedAt:now,xi:bestXI(own,shapes)};
}
function setup(edit={},mutate=()=>{}){
  const own=squad();mutate(own);
  const original=live(own),entry={...sport,...edit,signature:signature(original)};
  const batch={market_at:iso(now),created_at:iso(now),day:17,kickoff:iso(start),reports:[],decision_basis:{}};
  for(let i=1;i<=19;i++){
    batch.reports.push({...entry,id:i});
    batch.decision_basis[i]={...decisionBasis(live(own,i),entry),signature:entry.signature};
  }
  return {batch,own,original,entry,review:(id=1)=>dailyReview(live(own,id),batch,now)};
}
const inXI=(r,id)=>r.applied?.xi.lineup.some(p=>p.id===id);
test('Maffeo sube un punto, llega un suplente o se vende sin alterar la decisión de los 19',()=>{
  const {batch,own,review}=setup(),frozen=JSON.stringify(batch);
  own[12].probability=36;own[12].chance=.36;
  for(let id=1;id<=19;id++){
    const r=review(id);
    assert.equal(r.label,'IA mantenida');assert.ok(inXI(r,'12'));assert.equal(r.applied.xi.captain.id,'6');
    assert.equal(changesFor(live(own,id),r,{changes:{[id]:[0,false]}}),'IA mantenida');
  }
  own.push(player('16','MC',2));assert.ok(inXI(review(),'12'));
  own.splice(12,1);assert.ok(inXI(review(),'12'));
  own[9].probability=87;assert.ok(inXI(review(),'12'));
  assert.equal(JSON.stringify(batch),frozen);
});
test('una baja del relevo conserva el capitán elegido y se recupera al volver a estar disponible',()=>{
  for(const status of ['injured','suspended']){
    const {own,review}=setup();
    const before=own[11];
    own[11]={...before,status,supported:false,chance:0};
    const r=review();assert.equal(r.label,'Aplicado en parte');
    assert.equal(r.applied.xi.captain.id,'6');assert.ok(inXI(r,'2'));assert.ok(!inXI(r,'12'));
    own[11]=before;assert.ok(inXI(review(),'12'));
  }
});
test('al sancionar o vender al capitán de la IA se mantiene el relevo, con un solo bono',()=>{
  for(const remove of [true,false]){
    const {own,review}=setup();
    if(remove)own.splice(5,1);
    else Object.assign(own[5],{supported:false,chance:0,status:'suspended',eligible:false});
    const r=review();assert.ok(inXI(r,'12'));assert.equal(r.applied.xi.captain.id,'1');
    assert.equal(r.label,'Aplicado en parte');
    assert.equal(r.applied.xi.total,r.applied.xi.lineup.reduce((s,p)=>s+p.base,0)+10);
    assert.equal(new Set(r.applied.xi.lineup).size,11);
  }
});
test('un fichaje titular se integra, un mejor bono o una banda distinta cambia solo el brazalete',()=>{
  const {own,review}=setup();
  own.push(player('16','MC',8,1));assert.ok(inXI(review(),'16'));assert.ok(inXI(review(),'12'));
  own[15].extra=12;assert.equal(review().applied.xi.captain.id,'16');assert.ok(inXI(review(),'12'));
  own.pop();own[5].mult=2;assert.equal(review().applied.xi.captain.id,'1');
});
test('el capitán que solo ratificaba la fórmula no queda fijado aunque siga siendo elegible',()=>{
  const {own,review}=setup({captain:'1'});
  own[5].extra=10.2;own[5].base+=.1;
  const r=review();assert.ok(inXI(r,'12'));assert.equal(r.applied.xi.captain.id,'6');
});
test('una caída superior a diez puntos o un deterioro adicional superior a un punto retira solo el cambio afectado',()=>{
  const {own,review}=setup();
  own[11].probability=25;assert.ok(inXI(review(),'12'));
  own[11].probability=24;assert.ok(inXI(review(),'2'));
  own[11].probability=35;own[11].base-=1;assert.ok(inXI(review(),'12'));
  own[11].base-=.02;assert.ok(inXI(review(),'2'));
  own[11].base+=1.02;own[11].team='different';assert.ok(inXI(review(),'2'));
});
test('dos cambios independientes, uno pierde al suplente y el otro sigue vigente',()=>{
  const {own,review}=setup({exclude:['2','7'],include:['12','15']});
  own.splice(11,1);const r=review();
  assert.equal(r.label,'Aplicado en parte');assert.ok(inXI(r,'2'));assert.ok(inXI(r,'15'));
  assert.equal(r.applied.xi.captain.id,'6');
});
test('una exclusión sin relevo fijo elige al mejor disponible y conserva el once legal',()=>{
  const {own,review}=setup({include:undefined,captain:null});
  own.push(player('16','DF',4.95));
  assert.ok(inXI(review(),'16'));assert.ok(!inXI(review(),'2'));
});
test('si el once ya coincide con el cambio, no desplaza a otro jugador ni fuerza un relevo nuevo',()=>{
  const {own,review}=setup();
  own[11].base=9;const r=review();
  assert.ok(inXI(r,'12'));assert.equal(r.applied.xi.captain.id,'6');assert.equal(r.applied.xi.lineup.length,11);
});
test('un informe sin intervención se mantiene si sigue coincidiendo, sin congelar la fórmula',()=>{
  const {own,review}=setup({include:undefined,exclude:[],captain:null,sources:[]});
  own.push(player('16','MC',1));assert.equal(review().label,'Sin cambios');
  own[15].base=8;assert.equal(review().applied,null);
});
test('rechaza simulación, referencia incompatible, fecha anterior, mercado caducado, vacante y cierre',()=>{
  const {own,batch,review,original,entry}=setup();
  assert.deepEqual(review().applied.xi,decision(original,entry).xi);
  own[12].base+=.1;const r=live(own);
  for(const change of [{capturedAt:now-1},{capturedAt:now-86400001},{xi:null},{scoredAt:null}])
    assert.equal(dailyReview({...r,...change},batch,now).applied,null);
  assert.equal(dailyReview(r,{...batch,decision_basis:null},now).applied,null);
  assert.equal(dailyReview(r,batch,start),null);assert.equal(dailyReview(r,{...batch,day:18},now),null);
  own[12].price++;assert.equal(review().applied,null);own[12].price--;
  batch.decision_basis[1].signature='invalid';assert.equal(review().applied,null);
});
