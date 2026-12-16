'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const coaches=new Map([
  ['Ernesto','pochettino'],
  ['Victor Manuel','spalletti'],['Juventus','spalletti'],
  ['Arian Mirandez Li','mourinho'],['GNT D ZONA','mourinho'],['ANDOBA THE BEST','mourinho'],
  ['Patria FC','mourinho'],['Roberto Piñeiro','mourinho'],
  ['Julio','flick'],['Yovany R9','flick'],['Rivaldo','flick'],['Viva Libre','flick'],
  ['MONEY MON$TER','flick'],['Andy','flick'],['Mario Fernandez','flick'],
  ['Bayer Munich','kompany']
]);

test('Inicio sigue al perfil seleccionado y cada ficha conserva su propio entrenador',t=>{
  const dom=new JSDOM(read('index.html'),{
    url:'https://league.test/Cuban-league/',runScripts:'outside-only',pretendToBeVisual:true
  });
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  w.fetch=()=>assert.fail('El retrato no requiere consultas de datos');
  w.eval(read('league-roster.js'));
  w.fixture=w.CubanRoster.project(JSON.parse(read('data.json')));
  w.eval(read('app.js').replace(/init\(\);\s*$/,'')+`
    DATA=window.fixture;
    window.people=activeParticipants();
    window.visitProfile=openPlayer;
  `+read('stadium.js'));
  const photo=d.querySelector('#stadiumDirector img');
  const choose=participantId=>{
    w.CubanLeagueViewer={getChoice:()=>participantId?{participantId}:{kind:'guest'}};
    w.dispatchEvent(new w.Event('cuban-viewer-change'));
  };
  for(const name of coaches.keys())assert.ok(w.people.some(p=>p.name===name),name);
  for(const player of w.people){
    choose(player.id);
    const coach=coaches.get(player.name)||'deportivo';
    assert.equal(photo.getAttribute('src'),'director-'+coach+'.webp',player.name);
  }
  choose(null);
  assert.equal(photo.getAttribute('src'),'director-deportivo.webp');
  choose(1);
  for(const player of w.people){
    const coach=coaches.get(player.name)||'deportivo';
    w.visitProfile(player.name);
    const panel=d.getElementById('profileSummaryPanel');
    assert.equal(panel.style.getPropertyValue('--dd-portrait'),`url("https://league.test/Cuban-league/director-${coach}.webp")`);
    assert.ok(panel.querySelector('#profileDirectorAccess'));
    assert.equal(photo.getAttribute('src'),'director-pochettino.webp');
  }
});

test('los retratos se incluyen en la aplicación instalada y se comparten en todas las vistas',()=>{
  const shell=read('sw.js').split('self.addEventListener')[0];
  for(const name of new Set(['deportivo',...coaches.values()])){
    const file='director-'+name+'.webp';
    assert.ok(shell.includes("'./"+file+"'"));
    assert.equal(fs.readFileSync(path.join(__dirname,'..',file)).toString('ascii',8,12),'WEBP');
  }
  for(const file of ['profile-views.css','director/director.css','director/challenge.css']){
    assert.match(read(file),/var\(--dd-portrait,/);
  }
});
