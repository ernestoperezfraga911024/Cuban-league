'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {breakdown}=require('../director/insights.mjs');

const player={base:3.68,average:4,scores:[4],history:[{base:4,day:1}],byRole:true,
  scenarios:{start:.61,sub:.12,unused:.27},rival:'Málaga <img src=x>',
  parts:[{key:'startRole',weight:61,value:3.8},{key:'reserveRole',weight:39,value:0}]};
const profile={role:'CT',n:15,minutes:1250,cleanN:14,cleanAvg:4.07,five:1/3,pointsN:15,
  before:2.32,delta:1.36,contextDelta:.87,actionDelta:.49,signal:{label:'despejes efectivos',mean:5.33}};
const display=actionProfile=>JSDOM.fragment(breakdown({...player,actionProfile}));

test('el perfil muestra el ajuste ponderado, el rol y muestras distintas sin duplicar el ajuste',()=>{
  const html=display(profile);
  const detail=html.querySelector('.dd-performance');
  assert.match(detail.textContent,/Central · 15 titularidades/);
  assert.match(detail.textContent,/5,33 despejes efectivos/);
  assert.match(detail.textContent,/4,07 pts de media en 14 partidos/);
  assert.match(detail.textContent,/33\s% de sus 15/);
  assert.match(detail.textContent,/De 2,32 a 3,68 pts ante Málaga/);
  assert.match(detail.textContent,/\+0,87.*\+0,49/);
  assert.equal(html.querySelector('img'),null);
  assert.equal(html.querySelector('.dd-sum>div:nth-last-child(2) b').textContent,'+1,36');
  assert.equal(html.querySelector('.dd-sum>div:last-child b:last-child').textContent,'3,68');
});

test('una muestra reducida no se presenta como un cero y no afecta a fichas sin perfil',()=>{
  const html=display({...profile,n:4,minutes:217,pointsN:4,cleanN:2,cleanAvg:null,five:null,
    before:3.92,delta:-.24,actionDelta:-.24,contextDelta:-.0002,signal:null});
  const detail=html.querySelector('.dd-performance');
  assert.match(detail.textContent,/−0,24|-0,24/);
  assert.match(detail.textContent,/Muestra reducida/);
  assert.doesNotMatch(detail.textContent,/Al menos 5|pts de media|undefined|null|NaN|-0,00/);
  assert.equal(display(null).querySelector('.dd-performance'),null);
  assert.doesNotMatch(display().textContent,/Perfil de juego|Muestra reducida/);
});
