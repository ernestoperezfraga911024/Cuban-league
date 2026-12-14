'use strict';
const {ORIGIN,DEFAULTS}=require('./core.cjs');
const {readStandings}=require('./standings.cjs');
const ownerId='4776132';

// Evaluated in the rendered UI only. Return no raw text, URL, cookie or HTML.
function accountDocument({origin,league,owner,roster,detail=false}){
  const visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible'&&!e.closest('[hidden],[aria-hidden=true]');
  const links=[...document.querySelectorAll('a.active[href*="action/change?id_community="]')].map(a=>new URL(a.href));
  if(location.origin!==origin||!/^\/(?:feed|team|lineup|squad|market|balance)\/?$/.test(location.pathname)||
    !links.length||links.some(u=>u.origin!==origin||u.pathname!=='/action/change'||u.searchParams.get('id_community')!==league))
    return {status:'unverified_league'};
  const paths=new Set(),self=new Set(),players=new Set();
  const personal='header, #header, .topbar, .top-bar, .navbar, .menu-user, .user-menu, .my-profile, .menu-profile, .header-user, [data-current-user], .user.me, .user.self';
  const exclude='.feed-cards,.player,.player-list,.card-transfer,.offer,.bid,.auction,.ranking,.advertisement,.comments'+
    (detail?'':',#popup-content');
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
  const labels=/^(?:(?:mi |tu )?saldo(?: actual| disponible| de tu cuenta| en cuenta)?|dinero disponible|presupuesto disponible|balance(?: actual)?)\s*:?\s*/i;
  const number=/^(?:€\s*)?([+\-−]?)\s*(?:€\s*)?(0|[1-9]\d{0,9}|[1-9]\d{0,2}(?:\.\d{3}){1,3})\s*€?$/;
  const amounts=new Set(),short=new Map();
  const dialog='#popup-content, .popup-balance, .balance-popup, [role="dialog"], .modal-content, .panel-balance, .swal2-popup, .swal-modal, [role="tooltip"], .tooltip, .toast, .balance-details, .balance-info, .popover';
  const credit='.credits, .credit, .btn-credits, .coins, .btn-coins, .btn-credit, .store, .shop, [class*="credit-"]';
  // Fixed counters only. A failed reading must never export free text, classes,
  // screenshots, account identifiers or an amount through diagnostics.
  const hints={teamLink:[...paths].some(p=>!p.includes('market')),marketLink:[...paths].some(p=>p.includes('market')),
    rosterMatches:[...players].filter(id=>roster.includes(id)).length,profile:self.has(owner),
    balanceField:false,amountLabel:false,currencyControl:false};
  const scopes=personal+', .balance, #balance, .saldo, #saldo, .user-balance, .market-balance, .team-balance, .market-header, .team-header, .budget, .account-summary, .market-summary, .market-info, .team-info, .btn-balance, .balance-value, .header-balance, .btn-money, .header-money, .menu-balance, [aria-label*="saldo" i], [title*="saldo" i]';
  const exact='.balance, #balance, .saldo, #saldo, .user-balance, .market-balance, .team-balance, .btn-balance, .balance-value, .header-balance, .menu-balance';
  const nodes=new Set(),formats=new Set(),structure=new Set();
  for(const root of document.querySelectorAll(scopes+(detail?', '+dialog:''))){
    if(root.closest(exclude)||!visible(root))continue;
    nodes.add(root);
    for(const el of root.querySelectorAll('div,li,span,b,strong,p,small,a,button,dt,dd,label,h2,h3,h4,th,td,tr,section'))nodes.add(el);
  }
  if(detail){
    // Different versions render the detail as a full screen, tooltip or sheet.
    // Match only visible, explicitly labelled totals, never a transaction list.
    for(const el of document.querySelectorAll('div,li,span,p,dt,td,b,h2,h3,strong')){
      if(el.childElementCount>5||el.closest(exclude)||!visible(el))continue;
      const text=(el.innerText||'').trim();
      if(text.length<=70&&labels.test(text)){
        nodes.add(el);
        if(el.parentElement)nodes.add(el.parentElement);
      }
    }
  }
  for(const el of nodes){
    if(el.closest(exclude)||!visible(el))continue;
    const text=(el.innerText||'').replace(/\s+/gu,' ').trim();
    const titled=[el.title,el.getAttribute('aria-label')].some(v=>v&&v.replace(labels,'')==='');
    const field=el.matches(exact);
    const inside=!!el.closest(exact);
    const icon='.icon-euro, .fa-euro-sign, .fa-eur, [class*="icon-eur"], img[alt="€"]';
    const currency=(el.closest(personal)||inside)&&el.matches('button,.btn,.money,.btn-money,.header-money,a,span,div')&&
      (text.includes('€')||!!el.querySelector(icon));
    const control=inside&&el.matches('button,a,.btn,.money,.amount,[role="button"]')&&
      !el.closest(credit)&&!el.querySelector(credit)&&!/(?:créditos|pujas|ofertas|tienda)/i.test(text);
    const directMoney=control&&el.matches('.money,.btn-money,.btn-balance,.balance-money,.balance-amount,.user-money');
    if(field||detail&&el.matches(dialog)){
      // Describe only a few fixed UI characteristics, never digits or user copy.
      const kinds=[['u','button, a, .btn'],['c',credit],['m','.money, .amount, .value, .price'],['i','svg, i, img']];
      const flags=kinds.filter(([,sel])=>el.querySelector(sel)).map(([k])=>k).join('');
      const parts=(text.match(/\d[\d.,]*/g)||[]).length;
      structure.add((detail?'d':'f')+flags+(parts>1?'many':parts?'one':'none')+
        (text.includes('.')?'p':'')+(text.includes(',')?'g':'')+
        (getComputedStyle(el).cursor==='pointer'?'tap':'')+
        (el.title?'t':''));
    }
    if(field||control||detail&&el.matches(dialog)){
      // Only fixed layout categories. Neither amounts, signs nor DOM strings.
      formats.add((field?'f':control?'b':'d')+
        (el.matches('button,a,.btn,[role="button"]')?'c':'')+(el.querySelector(credit)?'k':'')+
        (text.includes('€')||el.querySelector(icon)?'e':'')+
        (!text?'empty':/\d[.,]?\d*\s*[mk]\b/i.test(text)?'short':number.test(text)?'exact':
          /\d/.test(text)?'mixed':'label'));
    }
    hints.balanceField||=field;
    hints.amountLabel||=labels.test(text)||titled;
    hints.currencyControl||=!!currency;
    if(el.closest(credit)||el.querySelector(credit))continue;
    const popupMoney=detail&&el.closest(dialog)&&text.includes('€')&&el.closest(dialog).innerText.trim().length<75;
    if(!labels.test(text)&&!titled&&!field&&!currency&&!directMoney&&!popupMoney)continue;
    const predecessor=el.previousElementSibling?.innerText?.trim()||'';
    const prefix=el.parentElement?.firstChild?.nodeType===3?el.parentElement.firstChild.textContent:'';
    if(el.closest('.credits,.max-bid,.estimated,.forecast,.projected,.team-value,.bid-limit,.transactions')||
       /(?:estimado|previsto|proyectado|futuro|puja|créditos|valor del equipo|límite)/i.test(
         [el.title,el.getAttribute('aria-label'),prefix,predecessor.length<32?predecessor:''].join(' '))&&!labels.test(text)&&!titled)continue;
    if((text.match(/€/g)||[]).length>1)continue;
    // The header abbreviates euros. Preserve the displayed unit and never
    // pass a shortened number to the exact balance path.
    if(field&&el.matches('button,a,.btn,[role="button"]')){
      const compact=text.replace(labels,'').replace(/[\s€\u200b\u200e\u200f]/gu,'')
        .replace(/[−–—]/g,'-').match(/^([+-]?)(\d{1,4})(?:[,.](\d{1,6}))?([mk])$/i);
      if(compact){
        const [,sign,whole,fraction='',suffix]=compact;
        const unit=10**((suffix.toLowerCase()==='m'?6:3)-fraction.length);
        const negative=sign==='-'||el.matches('.negative,.is-negative,.debt')||!!el.querySelector('.negative,.is-negative');
        const estimate=Number(whole+fraction)*unit*(negative?-1:1);
        if(Number.isSafeInteger(unit)&&Math.abs(estimate)<=9999999999&&!(negative&&sign==='+'))
          short.set(estimate+'/'+unit,{estimate,unit});
      }
    }
    const clean=text.replace(labels,'').trim();
    // Some renderings separate the thousands with non-breaking spaces.
    const m=(/^(?:€\s*)?[+\-−]?\s*(?:€\s*)?[1-9]\d{0,2}(?: \d{3})+\s*€?$/.test(clean)?
      clean.replace(/(\d) (?=\d)/g,'$1'):clean).match(number);
    if(!m)continue;
    const value=Number(m[2].replaceAll('.',''));
    if(value>9999999999)continue;
    amounts.add(value&&['-','−'].includes(m[1])?-value:value);
  }
  hints.layout=[...formats].slice(0,5).join('/')+'|'+[...structure].slice(0,3).join('/');
  return {verified,hints,paths:[...paths],status:amounts.size>1||short.size>1?'ambiguous':amounts.size===1?'found':short.size?'rounded':'not_found',
    ...(short.size===1?[...short.values()][0]:{}),
    ...(amounts.size===1?{balance:[...amounts][0]}:{})};
}

