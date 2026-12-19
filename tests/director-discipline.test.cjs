'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const {parseWarnings}=require('../scripts/director-suspensions.cjs');
const {archive,successors}=require('../scripts/discipline-source.cjs');
const {verified,forMatchday}=require('../director/suspensions.mjs');
const {disciplineFor,statusIcons,disciplineAdvice}=require('../director/discipline.mjs');
const seed=require('../director/suspensions-seed.mjs').default;
const raw=require('../catalog/players.json');
const page='<title>LaLiga 2026/27</title><h1>Apercibidos - Jornada 17</h1>'+
 '<link rel="canonical" href="https://www.futbolfantasy.com/laliga/apercibidos">'+
 '<div class="lesionados_subwrapper"><section class="apercibidos"><header><a href="/laliga/equipos/barcelona">FC Barcelona</a></header>'+
 '<div class="elemento sancionado"><a class="jugador" href="/jugadores/lamine-yamal">Lamine Yamal</a><span class="cicloA">2º ciclo</span>'+
 [23,14,9,6].map(j=>'<span class="jornadaT">J'+j+'</span>').join('')+'</div></section></div>';
test('Ciclos completos, partidos adelantados, identidad y jornada exactas',()=>{
 const [row]=parseWarnings(page,17);
 assert.deepEqual(row.days,[6,9,14,23]);assert.equal(row.cycle,2);assert.equal(row.player_id,'l-yamal');
 assert.throws(()=>parseWarnings(page,18),/wrong_warning_round/);
 assert.throws(()=>parseWarnings(page.replace('J23','J6'),17),/invalid_cycle/);
 assert.throws(()=>parseWarnings(page.replace('equipos/barcelona','equipos/malaga'),17),/warning_identity/);
 assert.throws(()=>parseWarnings(page.replace('class="jugador"','class="otro"'),17),/incomplete_warnings/);
 const s=successors([{day:17,games:[['a','b','2027-01-05']]},{day:19,games:[['c','a','2027-01-06']]},{day:18,games:[['a','d','2027-01-08']]}],17);
 assert.deepEqual(s.a.map(x=>x.day),[19,18]);
});
test('J17 · listas independientes, sin sustitución entre jornadas ni por equipo',async t=>{
 const now=Date.parse(seed.at)+5000;t.mock.method(Date,'now',()=>now);
 assert.ok(verified(seed));assert.equal(seed.rows.length,10);assert.equal(seed.warnings.length,35);
 const all=seed.rows.concat(seed.warnings);
 for(const x of all)assert.ok(raw.players.some(p=>p.id===x.player_id&&p.club_id===x.team));
 assert.equal(verified({...seed,warnings:seed.warnings.concat(seed.warnings)}),false);
 assert.equal(verified({...seed,warnings:[{...seed.warnings[0],matchday:18}]}),false);
 const prev={...seed,at:new Date(now-500).toISOString(),warnings:seed.warnings.slice(0,3)};
 const current=archive(prev,{season:seed.season,day:18,at:new Date(now).toISOString(),rows:[],unmatched:[],warnings:[],warningsAt:seed.at});
 t.mock.method(global,'fetch',async()=>({ok:true,json:async()=>current}));
 assert.equal((await forMatchday(17)).warnings.length,3);
 assert.equal(await forMatchday(19),null);assert.equal((await forMatchday(18)).warnings.length,0);
});
test('Director · cruz, amarilla, acumulación y roja se distinguen sin cambiar los puntos',()=>{
 const p=(team,id,status)=>({person:{id},team,status,base:7,id,position:'MC',name:id,chance:.8});
 const players=[p('malaga','d-larrubia'),p('alaves','a-sivera','suspended'),p('malaga','c-puga','suspended'),p('rayo-vallecano','f-lejeune','injured'),p('getafe','d-larrubia')];
 const base={players,round:{day:17}};
 disciplineFor(base,seed);
 assert.match(statusIcons(players[0]),/cl-four/);assert.equal(players[0].base,7);
 assert.match(statusIcons(players[1]),/cl-red/);assert.match(statusIcons(players[2]),/cl-five/);
 assert.match(statusIcons(players[3]),/cl-cross/);assert.equal(statusIcons(players[4]),'');
 assert.match(disciplineAdvice({...base,own:players.slice(0,1),xi:{lineup:[players[0]]}},seed,String),/Sin relevo/);
 base.round.day=18;disciplineFor(base,seed);assert.equal(statusIcons(players[0]),'');
});
test('Disciplina · filtros de los veinte clubes y plantilla aislada para cada uno de los 19 perfiles',async t=>{
 const dom=new JSDOM('<section></section>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());const win=dom.window,doc=win.document;
 win.eval(fs.readFileSync(require.resolve('../discipline.js'),'utf8'));
 const catalog={playersById:new Map(raw.players.map(p=>[p.id,{misterId:p.mister_id,displayName:p.display_name}]))};
 const ids=seed.warnings.slice(0,19).map(r=>catalog.playersById.get(r.player_id).misterId);
 let selected=1;
 win.CubanLeagueViewer={getChoice:()=>({participantId:selected})};
 win.CubanLeagueMarket={read:async()=>({managers:ids.map((id,i)=>({id,participantId:i+1})),players:ids.map(id=>({id,ownerId:id}))})};
 win.CubanForecastPitch={portrait:()=>doc.createElement('span')};
 const host=doc.querySelector('section');host.className='cl-discipline';
 for(const team of raw.clubs){
   await win.CubanDiscipline.mount(host,host,{team:team.id,matchday:17},catalog,false,async()=>seed);
   assert.equal(host.querySelectorAll('li').length,seed.rows.concat(seed.warnings).filter(p=>p.team===team.id).length);
 }
 host.querySelector('[data-filter=all]').click();assert.equal(host.querySelectorAll('li').length,45);
 for(selected=1;selected<=19;selected++){
   host.querySelector('[data-filter=mine]').click();await new Promise(resolve=>setImmediate(resolve));
   assert.equal(host.querySelectorAll('li').length,1);
   assert.equal(host.querySelector('.cl-info b').textContent,catalog.playersById.get(seed.warnings[selected-1].player_id).displayName);
   win.dispatchEvent(new win.Event('cuban-viewer-change'));
   assert.equal(host.querySelector('[data-filter=club]').getAttribute('aria-pressed'),'true');
 }
});

const collector=require('../scripts/director-suspensions.cjs');
const card=(slug,name)=>'<div class="elemento sancionado"><a class="jugador" href="/jugadores/'+slug+'">'+name+'</a><span class="sancion">Roja directa</span></div>';
function banPage(cards,team='osasuna'){
 return '<title>LaLiga 2026/27</title><h1>Sancionados - Jornada 18</h1><span class="availability-header__date"></span>'+
  '<link rel="canonical" href="https://www.futbolfantasy.com/laliga/sancionados/18">'+
  '<div class="lesionados_subwrapper"><section class="sancionados"><header><a href="/laliga/equipos/'+team+'">Club</a></header>'+cards+'</section></div>';
}
test('J18 · perfil verificado, variantes de Boyomo y conflicto entre nombre, perfil o club',()=>{
 const html=banPage(card('boyomo','Boyomo'));
 for(const name of ['Boyomo','F. Boyomo','Flavien Boyomo']){
   assert.equal(collector.parse(banPage(card('boyomo',name)),18).rows[0].player_id,'f-boyomo');
 }
 const yellow=page.replace('Jornada 17','Jornada 18').replace('equipos/barcelona','equipos/osasuna')
   .replace('lamine-yamal','boyomo').replace('Lamine Yamal','Boyomo');
 assert.equal(parseWarnings(yellow,18)[0].player_id,'f-boyomo');
 assert.throws(()=>collector.parse(html.replace('equipos/osasuna','equipos/getafe'),18),/no_matching_ids/);
 assert.throws(()=>collector.parse(html.replace('Boyomo','A. Catena'),18),/no_matching_ids/);
 assert.throws(()=>collector.parse(html.replace('class="jugador"','class="otro"'),18),/incomplete_page/);
 assert.throws(()=>collector.parse(banPage(card('boyomo','Boyomo').repeat(2)),18),/duplicate_player/);
});
test('J18 · un pendiente por lista, aislamiento, historial y recuperación sin reintentos',async t=>{
 const saved=process.env.GITHUB_RUN_ID;
 t.after(()=>{if(saved===undefined)delete process.env.GITHUB_RUN_ID;else process.env.GITHUB_RUN_ID=saved});
 process.env.GITHUB_RUN_ID='101';
 let previous=seed,reds=card('boyomo','Boyomo')+card('dudoso','Dudoso'),yellow=page.replace('Jornada 17','Jornada 18');
 const extra=yellow.match(/<div class="elemento sancionado">.*?<\/div>/)[0].replace('lamine-yamal','por-verificar').replace('Lamine Yamal','Por verificar');
 yellow=yellow.replace('</section>',extra+'</section>');
 let calls=0;
 const kickoff='2027-01-02T13:00:00Z';
 t.mock.method(Date,'now',()=>Date.parse('2026-12-19T22:08Z'));
 t.mock.method(global,'fetch',async url=>{
   if(url.includes('/director_league_sports'))return Response.json([{calendar:[{day:18,kickoff}]}]);
   if(url.endsWith('/sancionados/18')){calls++;return new Response(banPage(reds))}
   if(url.endsWith('/apercibidos'))return new Response(yellow);
   if(url.endsWith('/suspensions.json'))return Response.json(previous);
   return new Response('',{status:404});
 });
 const first=await collector.collect();
 assert.equal(calls,1);assert.equal(first.status,'partial');assert.equal(first.runId,'101');
 assert.deepEqual(first.rows.map(r=>r.player_id),['f-boyomo']);
 assert.deepEqual(first.warnings.map(r=>r.player_id),['l-yamal']);
 assert.deepEqual(first.unmatched,['osasuna/dudoso']);
 assert.deepEqual(first.warningsUnmatched,['fc-barcelona/por-verificar']);
 assert.equal(first.pendingNames['osasuna/dudoso'],'Dudoso');
 assert.ok(first.history[17]);assert.ok(verified(first,Date.parse(first.at)));
 assert.match(disciplineAdvice({own:[]},first,String),/Lista parcial/);
 const dom=new JSDOM('<section></section>',{runScripts:'outside-only'});t.after(()=>dom.window.close());
 dom.window.eval(fs.readFileSync(require.resolve('../discipline.js'),'utf8'));
 dom.window.CubanForecastPitch={portrait:()=>dom.window.document.createElement("span")};
 const host=dom.window.document.querySelector('section');
 await dom.window.CubanDiscipline.mount(host,host,{team:'fc-barcelona',matchday:18},{playersById:new Map()},true,async()=>first);
 assert.match(host.textContent,/Lista parcial/);assert.doesNotMatch(host.textContent,/Sin apercibidos/);
 previous=first;process.env.GITHUB_RUN_ID='102';
 reds=card('dudoso','Dudoso');yellow=yellow.replace(extra,'');
 const onlyWarnings=await collector.collect();
 assert.equal(onlyWarnings.rows.length,0);assert.equal(onlyWarnings.warnings.length,1);
 assert.equal(onlyWarnings.status,'partial');
 previous=onlyWarnings;process.env.GITHUB_RUN_ID='103';reds=card('boyomo','Boyomo');
 const full=await collector.collect();
 assert.equal(full.status,'complete');assert.deepEqual(full.partialRuns.map(r=>r.id),['102','101']);
 assert.deepEqual(full.unmatched,[]);assert.deepEqual(full.warningsUnmatched,[]);assert.deepEqual(full.pendingNames,{});
 assert.equal(calls,3);
 previous=seed;yellow='';reds=card('dudoso','Dudoso');
 await assert.rejects(collector.collect(),/no_matching_ids/);
 reds=card('boyomo','Boyomo');
 const pending=await collector.collect();
 assert.equal(pending.warnings,undefined);assert.ok(pending.warningsPending);assert.equal(pending.status,'partial');
});
