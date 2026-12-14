'use strict';
const {ORIGIN,DEFAULTS}=require('./core.cjs');
const {readStandings}=require('./standings.cjs');
const ownerId='4776132';

// Evaluated in the rendered UI only. Return no raw text, URL, cookie or HTML.
function accountDocument({origin,league,owner,roster}){
  const visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible'&&!e.closest('[hidden],[aria-hidden=true]');
  const links=[...document.querySelectorAll('a.active[href*="action/change?id_community="]')].map(a=>new URL(a.href));
  if(location.origin!==origin||!/^\/(?:feed|team|lineup|squad|market)\/?$/.test(location.pathname)||
    !links.length||links.some(u=>u.origin!==origin||u.pathname!=='/action/change'||u.searchParams.get('id_community')!==league))
    return {status:'unverified_league'};
  const paths=new Set(),self=new Set(),players=new Set();
  const personal='header, #header, .topbar, .top-bar, .navbar, .menu-user, .user-menu, .my-profile, .menu-profile, .header-user, [data-current-user], .user.me, .user.self';
  const exclude='.feed-cards,.player,.player-list,.card-transfer,.offer,.bid,.auction,.ranking,.advertisement,.comments,#popup-content';
  for(const a of document.querySelectorAll('a[href]')){
    if(!visible(a))continue;
    let u;
    try{u=new URL(a.href);}catch{continue;}
    if(u.origin!==origin||u.hash||u.search||u.username||u.password)continue;
    if(/^\/(team|lineup|squad|market)\/?$/.test(u.pathname))paths.add(u.pathname);
    const id=u.pathname.match(/^\/users\/(\d+)\/?$/)?.[1];
    if(id&&a.closest(personal)&&!a.closest(exclude))self.add(id);
    const player=u.pathname.match(/^\/players\/(\d+)(?:\/|$)/)?.[1];
    if(player&&/^\/(team|lineup|squad)\/?$/.test(location.pathname)&&!a.closest('.feed-cards,.market,.suggestions'))players.add(player);
  }
  if(self.size&&(self.size!==1||!self.has(owner)))return {status:'different_owner'};
  const verified=self.has(owner)||(players.size>=9&&[...players].every(id=>roster.includes(id)));
  const labels=/^(?:(?:mi |tu )?saldo(?: actual| disponible)?|dinero disponible|presupuesto disponible|balance actual)\s*:?\s*/i;
  const number=/^(?:€\s*)?([+\-−]?)\s*(?:€\s*)?(0|[1-9]\d{0,9}|[1-9]\d{0,2}(?:\.\d{3}){1,3})\s*€?$/;
  const amounts=new Set();
  // Fixed counters only. A failed reading must never export free text, classes,
  // screenshots, account identifiers or an amount through diagnostics.
  const hints={teamLink:[...paths].some(p=>!p.includes('market')),marketLink:[...paths].some(p=>p.includes('market')),
    rosterMatches:[...players].filter(id=>roster.includes(id)).length,profile:self.has(owner),
    balanceField:false,amountLabel:false,currencyControl:false};
  const scopes=personal+', .balance, #balance, .saldo, #saldo, .user-balance, .market-balance, .team-balance, .market-header, .team-header, .budget, .account-summary, .market-summary, .market-info, .team-info, .btn-balance, .balance-value, .header-balance, .btn-money, .header-money, .menu-balance, [aria-label*="saldo" i], [title*="saldo" i]';
  const exact='.balance, #balance, .saldo, #saldo, .user-balance, .market-balance, .team-balance, .btn-balance, .balance-value, .header-balance, .menu-balance';
  const nodes=new Set();
  for(const root of document.querySelectorAll(scopes)){
    if(root.closest(exclude)||!visible(root))continue;
    nodes.add(root);
    for(const el of root.querySelectorAll('div,li,span,b,strong,p,small,a,button,dt,dd,label'))nodes.add(el);
  }
  for(const el of nodes){
    if(el.closest(exclude)||!visible(el))continue;
    const text=(el.innerText||'').replace(/\s+/gu,' ').trim();
    const titled=[el.title,el.getAttribute('aria-label')].some(v=>v&&v.replace(labels,'')==='');
    const field=el.matches(exact);
    const currency=el.closest(personal)&&el.matches('button,.btn,.money,.btn-money,.header-money')&&
      (text.includes('€')||!!el.querySelector('.icon-euro, .fa-euro-sign, .fa-eur'));
    hints.balanceField||=field;
    hints.amountLabel||=labels.test(text)||titled;
    hints.currencyControl||=!!currency;
    if(!labels.test(text)&&!titled&&!field&&!currency)continue;
    const predecessor=el.previousElementSibling?.innerText?.trim()||'';
    const prefix=el.parentElement?.firstChild?.nodeType===3?el.parentElement.firstChild.textContent:'';
    if(el.closest('.credits,.max-bid,.estimated,.forecast,.projected,.team-value,.bid-limit,.transactions')||
       /(?:estimado|previsto|proyectado|futuro|puja|créditos|valor del equipo|límite)/i.test(
         [el.title,el.getAttribute('aria-label'),prefix,predecessor.length<32?predecessor:''].join(' '))&&!labels.test(text)&&!titled)continue;
    if((text.match(/€/g)||[]).length>1)continue;
    const m=text.replace(labels,'').match(number);
    if(!m)continue;
    const value=Number(m[2].replaceAll('.',''));
    if(value>9999999999)continue;
    amounts.add(value&&['-','−'].includes(m[1])?-value:value);
  }
  return {verified,hints,paths:[...paths],status:amounts.size>1?'ambiguous':amounts.size===1?'found':'not_found',
    ...(amounts.size===1?{balance:[...amounts][0]}:{})};
}

