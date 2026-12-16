'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {slots,statusFor,changesFor,firstReview}=require('../director/review-status.mjs');
const {readReviews}=require('../director/daily.mjs');
const hour=3600000;
const iso=t=>new Date(t).toISOString();
const round={day:17,start:Date.parse('2026-12-19T13:00Z')};
const plan=(ids,id)=>({captain:{id},lineup:ids.map(id=>({id}))});
const original={round,participantId:2,xi:plan([1,2,3],1)};
const review={at:firstReview+4*60000,entry:{exclude:['2'],captain:'3'},applied:{xi:plan([3,4,5],3)}};
const state=(now,fields)=>statusFor({now,original,...fields});
test('martes a viernes a las once de Miami, primer turno y fines de semana con cambio de hora',()=>{
  assert.deepEqual(slots(Date.parse('2026-12-16T02:55Z')),{previous:null,next:firstReview});
  assert.equal(slots(firstReview-1).next,firstReview);
  assert.equal(slots(firstReview).previous,firstReview);
  assert.equal(slots(firstReview).next,firstReview+24*hour);
  for(const [from,to] of [
    ['2026-12-18T16:00Z','2026-12-22T16:00Z'],
    ['2027-03-12T16:00Z','2027-03-16T15:00Z'],
    ['2027-11-05T15:00Z','2027-11-09T16:00Z']
  ]){
    const a=Date.parse(from),b=Date.parse(to);
    assert.deepEqual(slots(a),{previous:a,next:b});
    assert.deepEqual(slots(b-1),{previous:a,next:b});
    assert.equal(slots(b).next,b+24*hour);
  }
});
test('la hora por sí sola no da por hecha una revisión ni inventa fallos',()=>{
  assert.match(state(firstReview-hour).title,/programada/);
  assert.match(state(firstReview-hour).nextLabel,/11:00/);
  assert.match(state(firstReview).title,/pendiente/);
  assert.match(state(firstReview+3*hour).title,/sin confirmar/);
  for(const [value,pattern] of [['running',/curso/],['failed',/Falló/],['blocked',/incompleta/],['idle',/espera/]]){
    const receipt={state:value,checked_at:iso(firstReview)};
    assert.match(state(firstReview+hour,{receipt}).title,pattern);
  }
  assert.equal(state(firstReview+hour,{dailyError:true}).tone,'error');
  assert.notEqual(state(firstReview+hour,{receipt:{state:'published',checked_at:iso(firstReview)}}).tone,'ok');
});
test('diferencia jugadores respecto a la fórmula, separa el brazalete y conserva la fecha anterior',()=>{
  const saved=state(review.at,{review});
  assert.equal(saved.tone,'ok');
  assert.match(saved.detail,/2 cambios en el once · Cambio de capitán/);
  assert.match(saved.lastLabel,/11:04/);
  assert.equal(changesFor(original,{...review,applied:original}),'Sin cambios');
  const receipt={state:'running',checked_at:iso(firstReview+24*hour),day:17,kickoff:iso(round.start),
    saved_at:iso(review.at),changes:{1:[0,false],2:[1,true]}};
  assert.equal(changesFor(original,{...review,applied:null},receipt),'1 cambio en el once · Cambio de capitán');
  const later=state(firstReview+24*hour,{review,receipt});
  assert.equal(later.lastLabel,saved.lastLabel);
  assert.match(later.title,/curso/);
  assert.notEqual(later.tone,'ok');
});
test('una consulta de estado fallida no impide usar un informe deportivo existente',async t=>{
  const mock={day:17};
  t.mock.method(global,'fetch',async(url,options)=>{
    assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
    assert.equal(url.searchParams.has('participant_id'),false);
    if(url.pathname.endsWith('director_review_status'))throw Error('status_offline');
    return {ok:true,json:async()=>[mock]};
  });
  const data=await readReviews({url:'https://local.test',publishableKey:'test'},new AbortController().signal);
  assert.deepEqual(data.daily,mock);assert.ok(data.receiptError);assert.equal(data.dailyError,false);
});
test('ambas lecturas toleran más de seis segundos y se cancelan al cerrar el perfil',async t=>{
  const visit=new AbortController(),seen=[];
  t.mock.method(AbortSignal,'timeout',ms=>{
    assert.ok(ms>6000&&ms<15000);
    return new AbortController().signal;
  });
  t.mock.method(global,'fetch',async(url,{signal})=>{
    seen.push(signal);
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  });
  const data=readReviews({url:'https://local.test',publishableKey:'test'},visit.signal);
  assert.equal(seen.length,2);
  assert.equal(seen[0],seen[1]);
  visit.abort();
  const result=await data;
  assert.ok(result.dailyError&&result.receiptError);
});
