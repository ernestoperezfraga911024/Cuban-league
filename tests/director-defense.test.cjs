'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {defenseContext}=require('../director/defense-context.mjs');
const {decisionContent}=require('../director/decision-view.mjs');
function fixture(){
  const team='fc-barcelona',home=false,opponent=team;
  const game=(day,base,role='s',extra={})=>({day,at:day*1000,home,opponent,base,role,...extra});
  const player={name:'Jon',id:'10',team:'real-sociedad',club:'Real',position:'DF',fixture:{home,opponent},
    probability:87,rival:'Barça',history:[game(1,4,'s',{opponent:'otro'}),game(2,-10,'b',{opponent:'otro'}),game(4,9,'s',{home:true,opponent:'otro'})]};
  const other={...player,id:'9',team:'club',name:'A',club:'Club',history:[game(1,-2),game(2,0),game(3,6),game(4,8,'s',{home:true}),game(5,7,'b'),game(6,null,'x')]};
  const leaders=['48657','52375','22547','7'].map((id,i)=>({id,name:'Figura '+i,position:i<2?'DL':'MC',team,
    probability:i===1?null:91,status:i===1?'injured':'available',
    history:[game(1,1,'s',{home:true,opponent:'club'}),game(2,5,i===1?'b':'s',{home:true,opponent:'club'}),
      game(3,1,'s',{home:true,opponent:'rival-equivocado'})]}));
  return {round:{day:17},scoredAt:10,own:[player],players:[player,other,...leaders]};
}
test('El cruce compara DF titulares en la misma sede, conserva ceros y no confunde rotación con ausencia de datos',()=>{
  const r=fixture(),copy=structuredClone(r);
  const [row]=defenseContext(r);
  assert.deepEqual(row.against,{mean:1.33,games:3,n:3,zeroOrLess:2,negative:1});
  assert.equal(row.personal.mean,4);assert.equal(row.rest.mean,4);assert.equal(row.team.n,1);
  assert.equal(row.full.mean,-2);assert.equal(row.rotation.mean,0);assert.equal(row.rotation.n,1);
  assert.equal(row.primary[1].status,'injured');assert.equal(row.support[0].name,'Figura 3');
  assert.deepEqual(r,copy);
  r.players[1].team=undefined;
  r.players.push({team:'club',club:'Club',position:'PT'});
  assert.equal(defenseContext(r)[0].full.n,1);
  r.players.push({team:'other',club:'Club',position:'PT'});
  assert.equal(defenseContext(r)[0].full,null);
  assert.equal(defenseContext(r)[0].against.n,3);
});
test('Sin rival o sin historial no se inventan medias ni bajas',()=>{
  const r=fixture();
  r.players.splice(1);
  assert.equal(defenseContext(r)[0].against,null);
  assert.deepEqual(defenseContext(r)[0].primary,[]);
  delete r.own[0].fixture;assert.deepEqual(defenseContext(r),[]);
  assert.deepEqual(defenseContext({}),[]);
});
test('Decisiones distingue la revisión y los datos actuales, escapa texto y solo enlaza fuentes HTTPS',()=>{
  const r=fixture(),escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const review={at:0,entry:{reason:'<img src=x>',risk:'Aclaración',sources:['javascript:alert(1)','https://example.org/test']},
    adjusted:true,label:'Recalculado',note:'Nuevo cálculo'};
  const doc=new JSDOM(decisionContent(r,review,{escape,time:()=>''})).window.document;
  assert.equal(doc.querySelectorAll('a').length,1);assert.equal(doc.querySelector('img'),null);
  const text=doc.body.textContent;
  assert.match(text,/Informe original/);assert.match(text,/Aclaración/);assert.match(text,/2 de 3/);
  assert.match(text,/muy pocos partidos/);assert.match(text,/Lesionado/);
  assert.doesNotMatch(text,/undefined|NaN|Nuevo capitán/);
  doc.defaultView.close();
});
