'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {hierarchy}=require('../director/regular-xi.mjs');
const {deployment}=require('../scripts/director-last-package.cjs');
const {JSDOM}=require('jsdom');
const roster=['PT','DF','DF','DF','DF','MC','MC','MC','DL','DL','DL','PT','DF'].map((position,i)=>({id:'p'+i,mister_id:String(i+1),position}));
const team='real-madrid';
function season(sequence){
 const games=sequence.split('').map((kind,i)=>{
   const rows=new Map();
   for(const [j,p] of roster.entries()){
     const s=j===0?kind==='a':j===11?kind!=='a':j===1?kind!=='z':j===12?kind==='z':true;
     const forced=j===0&&'id'.includes(kind)?kind:null;
     rows.set(p.id,{day:i+1,s,forced,bench:!s&&!forced&&kind!=='?',used:false,minutes:s?90:null,slot:s?(j===11?1:j+1):null,shape:'4-3-3',role:p.position});
   }
   return {rows,day:i+1,at:1700000000000+i*604800000,coach:'a',shape:'4-3-3'};
 });
 return games;
}
test('Una baja no despoja al titular. Tres decisiones con los dos disponibles permiten el relevo',()=>{
 for(const s of ['aaaaaiiiii','aaaaaddddd']){
   const r=hierarchy(team,season(s),roster);
   assert.ok(r.xi.includes('p0'));assert.equal(r.players.p11.state,'temporary');
   assert.equal(r.players.p0.starts,5);assert.equal(r.players.p0.alts[0].fills,5);
   const back=hierarchy(team,season(s+'b'),roster);
   assert.equal(back.players.p11.state,'temporary');
   const change=hierarchy(team,season(s+'bbbb'),roster);
   assert.notEqual(change.players.p11.state,'temporary');assert.ok(change.xi.includes('p11'));
 }
});
test('Ausencia sin explicación, jugadores compatibles, una suplencia, técnico nuevo y fichas sin muestra',()=>{
 let a=hierarchy(team,season('aaaaaaaaaab'),roster);
 assert.equal(a.players.p0.state,'regular');assert.ok(!a.players.p2.alts?.some(x=>x.id==='p3'));
 a=hierarchy(team,season('aaaaa?????'),roster);
 assert.notEqual(a.players.p11.state,'temporary');
 const g=season('aaaaaaaaaab');g.at(-1).coach='b';
 a=hierarchy(team,g,roster);assert.equal(a.games,1);assert.equal(a.players.p11.confidence,'low');
 assert.equal(a.xi.length,11);assert.equal(new Set(a.xi).size,11);
 const pkg=deployment('regular-xi');assert.ok(pkg.some(x=>x.name==='director/regular-xi.mjs'));
});
test('Al final de Clubes, sin pestaña ni escrituras. Ignora respuestas tardías y permite volver desde la alternativa',async t=>{
 const dom=new JSDOM('<body data-section="forecasts"><div id="forecastPublicBody"><p>Suplentes</p></div></body>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());const w=dom.window,d=w.document;
 w.CUBAN_LEAGUE_SUPABASE={url:'https://league.test',publishableKey:'public'};
 w.CubanForecastPitch={portrait:()=>d.createElement('span')};
 w.CubanForecastRoundCore={config:{teams:[{id:team},{id:'elche'}]}};
 let late;const result=k=>({ok:true,json:async()=>[{team:k,payload:{...hierarchy(k,season('aaaaaiiiii'),roster),changed:[]},updated_at:new Date().toISOString()}]});
 w.fetch=async (url,o)=>{assert.equal(o.method,undefined);return url.searchParams.get('team')==='eq.elche'?result('elche'):new Promise(r=>late=r);};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 w.eval(fs.readFileSync(require.resolve('../forecast-regular.js'),'utf8'));
 d.dispatchEvent(new w.CustomEvent('forecast:loaded',{detail:{selected:team}}));
 d.dispatchEvent(new w.CustomEvent('forecast:team-selected',{detail:{team:'elche'}}));
 await new Promise(r=>setTimeout(r,10));late(result(team));await new Promise(r=>setTimeout(r,10));
 assert.equal(d.querySelectorAll('.rx-person').length,11);assert.equal(d.querySelectorAll('.rx-section').length,1);
 assert.ok(d.querySelector('#forecastPublicBody>:last-child.rx-section'));
 d.querySelector('.rx-person[aria-label*="p0."]').click();
 assert.ok(d.querySelector('dialog[open]'));d.querySelector('.rx-modal .rx-link').click();
 assert.match(d.querySelector('dialog h3').textContent,/p11/);d.querySelector('.rx-close').click();
 assert.ok(!d.querySelector('dialog[open]'));
});
