'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const {factor,bonus,euros,budget,bestXI,prepare,analyze,shortlist}=require('../director/core.mjs');
const {upcoming}=require('../director/round.mjs');
const {authorized}=require('../director/access.mjs');
const {start}=require('../director/panel.mjs');
const now=Date.parse('2026-12-16T17:00Z');
const read=name=>fs.readFileSync(require.resolve('../'+name),'utf8');
const shapes=new Map([['4-4-2',[1,4,4,2]],['3-5-2',[1,3,5,2]],['4-5-1',[1,4,5,1]]]);
const roles=['PT','DF','MC','DL'];
const lineup=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'];
function fixture(){
  const round=upcoming([],now);
  const players=[...lineup,'DL','DL','MC','PT'].map((position,i)=>({
    id:String(i+1),position,name:'Jugador '+i,club:'Valencia',value:7000000,
    ownerId:i<11?'4776132':i===12?null:i===14?'404':'2',clause:i===12?null:2500000
  }));
  const entries=players.map(p=>({id:'p'+p.id,misterId:p.id,clubId:'valencia'}));
  const catalog={players:entries,clubsById:new Map([['espanyol',{name:'Espanyol'}]])};
  const market={season:'2026-27',capturedAt:new Date(now).toISOString(),players,
    managers:[{id:'4776132',participantId:1,name:'Ernesto'},{id:'2',participantId:2,name:'Otro'},{id:'404',participantId:20,name:'Retirado'}]};
  const model={playersByMisterId:new Map(players.map((p,i)=>[p.id,{matchdays:[1,2,3,4,5,6,15,16,23].map(matchday=>({
    matchday,points:matchday>=16?99:i===11?12:i===12?5:3,provisional:matchday===16
  }))}]))};
  for(const p of entries)round.clubs.get('valencia').odds.set(p.id,90);
  const rows=[{participant_name:'Ernesto',matchday:15,lineup:lineup.map(position=>({position}))}];
  return {market,catalog,model,rows,round,now};
}
test('límites del piloto, puntos negativos, ceros y redondeo de medias unidades',()=>{
  assert.deepEqual([4999999,5000000,10000000,10000001].map(factor),[3,2,2,1.5]);
  assert.equal(bonus(-3,2000000),-6);
  assert.equal(bonus(0,5000000),0);
  assert.equal(bonus(13,21000000),7);
  assert.equal(bonus(1,21000000),1);
});
test('euros exactos, coma, deuda, reserva y entradas inválidas',()=>{
  assert.equal(euros('-0,123456'),-123456);
  assert.equal(euros('.9'),900000);
  for(const value of ['-','','2e5','1.2345678','1,2,3','Infinity'])assert.equal(euros(value),null);
  assert.equal(budget(-1,0,0).available,0);
  assert.equal(budget(1,0,-1),null);
  assert.equal(budget(null,0,0),null);
  assert.equal(budget(-2500000,5500000,500000).available,2500000);
});
test('la J23 adelantada, J16 provisional y un pronóstico viejo nunca sustituyen a la siguiente jornada',()=>{
  const input=fixture();
  const round=upcoming([{team:'valencia',home:'valencia',away:'espanyol',matchday:16,status:'published',season:'2026-27',kickoff_at:'2026-12-15T20:00Z'}],now);
  assert.equal(round.day,17);
  assert.equal(round.clubs.size,20);
  assert.equal(round.clubs.get('valencia').odds.size,0);
  assert.equal(round.start-round.cutoff,86400000);
  assert.equal(upcoming([],round.start).day,18);
  assert.equal(upcoming([],Date.parse('2027-02-01')),null);
  const original=JSON.stringify(input.market);
  const data=prepare(input);
  assert.ok(data.players.every(p=>p.scores.length===5&&p.scores.every(s=>s<99)));
  assert.equal(data.players.length,14);
  assert.equal(JSON.stringify(input.market),original);
});
test('una jornada nueva viene de los 20 clubes publicados, no de un partido aislado',()=>{
  const rows=[];
  for(let i=0;i<10;i++){
    const home='a'+i,away='b'+i;
    for(const team of [home,away])rows.push({team,home,away,matchday:22,season:'2026-27',status:'published',
      kickoff_at:'2027-02-10T18:00Z',players:Array.from({length:11},(_,i)=>({id:'p'+i,probability:72})),
      candidates:[{id:'supp',probability:0}]});
  }
  const date=Date.parse('2027-02-04');
  assert.equal(upcoming(rows.slice(1),date),null);
  const r=upcoming(rows,date);
  assert.equal(r.day,22);
  assert.equal(r.clubs.get('b2').opponent,'a2');
  assert.equal(r.clubs.get('a2').odds.get('supp'),0);
  assert.equal(r.clubs.get('a2').odds.get('p1'),72);
});
test('se excluyen bajas, dudas, datos ausentes y un 0 % de la selección de capitanes',()=>{
  const input=fixture();
  input.health=['injured','doubt'].map((status,i)=>({player_id:'p'+(i+1),status,team:'valencia',season:'2026-27',matchday:17}));
  input.round.clubs.get('valencia').odds.set('p3',0);
  input.model.playersByMisterId.delete('4');
  const result=analyze(prepare(input));
  assert.equal(result.xi,null);
  assert.equal(result.own[2].chance,0);
  assert.equal(result.own[3].supported,false);
  assert.ok(result.captains.every(p=>Number(p.id)>4));
});
test('un pronóstico pendiente usa titularidades oficiales, nunca cuenta una ausencia como cero puntos',()=>{
  const input=fixture();
  input.round.clubs.get('valencia').odds.clear();
  input.past=[13,14,15,16].map(matchday=>({team:'valencia',home:'valencia',away:'espanyol',matchday,
    status:'evaluated',kickoff_at:'2026-12-01T17:00Z',official_starters:input.catalog.players.slice(0,11)}));
  const p=prepare(input).players[0];
  assert.equal(p.probability,null);assert.equal(p.starts,4);assert.equal(p.chance,5/6);
  assert.equal(p.scores.at(-1),3);
});
test('un cambio de tramo recalcula el capitán y el once sin contaminar el siguiente cálculo',()=>{
  const data=prepare(fixture());
  const real=analyze(data),trial=analyze(data,new Map([['9',4900000]]));
  assert.equal(trial.xi.captain.id,'9');
  assert.equal(trial.xi.captain.price,4900000);
  assert.equal(trial.xi.captain.value,7000000);
  assert.ok(trial.xi.total>real.xi.total);
  assert.equal(analyze(data).xi.total,real.xi.total);
});
test('cláusula y valor no se confunden, el incremento cuenta el capitán una vez y se respeta el cierre',()=>{
  const data=analyze(prepare(fixture())),funds=budget(2500000,0,0);
  const {list,pick}=shortlist(data,funds,false,now);
  assert.equal(list.length,2);
  assert.equal(pick.id,'12');assert.equal(pick.mult,2);assert.equal(pick.cost,2500000);
  assert.equal(pick.asCaptain,true);assert.equal(pick.replaced.position,'DL');
  assert.ok(Math.abs(pick.gain-(pick.base+pick.extra-pick.replaced.base-data.xi.captain.extra))<1e-8);
  assert.equal(shortlist(data,funds,false,now,'PT').list.length,0);
  assert.equal(shortlist(data,budget(2499999,0,0),false,now).list.length,0);
  assert.equal(shortlist(data,budget(7000000,0,0),true,now).list.length,1);
  data.capturedAt=data.round.cutoff;
  assert.equal(shortlist(data,funds,false,data.round.cutoff).pick,null);
  assert.ok(shortlist(data,funds,false,data.round.cutoff-1).pick);
  assert.equal(shortlist(data,funds,true,data.round.cutoff).locked,false);
  assert.equal(shortlist(data,funds,false,data.capturedAt+86400001).pick,null);
});
test('óptimo frente a enumerar todos los onces y capitanes en 40 plantillas',()=>{
  let seed=321;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let run=0;run<40;run++){
    const squad=[...lineup,'DF','MC','PT','DL'].map((position,i)=>{
      const base=Math.floor(random()*15)-2;
      return {id:String(i),position,base,chance:1,supported:true,eligible:base>0&&random()>.3,extra:base*[2,1,.5][Math.floor(random()*3)]};
    });
    let optimum=-Infinity;
    function enumerate(index,picked){
      if(picked.length===11){
        const shape=roles.map(pos=>picked.filter(p=>p.position===pos).length);
        if(shape[0]===1&&shapes.has(shape.slice(1).join('-'))){
          const ordinary=picked.reduce((s,p)=>s+p.base,0);
          optimum=Math.max(optimum,ordinary,...picked.filter(p=>p.eligible).map(p=>ordinary+p.extra));
        }
        return;
      }
      if(squad.length-index+picked.length<11)return;
      enumerate(index+1,[...picked,squad[index]]);
      enumerate(index+1,picked);
    }
    enumerate(0,[]);
    const best=bestXI(squad,shapes);
    assert.equal(best.total,optimum);assert.equal(new Set(best.lineup).size,11);
    if(best.captain)assert.ok(best.lineup.includes(best.captain));
  }
});
test('invitados, perfiles ajenos y un selector sin credenciales no inician el director',()=>{
  const src=read('app.js');
  for(const [profile,viewer,token] of [[1,undefined,true],[2,1,true],[1,2,true],[1,1,false]]){
    let imports=0;
    vm.runInNewContext(src.slice(src.indexOf('let directorVisit=null;'),src.indexOf('function closePlayer()'))+';connectDirector('+profile+')',{
      window:{CubanLeagueViewer:{getChoice:()=>({participantId:viewer})},CUBAN_LEAGUE_SUPABASE:{url:'https://x.test'}},
      URL,localStorage:{getItem:()=>token},AbortController,
    },{importModuleDynamically:()=>{imports++;}});
    assert.equal(imports,0);
  }
  assert.ok(!read('sw.js').split('self.addEventListener')[0].includes('./director/'));
  assert.ok(!read('index.html').includes('director/'));
});
test('solo una identidad verificada con permiso de servidor abre el piloto',async()=>{
  for(const [user,data,error,expected] of [
    [null,true,null,false],[{id:'fixture'},false,null,false],[{id:'fixture'},true,{},false],
    [{id:'fixture'},true,null,true],[{id:'fixture'},'true',null,false]
  ]){
    let calls=0;
    const client={auth:{getUser:async()=>({data:{user}})},rpc:key=>{
      assert.equal(key,'is_league_admin');
      calls++;
      return {abortSignal:async()=>({data,error})};
    }};
    const visit=new AbortController();
    assert.equal(await authorized(client,visit.signal),expected);
    assert.equal(calls,user?1:0);
    visit.abort();
    assert.equal(await authorized(client,visit.signal),false);
  }
});
function browseClauses(el){
  const find=k=>el.querySelector('[data-mi='+k+']');
  assert.equal(find('within').checked,true);
  find('catalog').open=true;
  find('source').value='clause';
  find('source').dispatchEvent(new el.ownerDocument.defaultView.Event('change',{bubbles:true}));
  return ()=>find('players').querySelectorAll('.dd-row').length;
}
test('la vista no envía el saldo, se recalcula localmente y se borra al cerrar',async t=>{
  const dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'});
  const w=dom.window;
  t.after(()=>w.close());
  const input=fixture(),requests=[];
  t.mock.method(Date,'now',()=>now);
  const original=global.document;
  global.document=w.document;t.after(()=>{global.document=original;});
  t.mock.method(global,'fetch',async(url,options)=>{
    requests.push(url.href);
    assert.equal(options.body,undefined);assert.equal(options.method,undefined);
    return {ok:true,json:async()=>[]};
  });
  const el=w.document.querySelector('#panel'),visit=new w.AbortController();
  start(el,{visit,config:{url:'https://example.test',publishableKey:'test'},verify:async()=>true,
    market:{read:async()=>input.market},points:{readRows:async()=>input.rows,snapshot:()=>({model:input.model})},
    catalog:()=>input.catalog});
  await t.waitFor(()=>assert.equal(el.dataset.mode,'captains'),{timeout:5000});
  assert.equal(requests.length,4);
  assert.deepEqual([...el.querySelectorAll('.dd-tabs [data-view]')].map(b=>b.dataset.view),
    ['captains','team','transfers','clauses','challenge']);
  assert.equal(el.querySelector('[data-view=deals],[data-view=free]'),null);
  el.querySelector('[data-view=transfers]').click();
  const matches=browseClauses(el);
  const fill=(id,value)=>{
    const field=el.querySelector('[data-field='+id+']');
    field.value=value;field.dispatchEvent(new w.Event('input',{bubbles:true}));
  };
  fill('balance','-2,5');fill('income','5,5');fill('reserve','0,5');
  assert.equal(matches(),2);
  fill('reserve','0,500001');
  assert.equal(matches(),0);
  assert.equal(requests.length,4);
  assert.equal(w.localStorage.length+w.sessionStorage.length,0);
  visit.abort();assert.equal(el.innerHTML,'');
});

