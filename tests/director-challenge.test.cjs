'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {build}=require('../player-points.js');
const {captainAdjustment}=require('../scripts/director-report.cjs');
const {season,standings,mainKeys,styleKeys,impact}=require('../director/challenge-score.mjs');
const {view,mount}=require('../director/challenge.mjs');
const {freeze}=require('../scripts/director-challenge.cjs');
const {bestXI,reprice}=require('../director/core.mjs');
const roles=['PT','DF','DF','DF','MC','MC','MC','MC','MC','DL','DL'];
const kickoff='2026-12-19T13:00Z',frozen_at='2026-12-19T12:30Z',day=17;
const players=[...roles,'DL'].map((position,i)=>({id:'p'+i,misterId:String(i+1),position,clubId:'villarreal',displayName:i?'Test '+i:'<img onerror=boom>'}));
const catalog={players,playersById:new Map(players.map(p=>[p.id,p]))};
const esc=s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;');
function input(id=1){
  const participant={id,name:id===1?'Ernesto':'Azul'};
  const ids=players.slice(0,11).map(p=>p.misterId);
  const lineup=players.slice(0,11).map((p,i)=>({position:p.position,player_id:p.id,slot_number:i+1,
    displayed_points:i===0?-3:i===1?5:2,is_captain:i===0,captain_multiplier:i===0?3:1}));
  const rows=[{participant_name:participant.name,matchday:day,points:20,lineup}];
  const model=build({rows,catalog,participants:[participant],captainAdjustment});
  const squad=Object.fromEntries(players.map((p,i)=>[p.misterId,[p.position,i===1?1.5:3,'villarreal']]));
  const balanced=['2',...ids];
  const pick=['12',...ids.slice(0,10),'12'];
  const plans={balanced,safe:balanced,bold:pick};
  const records=[{participant_id:id,day,kickoff,frozen_at,squad,plans,pick}];
  const calendar=[{day,kickoff,games:[['osasuna','villarreal',kickoff]]}];
  const scoring={season:'2026-27',at:'2026-12-21T17:00Z',cards:{12:'17:7s:50'}};
  const past=[{matchday:17,team:'villarreal',home:'osasuna',away:'villarreal',kickoff_at:kickoff,status:'evaluated',official_starters:players.slice(0,11)}];
  return {participant,calendar,scoring,model,catalog,rows,records,past,now:Date.parse('2026-12-22T12:00Z')};
}