async function readBalance(feed,current){
  if(current.leagueId!==DEFAULTS.leagueId||current.season!==DEFAULTS.season||
    !current.managers.some(m=>m.id===ownerId&&m.name==='Ernesto'))return {status:'unverified_owner'};
  const args={origin:ORIGIN,league:current.leagueId,owner:ownerId,
    roster:current.players.filter(p=>p.ownerId===ownerId).map(p=>p.playerId)};
  let page,verified=false;
  const checks=[];
  const failed=status=>({status,checks});
  const amounts=new Set();
  async function sample(tab){
    const a=await tab.evaluate(accountDocument,args);
    if(a.hints)checks.push(a.hints);
    if(!a.paths||a.status==='ambiguous')return {error:a.status};
    await tab.waitForTimeout(550);
    const b=await tab.evaluate(accountDocument,args);
    if(!b.paths||a.verified!==b.verified||a.balance!==b.balance||a.status!==b.status)return {error:'unstable'};
    verified||=a.verified;
    if(a.status==='found')amounts.add(a.balance);
    if(amounts.size>1)return {error:'ambiguous'};
    return a;
  }
  try{
    const first=await sample(feed);
    if(first.error)return failed(first.error);
    // Only fixed destinations offered by this account. Never follow arbitrary links.
    const team=first.paths.find(s=>/^\/(team|squad|lineup)\/?$/.test(s));
    const market=first.paths.find(s=>/^\/market\/?$/.test(s));
    for(const path of [team,market]){
      if(!path||verified&&amounts.size)continue;
      page??=await feed.context().newPage();
      await page.goto(ORIGIN+path,{waitUntil:'domcontentloaded',timeout:8000});
      if(page.url()!==ORIGIN+path)return {status:'unverified_league'};
      await page.waitForTimeout(1100);
      const next=await sample(page);
      if(next.error)return failed(next.error);
    }
    if(!verified)return failed('unverified_owner');
    if(!amounts.size)return failed('not_found');
    return {status:'ok',balance:[...amounts][0]};
  }catch{return failed('unavailable');}
  finally{if(page)await page.close().catch(()=>{});}
}

async function directorContext(browser,feed,current){
  const [account,venues]=await Promise.all([readBalance(feed,current),readStandings(browser)]);
  return {...account,league:current.leagueId,season:current.season,owner:ownerId,venues};
}
module.exports={accountDocument,readBalance,directorContext};