// Open only the read-only balance detail on the disposable tab after the
// account has been verified. Never select the adjacent store or a form.
function balanceControl(){
  const visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility==='visible';
  const roots='.balance,#balance,.btn-balance,.user-balance,.saldo,#saldo,.header-balance,.menu-balance';
  const blocked='form,.feed-cards,.player-list,.bid,.offer,.market-player,.player,.shop,.credits,.credit,.store,.coins,#popup-content';
  if([...document.querySelectorAll('#popup-content,[role="dialog"]')].some(visible))return null;
  const matches=new Set();
  for(const e of document.querySelectorAll(roots+', .balance button, .balance a, .balance .btn, .balance .money')){
    if(!visible(e)||e.closest(blocked)||e.querySelector(blocked))continue;
    const btn=e.closest('button,a,.btn,[role="button"]')||e;
    if(!visible(btn)||btn.closest(blocked)||btn.querySelector(blocked)||btn.matches(':disabled,[download],[target]'))continue;
    const label=[btn.innerText,btn.title,btn.getAttribute('aria-label')].join(' ');
    if(/comprar|créditos|vender|puja|tienda|oferta|fichar|cláusula|confirmar/i.test(label))continue;
    if(btn.hasAttribute('href')){
      const url=new URL(btn.href);
      if(url.origin!==location.origin||url.search||url.username||url.password||
         !['/balance','/balance/',location.pathname].includes(url.pathname))continue;
    }
    const euro=label.includes('€')||btn.querySelector('.icon-euro,.fa-euro-sign,.fa-eur,[class*="icon-eur"],img[alt="€"]');
    if(!btn.matches(roots)&&!e.matches(roots)&&!euro&&!btn.matches('.btn-money,.money'))continue;
    if(btn.querySelector('button,a,.btn,[role="button"]'))continue;
    if(!btn.matches('button,a,.btn,[role="button"]')&&getComputedStyle(btn).cursor!=='pointer')continue;
    matches.add(btn);
  }
  return matches.size===1?[...matches][0]:null;
}

