'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fit}=require('../director/market-fit.mjs');
const {roles}=require('../director/continuity.mjs');

const player=(name,team=name,position='DL')=>({id:name,name,team,club:team,position});
const a=player('Ana'),b=player('Beto'),c=player('Carlos');
const reserves=['PT','DF','DF','DF','DF','MC','MC','MC','MC','MC'].map((pos,i)=>
  player('p'+i,'club'+i,pos));
const xi=(...forwards)=>({lineup:[...reserves.slice(0,11-forwards.length),...forwards],
  formation:forwards.length===1?'4-5-1':'4-4-2'});
function sample(adds,...frames){
  const team=[...new Map([...frames.flatMap(x=>x.lineup),...adds].map(p=>[p.id,p])).values()];
  return {plan:{adds,xi:frames[0],weeks:frames.slice(1)},team,day:17};
}

test('el encaje usa los onces recalculados y distingue alternancia, solapamiento y banquillo',()=>{
  const input=sample([a,b],xi(a),xi(b),xi(a));
  const snapshot=structuredClone(input);
  assert.match(fit(input)[0],/se alternan/);
  assert.deepEqual(input,snapshot);
  assert.match(fit(sample([a,b],xi(a,b),xi(b),xi(a)))[0],/1 de 3 jornadas/);
  assert.match(fit(sample([a,b],xi(a),xi(a)))[0],/Solo Ana entra/);
  assert.deepEqual(fit(sample([a,b],xi(a,b))),[]);
  assert.deepEqual(fit(sample([],xi(a),xi(b))),[]);
  input.plan.weeks[0]=null;
  assert.deepEqual(fit(input),[]);
});

test('el calendario complementario requiere rivales contrastados en ambas direcciones',()=>{
  const input=sample([a],xi(a),xi(b),xi(a));
  const f=rival=>({n:10,rival});
  const e=sign=>({currentFactor:f(.4*sign),games:[{factor:f(-.4*sign),normal:{}}]});
  input.estimates=new Map([[a.id,e(1)],[b.id,e(-1)]]);
  assert.match(fit(input)[0],/Ana entra en J17 y Beto en J18/);
  input.estimates.get(a.id).games[0].normal=null;
  assert.match(fit(input)[0],/se alternan/);
  input.estimates.get(a.id).games[0].normal={};
  input.estimates.get(b.id).currentFactor.n=0;
  assert.match(fit(input)[0],/se alternan/);
});

test('compara el esquema con la misma venta y evita completar referencias inexistentes',()=>{
  const input=sample([a],xi(c),xi(a,c));
  input.baseline={xi:xi(c),weeks:[xi(c)]};
  assert.deepEqual(fit(input),['En J18 el once pasa de 4-5-1 a 4-4-2 con Ana.']);
  input.baseline.weeks=[null];
  assert.deepEqual(fit(input),[]);
});

test('usa coincidencias históricas del mismo club y cuenta solo sus titulares',()=>{
  const history=s=>[...s].map((role,i)=>({day:i+1,at:i+1,role}));
  const x={...player('X','Sur'),history:history('bbbbbbss')};
  const y={...player('Y','Sur'),history:history('bbbbbbss')};
  const z={...player('Z','Sur'),history:history('ssssssxx'),status:'injured'};
  const input=sample([x,y],xi(x,y),xi(x));
  input.byId=roles([x,y,z]);
  input.baseline={xi:xi(c)};
  input.team.push(z);
  assert.match(fit(input)[0],/X y Y.*cuando Z/);
  assert.ok(!fit(input).some(s=>s.includes('mismo club')));
  input.plan.xi.lineup[1]=player('DF','Sur','DF');
  const notes=fit(input);
  assert.equal(notes.length,3);
  assert.ok(notes.some(s=>s.includes('3 titulares del mismo club (Sur)')));
  y.team='Norte';
  assert.ok(!fit(input).some(s=>s.includes('cuando Z')));
});
