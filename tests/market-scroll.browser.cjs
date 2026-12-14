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
          document.querySelector('.feed-cards').append(card); marker.remove();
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
      return r.fulfill({contentType:'text/html',body:url===ORIGIN+'/team'?league+club:'<main></main>'});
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
