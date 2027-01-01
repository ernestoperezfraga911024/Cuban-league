'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const readerRequire = require('node:module').createRequire(require('node:path').resolve(__dirname, '../scripts/mister-market/package.json'));
const { chromium } = readerRequire('playwright');
const { advanceFeed, paginateHistory } = require('../scripts/mister-market/history.cjs');
const { waitStable } = require('../scripts/mister-market/collector.cjs');
const { readFeedDocument } = require('../scripts/mister-market/dom.cjs');

test('historial avanza hasta el final aunque la última tarjeta exceda la pantalla', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    // Local fixture only: no sign-in, network requests or production data.
    await page.setContent(`<style>body{margin:0}.card{height:40px}.card:last-child{height:6000px}.loading-more{height:50px}</style>
      <div class="feed-cards">${Array.from({ length: 15 }, (_, i) => `<div class="card card-transfer" id="feed-${i}"></div>`).join('')}</div>
      <div class="loading-more">Cargando</div>
      <script>addEventListener('scroll', () => {
        const marker = document.querySelector('.loading-more');
        if (marker && scrollY + innerHeight >= document.documentElement.scrollHeight - 20) {
          const card = document.createElement('div'); card.id = 'feed-15'; card.className = 'card card-transfer';
          document.querySelector('.feed-cards').append(document.getElementById('feed-14').cloneNode(true), card); marker.remove();
        }
      });</script>`);
    const read = () => page.evaluate(readFeedDocument), initial = await read();
    // Reproduce the previous trigger: it exposes the middle of the tall card,
    // but does not reach the bottom and therefore cannot load the next page.
    await page.locator('.feed-cards .card[id]').last().scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal((await read()).cardIds.length, 15);
    assert.equal(await page.evaluate(() => scrollY + innerHeight < document.documentElement.scrollHeight - 20), true);
    const full = await paginateHistory(initial, { read, next: () => advanceFeed(page),
      wait: (read, accept) => waitStable(read, accept, { timeout: 3000, stableFor: 100, interval: 20 }) });
    assert.equal(full.cardIds.length, 16);
    assert.equal(full.ignoredFeedCards, 1);
    assert.deepEqual(full.cardIds.slice(0, 15), initial.cardIds);
    assert.equal(full.hasMore, false); assert.equal(full.endObserved, true);
    assert.equal(full.pages, 2);
  } finally { await browser.close(); }
});

test('saldo en la interfaz privada, con liga, perfil, signo y dos lecturas estables',async()=>{
  const {readBalance}=require('../scripts/mister-market/director.cjs');
  const {ORIGIN}=require('../scripts/mister-market/core.cjs');
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext(),page=await context.newPage(),calls=[];
    const current={season:'2026-27',leagueId:'649733',managers:[{id:'4776132',name:'Ernesto'}],
      players:Array.from({length:11},(_,i)=>({playerId:String(i+1),ownerId:'4776132'}))};
    const league='<a class="active" href="/action/change?id_community=649733">Liga</a>';
    const user='<a class="user" href="/users/4776132">Mi cuenta</a>';
    const club=current.players.map(p=>'<a class="player" href="/players/'+p.playerId+'">Ficha</a>').join('');
    const example='<div class="feed-cards"><div class="balance">99.999.999</div></div>';
    await page.context().route('**/*',r=>{
      const url=r.request().url();calls.push(url);
      return r.fulfill({contentType:'text/html; charset=utf-8',body:url===ORIGIN+'/team'?league+club:'<main></main>'});
    });
    await page.goto(ORIGIN+'/feed');
    const capture=async(content,viewer=user)=>{
      await page.setContent(league+'<header>'+viewer+content+'</header>'+example);
      return readBalance(page,current);
    };
    for(const [html,balance] of [['<div>Saldo actual <b>− 1.234.567 €</b></div>',-1234567],
      ['<div class="balance">€ +2.032.100</div>',2032100],['<button aria-label="Saldo">0 €</button>',0]]){
      assert.deepEqual(await capture(html),{status:'ok',balance});
    }
    for(const content of ['<div class="balance">2,5 M</div><p>Créditos 500</p>',
      '<div>Saldo estimado <span class="balance">€ 5.333.000</span></div>',
      '<div class="balance" hidden>2000000</div><div>Valor del equipo 800.900</div>',
      '<div class="bid"><div>Saldo 2.000</div></div><button title="Puja máxima">€ 7.000.000</button>']){
      const read=await capture(content);assert.equal(read.status,'not_found');assert.ok(!('balance' in read));
    }
    assert.equal((await capture('<div>Saldo 40</div><div>Saldo 50</div>')).status,'ambiguous');
    assert.equal((await capture('<div>Saldo 50</div>','<a href="/users/22">Mi cuenta</a>')).status,'different_owner');
    const unknown=await capture('<div>Saldo -7654321</div>','<a href="https://example.invalid/team">Equipo</a>');
    assert.equal(unknown.status,'unverified_owner');assert.ok(!JSON.stringify(unknown).includes('7654321'));
    assert.deepEqual(await capture('<div>Saldo -30</div>','<a href="/team">Equipo</a>'),{status:'ok',balance:-30});
    assert.deepEqual(calls,[ORIGIN+'/feed',ORIGIN+'/team']);
    await page.setContent(league.replace('649733','999999')+'<header>'+user+'<div>Saldo 400</div></header>');
    assert.equal((await readBalance(page,current)).status,'unverified_league');
    await page.setContent(league+'<header>'+user+'<div id="v">Saldo 99</div></header>');
    await page.evaluate(()=>setTimeout(()=>document.querySelector('#v').textContent='Saldo 100',210));
    assert.equal((await readBalance(page,current)).status,'unstable');
  }finally{await browser.close();}
});