const {venueContext,balanceReading,captainAdvice,purchaseAdvice,matchup}=require('../director/advice.mjs');
function stadiums(){
  return {venueAt:new Date(now).toISOString(),venues:Object.fromEntries([
    'valencia','espanyol',...Array.from({length:18},(_,i)=>'team'+i)
  ].map(key=>[key,{home:[8,12,5],away:[8,5,12]}]))};
}
test('goles en el campo correcto, riesgo por posición y descarte de estadísticas dudosas',()=>{
  const data=stadiums(),context=venueContext(data,now);
  const player={club:'Valencia',team:'valencia',rival:'Espanyol',fixture:{home:true,opponent:'espanyol'},position:'DF'};
  assert.match(matchup(player,context),/Espanyol ha marcado 5 goles en 8 partidos fuera de casa/);
  player.position='PT';player.fixture.home=false;
  assert.match(matchup(player,context),/Espanyol ha marcado 12 goles en 8 partidos en casa/);
  player.position='DL';
  assert.match(matchup(player,context),/Espanyol ha encajado 5 goles en 8 partidos en casa/);
  assert.match(matchup(player,context),/Valencia ha marcado 5 goles en 8 partidos fuera/);
  player.position='MC';player.fixture.home=true;
  assert.match(matchup(player,context),/Espanyol ha encajado 12 goles en 8 partidos fuera/);
  assert.equal(matchup(player,null),'');
  assert.equal(venueContext(data,now+7*86400000),null);
  data.venues.valencia.home[2]++;
  assert.equal(venueContext(data,now),null);
  assert.equal(matchup(player,venueContext(data,now)),'');
});
test('compara extras con una alternativa real y explica quién sale y qué queda tras el cobro',()=>{
  const input=fixture();input.market.players[0].value=2200000;
  const result=analyze(prepare(input)),leader=result.xi.captain;
  const lines=captainAdvice(leader,result.captains[1],venueContext(stadiums(),now)).flat().join(' ');
  assert.ok(lines.includes(leader.name)&&lines.includes(result.captains[1].name));
  assert.match(lines,/×3/);assert.match(lines,/×2/);assert.match(lines,/90 %/);
  const funds=budget(-2000000,5000000,250000);
  const pick=shortlist(result,funds,false,now).pick;
  const words=purchaseAdvice(pick,funds,null).flat().join(' ');
  assert.ok(words.includes(pick.replaced.name));
  assert.match(words,/Esperaría a cobrar/);assert.match(words,/500.000 €/);assert.match(words,/250.000 €/);
});
test('solo una cifra entera verificada de la misma captura sirve de saldo, incluido el cero',()=>{
  const observedAt=new Date(now).toISOString();
  const data={status:'ok',marketAt:observedAt,observedAt,balance:0};
  assert.equal(balanceReading(data,now,now).value,0);
  for(const fields of [{status:'ambiguous'},{balance:null},{balance:'-1'},{balance:1.5},{balance:NaN},
    {observedAt:new Date(now+360000).toISOString()},{marketAt:new Date(now+1000).toISOString()}])
    assert.equal(balanceReading({...data,...fields},now,now),null);
  assert.equal(balanceReading(data,now,now+12*3600000),null);
  assert.equal(balanceReading(null,now,now),null);
});
test('el saldo automático admite simulaciones, evita contar un ingreso dos veces y se limpia al salir',async t=>{
  const dom=new JSDOM('<div id="panel"></div>',{url:'https://local.test/'});
  const w=dom.window;
  t.after(()=>w.close());
  const input=fixture(),original=global.document,visit=new w.AbortController();
  t.mock.method(Date,'now',()=>now);
  global.document=w.document;t.after(()=>{global.document=original;});
  t.mock.method(global,'fetch',async()=>({ok:true,json:async()=>[]}));
  let count=0,amount=-2687001;
  const readPrivate=async()=>{
    count++;
    if(amount==null)throw Error('offline');
    if(amount==='rounded')return {status:'rounded',balance:null,estimate:-2600000,unit:100000,
      observedAt:input.market.capturedAt,marketAt:input.market.capturedAt};
    return {status:'ok',observedAt:input.market.capturedAt,marketAt:input.market.capturedAt,balance:amount};
  };
  const el=w.document.querySelector('#panel'),find=sel=>el.querySelector(sel);
  const refresh=async()=>{
    const prior=find('[data-mi=cash]');
    find('[data-act=refresh]').click();
    await t.waitFor(()=>assert.ok(!prior.isConnected&&find('[data-mi=cash]')&&!find('[data-act=refresh]').disabled),
      {timeout:5000});
  };
  start(el,{visit,readPrivate,config:{url:'https://example.test',publishableKey:'test'},verify:async()=>true,
    market:{read:async()=>input.market},points:{readRows:async()=>input.rows,snapshot:()=>({model:input.model})},
    catalog:()=>input.catalog});
  await t.waitFor(()=>assert.equal(el.dataset.mode,'captains'),{timeout:5000});
  find('[data-view=transfers]').click();
  const balance=()=>find('[data-mi=cash]'),income=()=>find('[data-mi=income]');
  assert.equal(balance().value,'-2,687001');
  const set=(field,value)=>{field.value=value;field.dispatchEvent(new w.Event('input',{bubbles:true}));};
  set(balance(),'5');assert.equal(find('[data-act=auto]').hidden,false);
  find('[data-act=auto]').click();assert.equal(balance().value,'-2,687001');
  set(income(),'5,687001');assert.match(find('[data-text=net]').textContent,/3\.000\.000/);
  assert.equal(count,1);assert.equal(w.localStorage.length+w.sessionStorage.length,0);
  amount=3000000;
  await refresh();
  assert.equal(balance().value,'3');assert.equal(income().value,'0');
  amount='rounded';await refresh();
  assert.equal(balance().value,'-2,6');assert.match(find('[data-text=reading]').textContent,/aproximado/);
  const matches=browseClauses(el);
  set(income(),'5,1');assert.equal(matches(),0);
  assert.match(find('[data-text=net]').textContent,/2\.400\.000/);
  set(balance(),'-2,6');assert.equal(matches(),2);
  find('[data-act=auto]').click();
  assert.equal(matches(),0);
  amount=null;await refresh();
  assert.equal(balance().value,'');assert.match(find('[data-text=reading]').textContent,/Sin saldo verificado/);
  assert.equal(count,4);
  visit.abort();assert.equal(el.textContent,'');
});

