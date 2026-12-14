'use strict';
// Only parse the official season table in an anonymous, offline browser context.
// Keep these aggregate football facts entirely separate from the Mister session.
function standingsDocument(html){
  const doc=new DOMParser().parseFromString(html,'text/html');
  if(!doc.title.includes('LALIGA EA SPORTS 2026/27'))return null;
  const cells=[...doc.querySelectorAll('[data-team="true"]')];
  const headers=cells.filter(e=>e.textContent.trim()==='EQUIPO');
  if(headers.length!==3||cells.length!==63)return null;
  const tables=headers.map(e=>e.parentElement.parentElement);
  const group=tables[0].parentElement.parentElement.parentElement;
  const labels=group.previousElementSibling?.textContent.replace(/\s+/g,' ').trim();
  if(labels!=='Partidos totalesPartidos en casaPartidos fuera de casa'||
     !tables.every((table,i)=>group.children[i]?.contains(table)))return null;
  return tables.map(table=>{
    const [header,...rows]=table.children;
    if([...header.children].map(e=>e.textContent.trim()).join('/')!=='POS/EQUIPO/PTS/PJ/PG/PE/PP/GF/GC/DG')return null;
    return rows.map(row=>{
      const cell=row.querySelector('[data-team="true"]');
      if(!cell)return null;
      const fields=[...cell.parentElement.children].map(e=>e.textContent.trim());
      const values=[fields[3],fields[7],fields[8]];
      const team=cell.lastElementChild?.textContent.trim();
      if(fields.length!==10||!team||!values.every(v=>/^(0|[1-9]\d{0,2})$/.test(v)))return null;
      return [team,...values.map(Number)];
    });
  });
}

function validateStandings(tables){
  if(!Array.isArray(tables)||tables.length!==3)return null;
  const {clubs}=require('../../catalog/players.json');
  const names=new Map(clubs.map(({id,name})=>[name,id]));
  for(const [name,id] of Object.entries({'R. Racing Club':'racing-santander','RC Deportivo':'deportivo-la-coruna',
    'Celta':'celta-vigo','RCD Espanyol de Barcelona':'espanyol'}))names.set(name,id);
  const stats={};
  for(const [i,side] of ['total','home','away'].entries()){
    const table=tables[i];
    if(!Array.isArray(table)||table.length!==20)return null;
    for(const row of table){
      if(!Array.isArray(row)||row.length!==4)return null;
      const [name,pj,gf,gc]=row,id=names.get(name);
      if(!id||stats[id]?.[side]||![pj,gf,gc].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=200)||
         pj>(i?19:38)||(!pj&&(gf||gc)))return null;
      (stats[id]??={})[side]=[pj,gf,gc];
    }
  }
  const teams=Object.values(stats);
  if(teams.length!==20)return null;
  const sum=(side,i)=>teams.reduce((n,t)=>n+t[side][i],0);
  for(const t of teams){
    if(!t.home||!t.away||!t.total?.every((n,i)=>n===t.home[i]+t.away[i]))return null;
    delete t.total;
  }
  if(sum('home',0)!==sum('away',0)||sum('home',1)!==sum('away',2)||sum('away',1)!==sum('home',2))return null;
  return stats;
}

async function readStandings(browser){
  let context;
  try{
    const response=await fetch('https://www.laliga.com/laliga-easports/clasificacion',{
      redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Accept-Language':'es-ES'}});
    if(!response.ok||!response.headers.get('content-type')?.includes('text/html'))return null;
    const html=await response.text();
    if(html.length>4000000)return null;
    context=await browser.newContext({offline:true,javaScriptEnabled:false,serviceWorkers:'block'});
    const page=await context.newPage();
    return validateStandings(await page.evaluate(standingsDocument,html));
  }catch{return null;}
  finally{if(context)await context.close().catch(()=>{});}
}
module.exports={standingsDocument,validateStandings,readStandings};
