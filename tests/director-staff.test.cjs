'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {calibrate,reliability,readFeed}=require('../director/evidence.mjs');
const {parse,identify,collect}=require('../scripts/director-evidence.cjs');
const {context,minutes,analyzeTeam}=require('../director/staff.mjs');
const {crossing,compare}=require('../director/lineups.mjs');
const {view}=require('../director/staff-view.mjs');
const {review,brief,resolve,details}=require('../scripts/director-review.cjs');
const {compose}=require('../scripts/director-daily.cjs');
const now=Date.parse('2026-12-16T16:00Z'),day=86400000;
const iso=t=>new Date(t).toISOString();
const at=Date.parse('2026-12-13T13:00Z');
const game={day:16,at,home:'atletico-madrid',away:'valencia'};
function match(){
  const line=(position,name)=>({position,status:position<12?'start':'sub',
    person:{name,nickname:name,firstname:name.split(' ')[0],lastname:name.split(' ')[1]}});
  const side=()=>({starts:Array.from({length:11},(_,i)=>line(i+1,i===0?'Jan Oblak':'P'+i)),subs:[line(12,'Morten Hjulmand')]});
  const home=side(),away=side();
  const record=p=>({team:{id:2},person:p.person});
  return {match:{status:'FullTime',season:{name:'Temporada 2026/2027'},gameweek:{week:16},date:iso(at),
    home_team:{id:2,slug:'atletico-de-madrid'},away_team:{id:18,slug:'valencia-cf'},home_formation:'442',away_formation:'442',
    slug:'temporada-2026-2027-laliga-ea-sports-atletico-de-madrid-valencia-cf-16'},
    data:{lineups:{home,away},stats:{home:{},away:{}}},
    events:[{lineup:record(home.subs[0]),lineup_off:record(home.starts[0]),time:75,period:'SecondHalf',match_event_kind:{collection:'substitution',name:'Tactical'}}]};
}
test('actas cerradas, identidades únicas y sustituciones verificadas por jornada y club',()=>{
  const m=match();
  const sheet=parse(m,game,now);
  const rows=sheet.sides[game.home].players;
  assert.deepEqual(rows['31'],[75,'PT',0,'']);
  assert.ok(Object.values(rows).some(a=>a[0]===15&&a[1]==='B'));
  assert.equal(parse(m,game,at+day/24),null);
  assert.equal(parse(m,{...game,at:at+1000},now),null);
  assert.equal(parse(m,{...game,day:15},now),null);
  m.events[0].time=95;
  assert.equal(parse(m,game,now).sides[game.home].players['31'][0],90);
  m.events[0].lineup_off.team.id=18;
  assert.equal(parse(m,game,now),null);
  m.match.status='Live';
  assert.equal(parse(m,game,now),null);
  assert.equal(identify({name:'A. Pérez'},['1','2'].map(mister_id=>({mister_id,display_name:'A. Pérez'}))),null);
});
test('reutiliza el partido ya leído y descarta feed adulterado o caducado',async t=>{
  const sheet=parse(match(),game,now);
  const data={at:now,games:[sheet],season:'2026-27'};
  let count=0;
  const cached=await collect([],data,now,async g=>{if(g.at===at)count++;return null;});
  assert.equal(count,0);assert.deepEqual(cached.games,[sheet]);
  t.mock.method(global,'fetch',async(u,opt)=>{assert.equal(opt.credentials,'omit');return {ok:true,json:async()=>data};});
  assert.ok(await readFeed(null,now));
  assert.equal(await readFeed(null,now+9*day),null);
  data.games.push(sheet);
  assert.equal(await readFeed(null,now),null);
  data.games.pop();sheet.sides[game.home].players['31'][0]=-1;
  assert.equal(await readFeed(null,now),null);
});
function history(){
  const players=Array.from({length:11},(_,i)=>({id:'p'+i,probability:75}));
  return Array.from({length:4},(_,i)=>{
    const kickoff_at=iso(at-i*day);
    const common={kickoff_at,team:'valencia',home:'valencia',away:'elche',matchday:16-i};
    return {...common,status:'evaluated',official_starters:players.map(({id},i)=>({id:i<5?id:'sub'+id})),
      prediction_published_at:iso(at-i*day-1),prediction:{...common,season:'2026-27',players}};
  });
}
test('calibración sin partidos en vivo, posteriores, duplicados ni muestras diminutas',()=>{
  const h=history(),p={team:'valencia',probability:73};
  const before=JSON.stringify(p),groups=calibrate(h,now),a=reliability(p,groups);
  assert.equal(a.hits,20);assert.equal(a.n,44);assert.equal(a.local,true);
  assert.ok(a.gap<0);assert.equal(JSON.stringify(p),before);
  h[0].prediction_published_at=h[0].kickoff_at;h.push(h[1]);
  assert.equal(calibrate(h,now)['all/70-79'].n,22);
  assert.equal(reliability(p,calibrate(h,now)),null);
  assert.deepEqual(calibrate(h,at-4*day),{});
  assert.equal(reliability({...p,probability:null},groups),null);
});
function sample(){
  const team='valencia',fixture={home:true,opponent:'elche',odds:new Map(),sourceCount:3};
  const past=Array.from({length:6},(_,i)=>({day:11+i,at:at-(5-i)*day,role:i<4?'s':i===4?'b':'x',
    base:i<4?5:i===4?1:null,opponent:'elche',home:true}));
  const own=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL','DF'].map((position,i)=>({
    id:String(i+1),name:'P'+i,team,position,history:past,fixture,probability:75,chance:.75,starts:1,games:4,extra:i===0?10:0,
    person:{id:'p'+i},mult:3,eligible:i===0,base:i<11?5:4,supported:true,scenarios:{start:.75,sub:.15,unused:.1}}));
  const xi={lineup:own.slice(0,11),captain:own[0],formation:'4-4-2',total:65};
  return {xi,own,players:own,scoredAt:now,round:{start:now+day,day:17,clubs:new Map([[team,fixture]])},
    shapes:new Map([['4-4-2',[1,4,4,2]],['5-3-2',[1,5,3,2]]])};
}
test('minutos por rol, partes médicos, líneas y suplencias sin inventar apariciones',()=>{
  const p=sample().own[0];
  const sheets=p.history.map((g,i)=>({...g,players:{[p.id]:[i<2?80:i===4?20:60,i<2?'DF':i<4?'MC':'B',0,'']}}));
  let t=minutes(p,sheets);
  assert.equal(t.starting,70);assert.deepEqual(t.shift,['DF','MC']);
  assert.equal(t.later,null);assert.equal(t.estimate,null);
  sheets[3].players[p.id][3]='injury';
  sheets[1].at++;
  t=minutes(p,sheets);
  assert.equal(t.starts,2);assert.equal(t.shift,null);
  assert.equal(minutes(p,[]).starting,null);
});
test('umbral en ambos sentidos, cruce imposible y ausencia de datos',()=>{
  assert.deepEqual(crossing(60,40,54),{at:.7,above:true});
  assert.deepEqual(crossing(40,60,54),{at:.3,above:false});
  for(const args of [[60,60,60],[60,45,64],[60,null,52]])assert.equal(crossing(...args),null);
});
test('simulación reproducible por formación, plan B, exposición y capitán sin alterar el once',()=>{
  const r=sample(),before=JSON.stringify(r),c=context(r,[],null,now);
  const a=analyzeTeam(r,c),b=compare(r,c.pool);
  assert.deepEqual(a.plans,b.plans);
  assert.equal(a.exposure[0].defense,5);
  assert.ok(a.plans.some(x=>x.plan.formation==='5-3-2'));
  assert.equal(a.limits.get('2').alternative.incoming[0].id,'12');
  assert.ok(Math.abs(a.limits.get('2').threshold.at-.75)<.00001);
  assert.equal(a.plans[0].mean.toFixed(1),'50.7');
  assert.ok(a.plans[0].missing>.65&&a.plans[0].missing<.72);
  assert.equal(JSON.stringify(r),before);
  assert.ok(compare(r,c.pool,['12']).plans.length===1);
  assert.equal(compare({...r,xi:null,draft:r.xi},c.pool).plans.length,0);
  r.own[1].eligible=true;r.own[1].extra=5;
  assert.ok(compare(r,c.pool).plans.some(x=>x.plan.captain.id==='2'));
});
test('cero puntuado no equivale a quedarse sin jugar y se incluyen los negativos del capitán',()=>{
  const r=sample();
  for(const [i,p] of r.own.entries()){
    p.scenarios={start:1,sub:0,unused:0};
    p.history=[{at,role:'s',base:i===0?-2:0}];
  }
  const first=compare(r,new Map()).plans[0];
  assert.equal(first.missing,0);assert.equal(first.low,1);assert.equal(first.high,0);assert.equal(first.mean,-6);
  r.own[1].scenarios={start:0,sub:0,unused:1};
  assert.equal(compare(r,new Map()).plans[0].missing,1);
});
test('desacuerdo, cambios de rol, retornos, avisos repetidos y nombres escapados',()=>{
  const r=sample(),p=r.own[1],q=r.own[2];
  p.name='<img>';q.name='Compañero';
  q.history=[{...q.history[0],day:9,at:at-7*day},{...q.history[0],day:10,at:at-6*day},...q.history];
  p.history=q.history.map((g,i)=>({...g,role:i<6?'b':'s'}));
  p.fixture.odds.set(p.person.id,75);
  const forecast={season:'2026-27',matchday:17,team:'valencia',home:'valencia',away:'elche',status:'published',
    players:[{id:p.person.id,probability:75,source_summary:[{prediction:'starter'},{prediction:'alternative'},{prediction:'not_available'}]}]};
  const c=context(r,[forecast],null,now);
  const a=analyzeTeam(r,c,[{misses:[p.person.id]},{misses:[p.person.id]}]),d=a.details.find(x=>x.p===p);
  assert.equal(d.votes,2);assert.equal(d.yes,1);assert.equal(d.relation.returning,true);
  assert.equal(d.misses,2);assert.ok(d.flags.length>=4);
  assert.ok(!view(a,t=>t.replaceAll('<','&lt;')).includes('<img>'));
});
test('un lote compacto exige los 19 perfiles, la misma captura y evidencia para intervenir',()=>{
  const teams=Array.from({length:19},(_,i)=>{
    const r=sample();r.own[0].name='Capitán '+(i+1);
    r.draft={...r.xi,lineup:r.own.slice(0,10),gaps:['DL']};r.xi=null;
    return {participant:{id:i+1},result:r,recent:[]};
  });
  const group={teams,day:17,kickoff:iso(now+day),market_at:iso(now)};
  const batch=review(group,{data:{forecasts:[],at:now}}),summary=brief(batch);
  const input={token:summary.token,reviewed:summary.profiles.map(p=>p.id),changes:[]};
  const entries=resolve(batch,input);
  assert.equal(compose(group,entries).reports.length,19);
  assert.match(entries[0].reason,/10 plazas/);
  assert.ok(!JSON.stringify(summary).includes('balance'));
  assert.deepEqual(details(batch,1).plans,[]);
  for(const bad of [{token:'old'},{reviewed:input.reviewed.slice(1)},{changes:[entries[0]]},{changes:[{id:20}]}])
    assert.throws(()=>resolve(batch,{...input,...bad}));
});
test('errores verificables separan suplencias, ausencias, bajo rendimiento y efecto del bono',()=>{
  const {assess}=require('../director/history.mjs');
  const xi=Array.from({length:11},(_,i)=>({id:String(i+1),player:'p'+i,team:'valencia',chance:80,mult:3}));
  const record={day:17,model:{xi,captain:'1'},pick:{xi,captain:'2'}};
  const calendar=[{day:17,games:[['valencia','elche',iso(at)]]}];
  const scoring={season:'2026-27',at:iso(now),cards:Object.fromEntries(xi.map((p,i)=>
    [p.id,'17:'+(['4s','0s','x','1b'][i]||'2s')+':23']))};
  const past=[{team:'valencia',home:'valencia',away:'elche',matchday:17,kickoff_at:iso(at),status:'evaluated',
    official_starters:xi.map((p,i)=>({id:[2,3].includes(i)?'sub'+i:p.player}))}];
  const row=assess(record,null,past,scoring,calendar,now);
  assert.deepEqual(row.unused,['p2']);assert.deepEqual(row.subs,['p3']);assert.deepEqual(row.low,['p1']);
  assert.equal(row.delta,-8);assert.equal(row.captainDelta,-8);assert.equal(row.lineupDelta,0);
  delete scoring.cards['4'];
  const partial=assess(record,null,past,scoring,calendar,now);
  assert.equal(partial.delta,null);assert.equal(partial.lineupDelta,null);assert.deepEqual(partial.subs,[]);
});
test('el mismo partido muestreado conserva resultados opuestos de dos compañeros',()=>{
  const r=sample();
  r.own.forEach((p,i)=>{
    p.scenarios={start:1,sub:0,unused:0};
    p.history=[1,2].map((n,j)=>({at:at-n*day,role:'s',base:i===1?10*j:i===2?10*(1-j):4}));
  });
  const a=compare(r,new Map()).plans[0];
  // 9 x 4 + 10 + 8 extra = 54 in every draw, never 44.
  assert.equal(a.mean,54);assert.equal(a.low,0);assert.equal(a.high,0);
});