const {pitch,replacement}=require('../director/pitch.mjs');
const {num}=require('../director/advice.mjs');

test('el campo respeta las posiciones del XI óptimo y suma el extra de un solo capitán',()=>{
  for(const [df,mc,dl] of [[5,4,1],[4,4,2],[3,5,2],[3,3,4],[3,6,1],[4,6,0],[5,5,0]]){
    const own=roles.flatMap((position,i)=>Array.from({length:[1,df,mc,dl][i]+1},(_,j)=>({
      position,id:position+j,name:position+j,club:'Club',supported:true,chance:.8,base:4-j/4,probability:80,
      eligible:position==='DF'&&j===1,extra:7.5,mult:3
    })));
    const formation=[df,mc,dl].join('-');
    const xi=bestXI(own,new Map([[formation,[1,df,mc,dl]]]));
    const order=xi.lineup.slice();
    const dom=JSDOM.fragment(pitch({xi,own},{escape:String,portrait:()=>'',state:()=>''}));
    const starters=[...dom.querySelectorAll('.dd-starter')];
    assert.equal(starters.length,11);
    assert.equal(new Set(starters.map(n=>n.dataset.starter)).size,11);
    assert.equal(dom.querySelectorAll('.dd-armband').length,1);
    assert.equal(dom.querySelector('.dd-xi-head b').textContent,formation);
    assert.equal(dom.querySelector('.dd-xi-head div:last-child b').textContent,num(xi.total));
    for(const n of starters){
      const p=own[n.dataset.starter];
      assert.ok(xi.lineup.includes(p));
      assert.equal(n.closest('.dd-line').dataset.position,p.position);
      assert.equal(n.classList.contains('dd-skipper'),p===xi.captain);
      assert.equal(n.querySelector('.dd-estimate').firstChild.nodeValue,num(p.base+(xi.captain===p?p.extra:0)));
    }
    assert.deepEqual(xi.lineup,order);
  }
});