async function readBalance(feed,current){
  if(current.leagueId!==DEFAULTS.leagueId||current.season!==DEFAULTS.season||
    !current.managers.some(m=>m.id===ownerId&&m.name==='Ernesto'))return {status:'unverified_owner'};
  const args={origin:ORIGIN,league:current.leagueId,owner:ownerId,
    roster:current.players.filter(p=>p.ownerId===ownerId).map(p=>p.playerId)};
  let page,verified=false,opened=false;
  const checks=[];
  const failed=status=>({status,checks:checks.map(({rosterMatches,amountLabel,currencyControl,layout,detail})=>
    ({rosterMatches,amountLabel,currencyControl,layout,detail}))});
  const amounts=new Set();
  let display=null;
  async function sample(tab,detail=false){
    const opts={...args,detail};
    const a=await tab.evaluate(accountDocument,opts);
    if(a.hints)checks.push({...a.hints,detail});
    if(!a.paths||a.status==='ambiguous')return {error:a.status};
    await tab.waitForTimeout(550);
    const b=await tab.evaluate(accountDocument,opts);
    if(!b.paths||a.verified!==b.verified||a.balance!==b.balance||a.estimate!==b.estimate||a.unit!==b.unit||a.status!==b.status)return {error:'unstable'};
    verified||=a.verified;
    if(a.status==='found')amounts.add(a.balance);
    if(a.unit){
      if(display&&(display.estimate!==a.estimate||display.unit!==a.unit))return {error:'unstable'};
      display={estimate:a.estimate,unit:a.unit};
    }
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
      if(!path||verified&&(amounts.size||display&&opened))continue;
      page??=await feed.context().newPage();
      await page.goto(ORIGIN+path,{waitUntil:'domcontentloaded',timeout:8000});
      if(page.url()!==ORIGIN+path)return {status:'unverified_league'};
      await page.waitForTimeout(1100);
      const next=await sample(page);
      if(next.error)return failed(next.error);
      if(verified&&!opened&&!amounts.size&&next.hints?.balanceField){
        const control=await page.evaluateHandle(balanceControl);
        try{
          const button=control.asElement();
          if(button){
            opened=true;
            await button.click({timeout:2200});
            await page.waitForTimeout(1500);
            const detail=await sample(page,true);
            if(detail.error)return failed(detail.error);
          }
        }finally{await control.dispose();}
      }
    }
    if(!verified)return failed('unverified_owner');
    if(!amounts.size)return display?{status:'rounded',...display}:failed('not_found');
    const [balance]=amounts;
    if(display&&(Math.abs(balance-display.estimate)>=display.unit||balance*display.estimate<0))return failed('ambiguous');
    return {status:'ok',balance};
  }catch{return failed('unavailable');}
  finally{if(page)await page.close().catch(()=>{});}
}

async function directorContext(browser,feed,current){
  const [account,venues]=await Promise.all([readBalance(feed,current),readStandings(browser)]);
  return {...account,league:current.leagueId,season:current.season,owner:ownerId,venues};
}
module.exports={accountDocument,readBalance,directorContext};
