'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {zones,pitchField,validField,lineOf}=require('../director/regular-positions.mjs');
const {confirmedFields,pendingFields}=require('../director/regular-fields.mjs');
const {hierarchy,seasonData}=require('../director/regular-xi.mjs');
const {deployment}=require('../scripts/director-last-package.cjs');
const shape='4-2-3-1';
const ids=['t-courtois','m-cucurella','d-huijsen','i-konate','f-valverde','a-tchouameni',
  'e-camavinga','y-diomande','j-bellingham','a-guler','k-mbappe'];
const coords=[[50,87],[11,66],[32,70],[68,70],[89,66],[32,48],[68,48],[11,27],[50,34],[89,27],[50,18]];
const points=ids.map((id,i)=>[id,...coords[i]]).reverse();
const team='real-madrid',other='getafe';
const roster=ids.map((id,i)=>({id,position:lineOf(zones(shape)[i]),club_id:team,display_name:id,mister_id:String(i+1)}));
test('Los ejes de la camiseta prevalecen sobre el orden del acta, con cambios de sistema y sin nombres fijos',()=>{
 assert.deepEqual(pitchField(points),{shape,ids});
 assert.equal(pitchField(points.slice(1)),undefined);
 assert.equal(pitchField(points.map(([id,x,y])=>[id,x,50])),undefined);
 assert.equal(validField({shape,ids:[ids[1],ids[0],...ids.slice(2)]},roster),false);
 assert.equal(validField({shape,ids:[ids[0],ids[10],...ids.slice(2,10),ids[1]]},roster),false);
 assert.equal(validField({shape,ids},roster,new Set(ids.slice(1))),false);
 for(const rename of [id=>id,id=>'test-'+id]){
   const people=roster.map(p=>({...p,id:rename(p.id)})).reverse();
   const games=Array.from({length:9},(_,i)=>{
     const rows=new Map(people.map((p,j)=>[p.id,{s:true,minutes:90,slot:j+1,shape,role:p.position,zone:zones(shape)[10-j]}]));
     return {rows,day:i+1,at:Date.UTC(2026,9,i+1),shape,coach:'t',field:true};
   });
   const first=games[0];first.shape='4-3-3';
   first.rows.get(rename('y-diomande')).zone='ED';
   first.rows.get(rename('a-guler')).zone='EI';
   const r=hierarchy(team,games,people);
   assert.deepEqual(r.xi,ids.map(rename));assert.equal(r.players[rename('m-cucurella')].role,'Lateral izquierdo');
   assert.equal(r.players[rename('d-huijsen')].role,'Central izquierdo');
   assert.equal(r.players[rename('e-camavinga')].role,'Pivote derecho');
   assert.equal(r.players[rename('y-diomande')].role,'Extremo izquierdo');
   assert.equal(r.players[rename('y-diomande')].otherRoles['Extremo derecho'],1);
   assert.equal(r.players[rename('j-bellingham')].role,'Mediapunta');
 }
});
test('Distingue los carrileros de los centrales y los extremos de los interiores',()=>{
 const field=cs=>pitchField(cs.map(([x,y],i)=>['a'+i,x,y]).reverse());
 const three=field([[50,87],[23,69],[50,72],[76,69],[11,55],[32,48],[68,48],[89,55],[27,29],[73,29],[50,18]]);
 assert.equal(three.shape,'3-4-2-1');assert.equal(three.ids[4],'a4');assert.equal(three.ids[7],'a7');
 const four=field([...coords.slice(0,5),[26,42],[50,56],[74,42],[11,27],[50,18],[89,27]]);
 assert.equal(four.shape,'4-3-3');assert.equal(four.ids[8],'a8');assert.equal(four.ids[6],'a6');
});
test('Solo se archiva el campo del partido terminado, con el mismo once, la jornada y los clubes exactos',()=>{
 const at=Date.parse('2026-12-20T20:00:00Z'),now=at+10800000;
 const fixture={matchday:17,home:team,away:other,season:'2026-27',kickoff_at:new Date(at).toISOString()};
 const input={season:fixture.season,official:[{...fixture,ids,status:'evaluated',team}]};
 const {official}=pendingFields(input,now)[0];
 const html='<header class="encabezado-partido"><strong>LaLiga 2026/27</strong> Jornada 17 20 de diciembre del 2026 a las 21:00h '+
   '<a href="https://www.futbolfantasy.com/laliga/equipos/real-madrid"></a><a href="https://www.futbolfantasy.com/laliga/equipos/getafe"></a>'+
   '<script>var parte = 4;</script></header><section><header>Alineaciones confirmadas</header><div class="local campo-wrapper definitive confirmed">'+
   points.map(([id,x,y])=>'<div class="camiseta-wrapper" data-onceFF="titular" data-onceFF-x="'+x+'%" data-onceFF-y="'+y+'%"><a class="camiseta" href="https://www.futbolfantasy.com/jugadores/'+id+'/laliga-26-27"></a></div>').join('')+'</div></section>';
 const parse=h=>confirmedFields(h,fixture,{players:roster},official,{});
 const record=parse(html);
 assert.deepEqual(record.sides[team].field,{shape,ids});
 for(const [from,to]of [['Jornada 17','Jornada 16'],['21:00h','22:00h'],['parte = 4','parte = 1'],['/equipos/getafe','/equipos/osasuna'],
   ['titular','suplente'],['Alineaciones confirmadas','Previsión'],['k-mbappe','desconocido'],['data-onceFF-x','data-test']]){
   assert.equal(parse(html.replace(from,to)),undefined);
 }
 assert.equal(pendingFields({...input,archive:[record]},now).length,0);
 assert.equal(pendingFields(input,at).length,0);
 const catalog={clubs:Array.from({length:20},(_,i)=>({id:i?'test-'+i:team})),players:roster};
 const partial={day:17,at,home:team,away:other,sides:Object.fromEntries([team,other].map(t=>[t,{players:{},stats:[null,null,null,null],tactics:{shape}}]))};
 for(const [a,b] of [[record,partial],[partial,record]]){
   const d=seasonData({...input,cards:{},archive:[a]},catalog,[b],now);
   const g=d.teams.get(team).games.at(-1);
   assert.equal(g.rows.get('y-diomande').zone,'EI');assert.equal(g.rows.get('m-cucurella').slot,2);
   assert.ok(d.reports[0].sides[team].tactics);assert.ok(d.reports[0].sides[team].field);
 }
 const files=deployment('regular-xi').map(x=>x.name);
 for(const expected of ['confirmed/profiles.json','director/regular-positions.mjs','director/regular-fields.mjs'])assert.ok(files.includes(expected));
});