test('plan B recalcula el sistema y el capitán cuando falta un titular',()=>{
  const input=fixture();
  input.market.players[1].value=2200000;
  input.rows.push({participant_name:'Ernesto',matchday:13,lineup:['PT','DF','DF','DF','MC','MC','MC','MC','MC','DL','DL'].map(position=>({position}))});
  input.market.players[13].ownerId='4776132';
  input.round.clubs.get('valencia').odds.set('p14',70);
  const result=analyze(prepare(input));
  assert.equal(result.xi.captain.id,'2');
  const advice=replacement(result,result.xi.captain);
  assert.match(advice,/Jugador 13/);
  assert.match(advice,/3‑5‑2/);
  assert.match(advice,/brazalete pasaría/);
  assert.match(replacement(result,result.own[0]),/no puedo completar/);
  assert.equal(result.xi.captain.id,'2');
});

test('Mi once abre y cierra la ficha, mantiene el banquillo aparte y no pide datos nuevos',async t=>{
  const dom=new JSDOM('<div id="panel"></div>',{url:'https://example.test'});
  const w=dom.window,original=global.document;
  global.document=w.document;
  t.after(()=>{global.document=original;w.close();});
  t.mock.method(Date,'now',()=>now);
  const input=fixture(),visit=new w.AbortController(),el=w.document.querySelector('#panel');
  const find=s=>el.querySelector(s);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  const fore=[];
  for(const [team,fixture] of input.round.clubs)fore.push({
    season:'2026-27',status:'published',matchday:17,team,
    home:fixture.home?team:fixture.opponent,away:fixture.home?fixture.opponent:team,
    kickoff_at:'2026-12-19T13:00Z',players:input.catalog.players.slice(0,11).map(p=>({id:p.id,probability:90})),
    candidates:input.catalog.players.slice(11).map(p=>({id:p.id,probability:70}))
  });
  let calls=0;
  t.mock.method(global,'fetch',async url=>{calls++;return {ok:true,json:async()=>url.pathname.endsWith('forecast_season_public')?fore:[]};});
  input.market.players[1].name='<script>alert(1)</script>';
  input.market.players[1].value=3500000;
  input.market.players[13].ownerId='4776132';
  input.catalog.players[1].crest='javascript:alert(1)';
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  start(el,{visit,config:{url:'https://example.test',publishableKey:'test'},verify:async()=>true,
    market:{read:async()=>input.market},points:{readRows:async()=>input.rows,snapshot:()=>({model:input.model})},
    catalog:()=>input.catalog});
  await settle();
  find('[data-view=team]').click();
  assert.equal(el.querySelectorAll('.dd-starter').length,11);
  assert.equal(el.querySelectorAll('.dd-row').length,1);
  assert.equal(find('.dd-pitch script'),null);
  assert.equal(find('.dd-badge'),null);
  const leader=find('.dd-skipper');
  leader.click();
  assert.equal(find('.dd-report').open,true);
  assert.equal(find('.dd-report script'),null);
  assert.equal(find('#dd-report-title').textContent,input.market.players[1].name);
  const escape=new w.KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape'});
  find('[data-act=close-report]').dispatchEvent(escape);
  assert.equal(escape.defaultPrevented,true);
  assert.equal(find('.dd-report').open,false);
  find('[data-field=player]').value='3';
  find('[data-field=value]').value='3,5';
  find('[data-act=apply]').click();
  assert.ok(find('[data-text=scenario]').textContent.includes('Jugador 2'));
  assert.equal(el.querySelectorAll('.dd-armband').length,1);
  assert.equal(calls,4);
  input.market.players[0].ownerId='2';
  find('[data-act=refresh]').click();await settle();
  assert.equal(find('.dd-pitch'),null);
  assert.match(el.textContent,/Faltan datos para completar/);
  visit.abort();assert.equal(el.innerHTML,'');
});