test('el detalle de euros admite el importe completo sin tocar créditos, compras ni pujas',async()=>{
  const {readBalance}=require('../scripts/mister-market/director.cjs');
  const {ORIGIN}=require('../scripts/mister-market/core.cjs');
  const browser=await chromium.launch({headless:true});
  try{
    const context=await browser.newContext(),feed=await context.newPage();
    const current={leagueId:'649733',season:'2026-27',managers:[{id:'4776132',name:'Ernesto'}],
      players:Array.from({length:14},(_,i)=>({playerId:String(i+1),ownerId:'4776132'}))};
    const league='<a class="active" href="/action/change?id_community=649733">Liga</a><a href="/team">Equipo</a>';
    const club=current.players.map(p=>'<a href="/players/'+p.playerId+'">Ficha</a>').join('');
    const events=[];
    let field='<button class="balance" onclick="console.log(1);document.querySelector(\'#popup-content\').hidden=false">−2,6 M</button>';
    context.on('console',m=>events.push(m.text()));
    await context.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:league+(r.request().url()===ORIGIN+'/team'?
      club+field+'<button class="credits" onclick="console.log(2)">Tienda</button>'+
      '<div hidden id="popup-content"><div>Saldo actual <b>€ −2 612 010</b></div><div>Puja máxima 7.000.000</div></div>':'')}));
    await feed.goto(ORIGIN+'/feed');
    assert.deepEqual(await readBalance(feed,current),{status:'ok',balance:-2612010});
    assert.deepEqual(events,['1']);
    field='<div class="balance"><button class="money">−1.234.567</button><button class="credits">500</button></div>';
    assert.deepEqual(await readBalance(feed,current),{status:'ok',balance:-1234567});
    field='<button class="balance"><i></i>−2,60 M</button>';
    assert.deepEqual(await readBalance(feed,current),{status:'rounded',estimate:-2600000,unit:10000});
    field='<button class="balance"><i></i>7,5K</button>';
    assert.deepEqual(await readBalance(feed,current),{status:'rounded',estimate:7500,unit:100});
    field='<button class="balance"><i></i>2,6M</button><button class="balance">4,5M</button>';
    assert.equal((await readBalance(feed,current)).status,'ambiguous');
    field='<form><button class="balance" onclick="console.log(2)">Comprar créditos</button></form>';
    const failed=await readBalance(feed,current);
    assert.equal(failed.status,'not_found');
    assert.deepEqual(events,['1']);
    assert.ok(!JSON.stringify(failed).includes('Comprar'));
    assert.equal(context.pages().length,1);
  }finally{await browser.close();}
});

test('inspección deportiva acotada al perfil y liga sin saldo, pujas o movimientos',async()=>{
 const {pointLayout}=require('../scripts/mister-market/points.cjs');
 const browser=await require('../scripts/mister-market/node_modules/playwright').chromium.launch({headless:true});
 try{
  const p=await browser.newPage();
  await p.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main><a class="active" href="/action/change?id_community=649733">Liga</a><button class="balance">1234567</button><div class="section-title">Historial de puntos</div><ul><li>J1</li><li>-2</li></ul><div class="section-title">Últimos movimientos</div><div>PRIVATE</div></main>'}));
  await p.goto('https://mister.mundodeportivo.com/players/42/a');
  const opts={id:'42',league:'649733'};
  const result=await p.evaluate(pointLayout,opts);
  assert.match(JSON.stringify(result),/J1/);assert.match(JSON.stringify(result),/-2/);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|1234567/);
  assert.equal(await p.evaluate(pointLayout,{...opts,id:'11'}),null);
  assert.equal(await p.evaluate(pointLayout,{...opts,league:'11'}),null);
 }finally{await browser.close();}
});

test('Mister separa cero, negativo, sin dato y futuro con identidad y jornada únicas',async()=>{
 const {scorecard}=require('../scripts/mister-market/scorecard.cjs');
 const browser=await chromium.launch({headless:true});
 try{
  const p=await browser.newPage(), league='649733',id='42';
  const day=(d,score,klass='gw-played')=>'<div class="gw btn btn-player-gw '+klass+'">'+
   (score===null?'':'<div class="bar bg--poor"><div class="bg--poor">'+score+'</div><div class="events"></div></div>')+
   '<div class="rival"><img class="team-logo" src="/teams/14.png"><svg class="red"><use href="#out"></use></svg></div><div class="title">J'+d+'</div></div>';
  await p.route('**/*',route=>route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:'<main><a class="active" href="/action/change?id_community=649733">Liga</a><div class="sw-profile"><div class="section-title">Puntos</div><div class="player-points">'+day(1,'0')+day(2,'-2')+day(3,null)+day(4,8,'gw-next')+'</div><div class="section-title">Historial de puntos</div></div></main>'}):route.abort());
  await p.goto('https://mister.mundodeportivo.com/players/42/foo');
  const out=await p.evaluate(scorecard,{league,id});
  assert.deepEqual(out.rows.map(r=>r[1]),[0,-2,null,null]);assert.equal(out.rows[2][4],'red:out');
  assert.equal(await p.evaluate(scorecard,{league,id:'4'}),null);
  await p.evaluate(()=>document.querySelector('.title').textContent='J2');
  assert.equal(await p.evaluate(scorecard,{league,id}),null);
 }finally{await browser.close();}
});