test('el motor de cierre conserva las tres estrategias, excluye bajas y nunca rellena un once incompleto',()=>{
  const managers=[1,2,3,20].map(id=>({id:String(id),name:'Manager '+id,participantId:id}));
  const all=managers.flatMap(m=>players.slice(0,m.id==='3'?8:12).map(p=>({
    ownerId:m.id,position:p.position,team:p.clubId,id:m.id+p.misterId,base:3,chance:.9,supported:true,
    premiums:{3:6},value:1e6,scores:[2,4],scenarios:{outcomes:[[2,.5],[4,.5]]}
  })));
  const shapes=new Map([['3-5-2',[1,3,5,2]]]);
  const own=all.filter(p=>p.ownerId==='1').map(p=>reprice(p,p.value));
  const result={round:{day:17},players:all,own,shapes,xi:bestXI(own,shapes)};
  const rows=[{matchday:16,participant_name:'Manager 1',lineup:roles.map(position=>({position}))}];
  const batch=freeze(result,{managers},rows);
  assert.deepEqual(batch.map(t=>t.id),[1,2,3]);
  assert.deepEqual(batch[0].plans.balanced,[result.xi.captain.id,...result.xi.lineup.map(p=>p.id)]);
  for(const key of styleKeys){
    assert.equal(batch[1].plans[key].length,12);
    assert.ok(batch[1].plans[key].every(id=>id.startsWith('2')));
  }
  assert.deepEqual(batch[2].plans,{});
  assert.doesNotMatch(JSON.stringify(batch),/price|value|balance"|reason|review|pick|ownerId/);
  assert.deepEqual(freeze(result,{managers},[...rows,{matchday:17}]),[]);
});

test('compara con el once real, incluye negativos, redondea ×1,5 y puntúa al suplente por su ficha',()=>{
  const days=season(input()),{human,balanced,review}=days[0].teams;
  assert.equal(days[0].reason,undefined);
  assert.deepEqual([human.base,human.bonus,human.total],[22,-2,20]);
  assert.deepEqual([balanced.base,balanced.bonus,balanced.total],[22,3,25]);
  assert.deepEqual([review.base,review.bonus,review.total],[27,14,41]);
  assert.equal(review.starts,10);assert.equal(balanced.starts,11);
  assert.deepEqual(impact(days),{rounds:1,changed:1,captains:1,wins:1,losses:0,positive:16,negative:0,net:16});
  assert.equal(standings(days,mainKeys(),'bonus').ranking[0].points,14);
  const peer=season(input(2))[0];
  assert.deepEqual(peer.teams.review,review);
  assert.equal(peer.teams.balanced.total,25);
});

test('separa empates y jornadas no comparables, conserva correcciones y ausencias confirmadas',()=>{
  const a=input();
  a.records[0].pick=a.records[0].plans.balanced;
  const days=season(a);
  assert.equal(impact(days).changed,0);
  const {ranking}=standings(days,mainKeys());
  assert.equal(ranking[0].wins,0);assert.equal(ranking[1].ties,1);
  const b=input();
  b.scoring.cards[12]='17:x:50';
  assert.equal(season(b)[0].teams.review.total,20);
  b.scoring.cards[12]='17:u:50';
  assert.match(season(b)[0].reason,/notas/);
  b.scoring.cards[12]='17:9s:50';
  assert.equal(season(b)[0].teams.review.total,47);
  b.scoring.cards[1]='17:4s:50';
  assert.ok(season(b)[0].reason);
  b.rows[0].has_postponed_matches=true;
  assert.match(season(b)[0].reason,/aplazados/);
  assert.equal(standings(season(b),mainKeys()).count,0);
  assert.equal(season({...a,now:Date.parse(frozen_at)}).length,0);
  a.records[0].frozen_at=kickoff;
  assert.match(season(a)[0].reason,/Sin pronóstico/);
  assert.match(view({days:season(a),id:1,metric:'total',day:17}),/J17 · Excluida/);
  assert.match(view({days:season(b),id:1,metric:'total',day:17}),/J17 · Pendiente/);
  assert.equal(standings(season({...a,records:[]}),styleKeys).count,0);
});

test('la vista pública compara tres equipos con el pronóstico de ese participante sin leer datos privados',async t=>{
  const a=input(2);
  const dom=new JSDOM('<div id="host"></div>'),w=dom.window,doc=global.document;
  global.document=w.document;
  const task=new w.AbortController();
  t.after(()=>{task.abort();global.document=doc;w.close();});
  const host=w.document.querySelector('#host');
  t.mock.method(Date,'now',()=>a.now);
  let calls=0;
  t.mock.method(global,'fetch',async (url,opts)=>{
    calls++;
    assert.equal(url.pathname,'/rest/v1/director_challenge');
    assert.equal(opts.credentials,'omit');
    assert.equal(url.searchParams.get('select'),'participant_id,day,kickoff,frozen_at,squad,plans,daily:daily->pick');
    assert.equal(url.searchParams.has('participant_id'),false);
    const {pick,...record}=a.records[0];
    const daily={captain:pick[0],xi:pick.slice(1).map(id=>({id}))};
    return {ok:true,json:async()=>[{...record,participant_id:3,daily:null},{...record,daily,frozen_at:'2026-12-18T16:00Z'}]};
  });
  const options={...a,signal:task.signal,verify:()=>true,readChallenge:()=>assert.fail('private reader'),
    config:{url:'https://example.test',publishableKey:'test'},portrait:()=>'',escape:esc};
  await mount(host,options);
  assert.match(host.textContent,/Impacto de la IA/);
  assert.doesNotMatch(host.textContent,/ciegas|Solo tú|fórmula anterior/i);
  assert.equal(host.querySelectorAll('.dc-medal').length,3);
  assert.ok(host.querySelector('.dc-director'));
  assert.match(host.querySelector('.dc-lead').textContent,/Director IA41/);
  assert.equal(host.querySelectorAll('.dd-starter').length,11);
  assert.ok(!host.querySelector('[onerror]'));
  host.querySelector('[data-metric=bonus]').click();
  assert.match(host.querySelector('.dc-lead').textContent,/Director IA14/);
  let select=host.querySelector('[data-dc=team]');
  select.value='review';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.match(host.textContent,/Director IA frente a tu once · \+21 pts/);
  assert.match(host.querySelector('.dd-armband').closest('.dd-starter').textContent,/Test 11/);
  select=host.querySelector('[data-dc=team]');
  select.value='bold';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.match(host.textContent,/Agresivo frente a tu once/);
  assert.equal(calls,1);
  const html=view({id:1,days:season(input()),metric:'total',choice:'review',portrait:()=>'',escape:esc});
  const podium=JSDOM.fragment(html).querySelector('.dc-podium');
  assert.ok(podium.querySelector('.dc-medal .dc-director'));
  assert.equal(podium.querySelector('.dc-medal img').getAttribute('src'),'team-01.png');
  assert.match(html,/Impacto de la IA/);
  assert.doesNotMatch(html,/a ciegas/);
});

test('el desafío admite el pronóstico diario anterior y sigue bloqueando una captura tardía',()=>{
  const a=input();
  a.records[0].daily={};
  a.records[0].frozen_at='2026-12-18T16:05Z';
  assert.equal(season(a)[0].teams.review.total,41);
  a.records[0].frozen_at=kickoff;
  assert.equal(season(a)[0].excluded,true);
});

test('los 19 usan su propio once diario y el mismo criterio de puntuación incluso si la IA coincide',()=>{
  for(let id=1;id<=19;id++){
    const a=input(id),r=a.records[0];
    r.frozen_at='2026-12-18T16:00Z';
    const plan=id%2?r.pick:r.plans.balanced;
    const pick={captain:plan[0],xi:plan.slice(1).map(id=>({id}))};
    r.daily=id===1?{pick}:pick;
    if(id!==1)delete r.pick;
    const days=season(a),table=standings(days,mainKeys());
    assert.equal(table.count,1);assert.equal(table.ranking.length,3);
    assert.equal(days[0].teams.review.total,id%2?41:25);
    assert.equal(impact(days).changed,id%2);
    const dom=JSDOM.fragment(view({days:[],id,metric:'total',next:a.calendar[0]}));
    assert.match(dom.textContent,/el algoritmo y el Director IA/);
    assert.equal(dom.querySelectorAll('.dc-medal').length,3);
    assert.match(dom.textContent,/Impacto de la IA/);
    assert.equal(dom.querySelector('.dc-medal img').getAttribute('src'),'team-'+String(id).padStart(2,'0')+'.png');
  }
});
test('el Desafío no inventa una elección de IA si falta, es incompleta o su capitán está fuera del once',()=>{
  for(const bad of [null,{xi:[]},{captain:'12',xi:players.slice(0,11).map(p=>({id:p.misterId}))},
    {captain:'1',xi:Array(11).fill({id:'1'})}]){
    const a=input(2);delete a.records[0].pick;a.records[0].daily=bad;
    const days=season(a);
    assert.equal(days[0].excluded,true);assert.equal(standings(days,mainKeys()).count,0);
    assert.equal(impact(days).rounds,0);
  }
});
