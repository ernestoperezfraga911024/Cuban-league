'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {recordsFor,evaluation,historyView,loadHistory}=require('../director/history.mjs');
const now=Date.parse('2027-03-22T22:00:00Z');
const hour=3600000,iso=t=>new Date(t).toISOString();
const escape=t=>String(t).replaceAll('<','&lt;').replaceAll('>','&gt;');
function fixture(){
  const calendar=Array.from({length:6},(_,i)=>({day:17+i,kickoff:iso(now-(6-i)*7*24*hour)}));
  const xi=Array.from({length:11},(_,i)=>({id:String(i+1),player:'p'+(i+1),team:'sevilla',chance:80,mult:3}));
  const records=calendar.map(({day,kickoff})=>({day,kickoff,participant_id:2,frozen_at:iso(Date.parse(kickoff)-32*hour),
    daily:{pick:{xi,captain:'2'},model:{xi,captain:'1'}}}));
  const past=calendar.map(c=>({team:'sevilla',matchday:c.day,status:'evaluated',
    official_starters:xi.map((p,i)=>({id:i===10||c.day===17?'sub'+i:p.player}))}));
  const model={playersByMisterId:new Map(xi.map((p,i)=>[p.id,
    {matchdays:calendar.map(c=>({matchday:c.day,points:i===1?4:1}))}]))};
  const catalog={playersById:new Map(xi.map(p=>[p.player,{displayName:p.player==='p11'?'<img>':p.player}]))};
  return {id:2,model,catalog,records,calendar,now,past};
}
test('últimas cinco por fecha conservan el historial, el extra una vez y los nombres de los fallos',()=>{
  const a=fixture(),days=recordsFor(a);
  assert.deepEqual(days.map(d=>d.day),[22,21,20,19,18,17]);
  assert.deepEqual(evaluation(days),{count:5,starts:50,seen:55,unknown:0,comparable:5,net:30});
  assert.equal(days[0].total,22);assert.equal(days[0].extra,8);
  assert.deepEqual(days[0].misses,['p11']);
  const dom=new JSDOM(historyView(days,a.catalog,escape));
  assert.equal(dom.window.document.querySelectorAll('.dd-history-row').length,6);
  assert.equal(dom.window.document.querySelectorAll('img').length,0);
  assert.match(dom.window.document.body.textContent,/No fueron titulares · <img>/);
  assert.match(dom.window.document.body.textContent,/Jornadas anteriores/);
  dom.window.close();
  a.model.playersByMisterId.get('2').matchdays.at(-1).points=-1;
  assert.equal(recordsFor(a)[0].extra,-2);
  assert.equal(recordsFor(a)[0].delta,-4);
});
test('pendientes, vacantes, lecturas duplicadas y capturas tardías no inflan los errores',()=>{
  const a=fixture();a.past.pop();
  a.model.playersByMisterId.get('1').matchdays.at(-1).provisional=true;
  a.records[4].frozen_at=a.records[4].kickoff;
  a.records[3].participant_id=3;
  a.records[2].kickoff=iso(now+hour);
  a.records.push(a.records[1]);
  const days=recordsFor(a);
  assert.deepEqual(days.map(d=>d.day),[22,17]);
  assert.equal(days[0].total,null);assert.equal(days[0].delta,null);
  assert.deepEqual(evaluation(days),{count:1,starts:0,seen:0,unknown:11,comparable:0,net:null});
  const partial=fixture();partial.records[5].daily.pick.xi.pop();
  const incomplete=recordsFor(partial)[0];
  assert.equal(incomplete.size,10);assert.equal(incomplete.total,null);assert.equal(incomplete.delta,null);
  assert.deepEqual(incomplete.misses,[]);
  assert.deepEqual(recordsFor({...a,now:Date.parse(a.calendar[0].kickoff)-1}),[]);
});
test('la lectura común no identifica a un participante y el perfil privado conserva su acceso separado',async t=>{
  const a=fixture(),config={url:'https://example.org',publishableKey:'test'};
  const calls=[];
  t.mock.method(global,'fetch',async(url,init)=>{
    assert.equal(init.credentials,'omit');assert.equal(url.searchParams.has('participant_id'),false);
    calls.push(url.pathname);
    return {ok:true,json:async()=>url.pathname.endsWith('director_challenge')?a.records:a.past};
  });
  const opts={archive:a,config,signal:new AbortController().signal,now};
  const common=await loadHistory({...opts,participant:{id:2},readChallenge:()=>assert.fail('private access')});
  assert.equal(common.length,6);
  assert.equal((await loadHistory({...opts,participant:{id:3}})).length,0);
  const size=calls.length;
  const owner=await loadHistory({...opts,readChallenge:async()=>a.records.map(r=>({...r,participant_id:1}))});
  assert.equal(owner.length,6);
  assert.deepEqual(calls.slice(size),['/rest/v1/forecast_history_public']);
});

test('el cierre puntúa una vez, conserva el capitán diario y descarta capturas tardías',async t=>{
  const a=fixture(),daily=a.records.at(-1);
  const final=structuredClone(daily);
  final.frozen_at=iso(Date.parse(final.kickoff)-60000);
  final.daily.pick.captain='1';
  const config={url:'https://example.org',publishableKey:'test'};
  t.mock.method(global,'fetch',async url=>({ok:true,json:async()=>url.pathname.endsWith('director_last_xi')?
    [final]:url.pathname.endsWith('director_challenge')?a.records:a.past}));
  const opts={archive:a,config,participant:{id:2},signal:new AbortController().signal,now};
  const records=await loadHistory(opts);
  assert.equal(records.length,6);
  assert.equal(records[0].total,16);assert.equal(records[0].captain,'p1');
  assert.equal(records[0].original.total,22);assert.equal(records[0].original.captain,'p2');
  assert.equal(evaluation(records).net,24);
  const html=historyView(records,a.catalog,escape);
  assert.match(html,/Último once guardado/);assert.match(html,/Informe diario/);
  assert.doesNotMatch(html,/<img>/);
  final.frozen_at=final.kickoff;
  assert.equal((await loadHistory(opts))[0].total,22);
  assert.equal((await loadHistory(opts))[0].closing,false);
});
