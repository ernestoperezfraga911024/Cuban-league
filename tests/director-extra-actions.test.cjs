'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {scorecard,extraActions}=require('../scripts/mister-market/scorecard.cjs');

const detailed='data-marca_stats_rating_detailed_filtered';
const context={id:'42',league:'649733'};
function read(cards,summary={},args=context){
 const {window:w}=new JSDOM(`<a class="active" href="/action/change?id_community=649733"></a>
  <main class="sw-profile"><div class="section-title">Puntos</div>
  <section class="player-points"></section><div class="section-title">Historial de puntos</div>
  <span data-stats='{"saves":44}'></span></main>`,{url:'https://example.org/players/42/prueba'});
 const doc=w.document;
 w.Element.prototype.getClientRects=function(){return this.closest('[hidden]')?[]:[{}];};
 function attrs(el,attributes){
  for(const [k,v] of Object.entries(attributes||{}))el.setAttribute(k,typeof v==='string'?v:JSON.stringify(v));
 }
 for(const {d=17,played=true,points=0,attr,children=[]} of cards){
  const gw=doc.createElement('div');
  gw.className='gw '+(played?'gw-played':'gw-pending');
  gw.innerHTML=`<div class="title">J${d}</div><div class="bar"><span>${points}</span></div>
    <div class="rival"><img class="team-logo" src="/teams/4.png"></div>`;
  attrs(gw,attr);
  for(const a of children){
   const el=doc.createElement('button');
   attrs(el,a);
   gw.append(el);
  }
  doc.querySelector('.player-points').append(gw);
 }
 for(const [k,v] of Object.entries(summary)){
  doc.querySelector('main').insertAdjacentHTML('beforeend',`<div><span class="label">${k}</span><span>${v}</span></div>`);
 }
 Object.assign(globalThis,{document:doc,location:w.location,getComputedStyle:w.getComputedStyle.bind(w)});
 try{return scorecard(args);}
 finally{delete globalThis.document;delete globalThis.location;delete globalThis.getComputedStyle;w.close();}
}

test('el lector compartido del detalle usa las mismas unidades sin arrastrar otros campos de la ficha',()=>{
 assert.deepEqual(extraActions(null,null),{});
 assert.deepEqual(extraActions({minutesPlayed:{value:90},clearances:{value:2,rating:3},saves:{rating:1},
  tackles:{value:3},sofascoreRating:{value:'7.3',rating:4},redCard:{value:0}},
  {tackles:4,accurateCrosses:3,shotsOffTarget:1,foulsCommitted:3,foulsDrawn:2,ballRecoveries:7,
   possessionLost:11,bigChancesCreated:2,bigChancesMissed:0,team:{saves:2},name:'privado'}),
 {minutes:90,clr:2,sofa:7.3,accurate:3,offtarget:1,fouls:3,suffered:2,rec:7,lost:11,bc:2,miss:0});
});

test('retiene las filas y las etiquetas, solo toma valores de acciones y una nota Sofa identificada',()=>{
 const chart=read([{attr:{[detailed]:{keyPasses:{value:0,rating:6},saves:{value:3,points:5},
  minutesPlayed:{value:'90'},goalsAgainst:{rating:4},tackles:{rating:2},clearances:6}},
  children:[{'data-stats':{rating:7.9,sofascoreRating:'7,4',shotsOnTarget:1,successfulDribbles:{value:2},
   expectedGoals:0.28,accurateLongBalls:7,manager:{name:'privado'}}}]}],{puntos:'39'});
 assert.deepEqual(chart,{id:'42',rows:[[17,0,'4','played','',[]]],summary:{puntos:'39',
  extra:{d:17,minutes:90,keypasses:0,saves:3,sofa:7.4,target:1,dribbles:2,xg:0.28,longballs:7}}});
});

test('sin datos fiables no añade campos ni transforma errores y ausencias en cero',()=>{
 const invalid={points:9,rating:6.8,sofascoreRating:8,minutesPlayed:0,shotsOnTarget:-1,
  keyPasses:null,tackles:true,saves:51,clearances:'',successfulDribbles:[1],fouls:1.3,
  expectedGoals:10.1,possessionLost:91,ballRecoveries:{rating:2},nested:{saves:2}};
 const base=read([{}]);
 assert.deepEqual(base.summary,{});
 assert.deepEqual(read([{attr:{'data-stats':invalid,[detailed]:'{broken'},children:[
  {'data-stats':'['},{'data-stats':[{saves:3}]},{'data-stats':{saves:1,name:'x'.repeat(16384)}},
  {'data-stats':{minutesPlayed:131,sofascoreRating:'10.1',expectedGoals:'0.123'}}
 ]}]),base);
});

test('evita conflictos de valores, liga, ficha, jornada y contenido oculto',()=>{
 const card={attr:{'data-id_gameweek':'100','data-stats':{tackles:2,interceptions:0}},children:[
  {[detailed]:{tackles:{value:3}}},{'data-stats':{saves:4},'data-id_player':'43'},
  {'data-stats':{fouls:6},'data-id_gameweek':'101'},{'data-stats':{keyPasses:2},hidden:''},
  {'data-stats':{id_player:43},[detailed]:{clearances:{value:3}}},
  {'data-stats':{id_player:42,id_gameweek:101,ballRecoveries:3}}
 ]};
 assert.deepEqual(read([card]).summary.extra,{d:17,intercepted:0});
 assert.equal(read([card],{},{...context,id:'43'}),null);
 assert.equal(read([card],{},{...context,league:'123'}),null);
 assert.equal(read([card,card]),null);
});

test('solo recoge la última jornada con puntuación desde J17 y protege el adelanto de J23',()=>{
 const gw=d=>({d,attr:{'data-stats':{saves:d}}});
 const extra=(...cards)=>read(cards).summary.extra;
 assert.equal(extra(gw(16),gw(23)),undefined);
 assert.deepEqual(extra(gw(23),gw(17),{...gw(18),points:''},{...gw(19),played:false}),{d:17,saves:17});
 assert.equal(extra(gw(17),{d:18}),undefined);
 assert.deepEqual(extra(gw(23),gw(22)),{d:23,saves:23});
 assert.deepEqual(extra(gw(38),gw(23)),{d:38,saves:38});
});

test('los datos opcionales respetan los 240 bytes de summary y conservan las claves originales',()=>{
 const summary={media:'10,22',puntos:'222',partidos:'19',promedio:'10,22',pts:'222',pj:'19',minutos:'1700'};
 const {summary:result}=read([{attr:{'data-stats':{sofaScoreRating:7.2,minutesPlayed:90,keyPasses:4,
  tackles:2,clearances:3,saves:5,successfulDribbles:2,shotsOnTarget:1,expectedGoals:0.8,
  interceptions:3,accurateCrosses:2,foulsCommitted:4,foulsDrawn:1,accurateLongBalls:9,
  ballRecoveries:4,possessionLost:3,shotsOffTarget:2,bigChancesCreated:2,bigChancesMissed:1}}}],summary);
 const {extra,...labels}=result;
 assert.deepEqual(labels,summary);
 assert.equal(extra.sofa,7.2);
 assert.equal(extra.minutes,90);
 assert.ok(Buffer.byteLength(JSON.stringify(result,null,1))<=240);
});
