'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {pitch,capturePitch,animatePitch}=require('../director/pitch.mjs');

function board(t){
  const {window}=new JSDOM('<main></main>');
  t.after(()=>window.close());
  const output=window.document.querySelector('main'),animations=[];
  window.Element.prototype.animate=function(frames,options){
    const record={target:this,frames,options};
    animations.push(record);
    return record;
  };
  // JSDOM has no layout. Give each row equally spaced portrait centres.
  window.Element.prototype.getBoundingClientRect=function(){
    if(this.matches('.dd-pitch'))return {left:10,top:50,width:360,height:440};
    const row=this.closest('.dd-line');
    const i=[...row.children].indexOf(this.parentElement);
    return {left:10+(i+.5)*360/row.children.length-20,top:60,width:40,height:40};
  };
  const own='PT DF DF DF DF MC MC MC MC DL DL DL'.split(' ').map((position,i)=>({
    position,name:'Ficha '+i,id:String(i),base:4,extra:8,mult:3,probability:85
  }));
  const helpers={escape:String,state:()=>'',portrait:p=>'<span>'+p.position+'</span>'};
  function draw(attack,captain=0,from){
    const lineup=own.filter((_,i)=>i!==(attack?4:11));
    const xi={lineup,captain:own[captain],formation:attack?'3-4-3':'4-4-2',total:52};
    const result={own,xi,style:attack?'bold':'safe'};
    output.innerHTML=pitch(result,helpers);
    if(from)animatePitch(output,from,result);
    return result;
  }
  return {output,animations,window,draw};
}

test('Pizarra viva mueve a quienes siguen, separa la salida y limpia las marcas',t=>{
  const {output,animations,draw}=board(t);
  const from=capturePitch(output,draw(false,4));
  draw(true,11,from);
  assert.equal(output.querySelector('.dd-xi-head b').textContent,'4-4-2 → 3-4-3');
  assert.equal(output.querySelectorAll('[data-starter]').length,11);
  assert.equal(output.querySelectorAll('.dd-armband').length,1);
  assert.equal(output.querySelector('[data-move=in]').dataset.starter,'11');
  const out=output.querySelector('[data-move=out]');
  assert.equal(out.getAttribute('aria-hidden'),'true');
  assert.equal(out.querySelector('button,[data-starter]'),null);
  assert.equal(out.querySelector('.dd-surname').textContent,'Ficha 4');
  assert.ok(animations.some(a=>a.target.dataset.starter==='1'&&a.frames[0].transform!==a.frames[1].transform));
  assert.ok(!animations.some(a=>a.target.dataset.starter==='6'));
  for(const a of animations)a.onfinish?.();
  assert.equal(output.querySelector('[data-move],.dd-exit,.dd-trail'),null);
  assert.equal(output.querySelectorAll('.dd-starter').length,11);
});

test('sin cambios no se inventan sustituciones y un cambio de capitán solo destaca el brazalete',t=>{
  const {output,animations,draw}=board(t);
  const same=draw(false,1,capturePitch(output,draw(false,1)));
  assert.equal(animations.length,0);
  draw(false,2,capturePitch(output,same));
  assert.deepEqual(animations.map(a=>a.target.className),['dd-armband']);
  assert.equal(output.querySelector('.dd-skipper').dataset.starter,'2');
});

test('la comparación se mantiene con movimiento reducido o sin la API de animaciones',t=>{
  const {output,animations,draw,window}=board(t);
  for(const reduce of [true,false]){
    window.matchMedia=()=>({matches:reduce});
    if(!reduce)delete window.Element.prototype.animate;
    draw(true,1,capturePitch(output,draw(false)));
    assert.equal(output.querySelector('.dd-old-shape').textContent,'4-4-2 → ');
    assert.equal(output.querySelector('[data-move],.dd-trail'),null);
    assert.equal(animations.length,0);
  }
});

test('un segundo cambio rápido descarta los efectos anteriores y conserva las fichas correctas',t=>{
  const {output,animations,draw}=board(t);
  const next=draw(true,11,capturePitch(output,draw(false)));
  const pending=animations.splice(0);
  draw(false,4,capturePitch(output,next));
  for(const a of pending)a.onfinish?.();
  assert.equal(output.querySelector('[data-move=in]').dataset.starter,'4');
  assert.equal(output.querySelectorAll('.dd-exit').length,1);
  for(const a of animations)a.oncancel?.();
  assert.equal(output.querySelector('[data-move],.dd-trail,[data-starter="11"]'),null);
  assert.equal(output.querySelectorAll('.dd-starter').length,11);
});
