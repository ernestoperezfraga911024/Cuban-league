const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const fixture={home:'osasuna',away:'athletic-club',matchday:12,season:'2026-27',kickoff_at:'2026-11-07T17:30:00Z'};
test('only confirmed starting shirts from the registered match can enter history',async()=>{
  const {readMatch}=await import('../supabase/functions/official-xi-reader/parser.mjs');
  const participants=[], profiles={};
  function pitch(team,side){
    let shirts='';
    for(let i=0;i<11;i++){
      const id=team+'-'+i;
      participants.push({id,team,name:id});
      profiles[id]=[id];
      shirts+='<div class="camiseta-wrapper" data-onceFF="titular"><a class="camiseta" href="https://www.futbolfantasy.com/jugadores/'+id+'/laliga-26-27"></a></div>';
    }
    return '<div class="match-p11-side"><div class="campo-wrapper confirmed definitive '+side+'">'+shirts+'</div></div>';
  }
  const html='<div class="encabezado-partido"><div class="fecha"><strong>LaLiga 2026/27 - Jornada 12</strong></div><div class="fecha">Sábado, 07 de noviembre del 2026 a las 18:30h</div><div class="resultado"><div class="equipo local"><a href="https://www.futbolfantasy.com/laliga/equipos/osasuna"></a></div><div class="equipo visitante"><a href="https://www.futbolfantasy.com/laliga/equipos/athletic"></a></div></div><script>function getMinute(){var parte = 4;}</script></div><section class="alineaciones"><header>Alineaciones confirmadas</header>'+pitch('osasuna','local')+pitch('athletic-club','visitante')+'<div class="suplentes"><a class="camiseta">Banquillo</a></div></section>';
  const parse=source=>readMatch(new JSDOM(source).window.document,fixture,participants,profiles);
  const r=parse(html);
  assert.equal(r.state,'finished');
  for(const team of [fixture.home,fixture.away]) assert.equal(r.teams[team].starters.length,11);
  assert.equal(parse(html.replace('parte = 4','parte = 0')).reason,'pendiente_de_confirmacion');
  assert.equal(parse(html.replace('Alineaciones confirmadas','Posibles alineaciones')).reason,'pendiente_de_confirmacion');
  assert.equal(parse(html.replace('osasuna-10/laliga','osasuna-1/laliga')).teams.osasuna.reason,'titular_duplicado');
  assert.equal(parse(html.replace('osasuna-10/laliga','desconocido/laliga')).teams.osasuna.reason,'identidad_pendiente_desconocido');
  assert.throws(()=>parse(html.replace('18:30h','19:00h')),/calendario_distinto/);
  participants.push({id:'other',team:'osasuna',name:'Osasuna 10'});
  assert.equal(parse(html).teams.osasuna.reason,'identidad_pendiente_osasuna-10');
  participants.pop();
  // FF now renders the competition and round in sibling elements.
  const split=html.replace('<div class="fecha"><strong>LaLiga 2026/27 - Jornada 12</strong></div>',
    '<div class="fecha partido-competicion"><strong>LaLiga 2026/27</strong><span class="partido-fase">Jornada 12</span></div>');
  assert.deepEqual(parse(split),r);
  for(const [before,after] of [
    ['LaLiga 2026/27','LaLiga 2025/26'],['LaLiga 2026/27','Copa 2026/27'],
    ['Jornada 12','Jornada 13'],['07 de noviembre','08 de noviembre'],
    ['del 2026 a las','del 2027 a las'],['18:30h','19:00h'],
    ['<span class="partido-fase">Jornada 12</span>',''],
    ['<span class="partido-fase">Jornada 12</span>','<span class="partido-fase">Jornada 12</span><span class="partido-fase">Jornada 13</span>'],
    ['<strong>LaLiga 2026/27</strong>','<strong>LaLiga 2026/27 - Jornada 13</strong>']
  ]) assert.throws(()=>parse(split.replace(before,after)),/calendario_distinto/);
  assert.throws(()=>parse(split.replace('equipos/osasuna','equipos/alaves')),/rivales_distintos/);
  assert.throws(()=>parse(split.replace('<span class="partido-fase">Jornada 12</span></div>',
    '</div><div class="partido-fase">Jornada 12</div>')),/calendario_distinto/);
  assert.equal(parse(split.replace('parte = 4','parte = 0')).reason,'pendiente_de_confirmacion');
  assert.equal(parse(split.replace('Alineaciones confirmadas','Posibles alineaciones')).reason,'pendiente_de_confirmacion');
  assert.equal(parse(split.replace('osasuna-10/laliga','osasuna-1/laliga')).teams.osasuna.reason,'titular_duplicado');
  assert.equal(parse(split.replace('osasuna-10/laliga','desconocido/laliga')).teams.osasuna.reason,'identidad_pendiente_desconocido');
});

test('the confirmed Espanyol keeper profile resolves only to Ángel Fortuño',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const owners=Object.keys(profiles).filter(id=>profiles[id].includes('ngel-fortuno'));
  assert.deepEqual(owners,['a-fortuno']);
});

test('both Gavi profile slugs resolve uniquely to the existing Barcelona player',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players;
  for(const slug of ['gavi','pablo-gavi']){
    const matches=roster.filter(player=>profiles[player.id]?.includes(slug));
    assert.deepEqual(matches.map(({id,club_id})=>({id,club_id})),[{id:'gavi',club_id:'fc-barcelona'}]);
  }
});

test('both Barcelona profiles for Pedri resolve to the existing player',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players.filter(p=>p.club_id==='fc-barcelona');
  for(const slug of ['pedri','pedri-gonzalez']){
    assert.deepEqual(roster.filter(p=>profiles[p.id]?.includes(slug)).map(p=>p.id),['pedri']);
  }
});

test('the three Alavés J13 profile variants resolve within the authorized club roster',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players.filter(p=>p.club_id==='alaves');
  for(const [slug,id] of [['jonny-castro','j-otto'],['antonio-martinez','t-martinez'],['angel-perez-1','a-perez-alaves']]){
    assert.deepEqual(roster.filter(p=>profiles[p.id]?.includes(slug)).map(p=>p.id),[id]);
  }
});

test('Rayo and Valencia J13 profile variants have exactly one owner on their team',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players;
  const mappings={
    'rayo-vallecano':{'georgiy-tsitaishvili':'g-tsitaishvili','andrei-florin':'a-ratiu'},
    valencia:{'jose-manuel-copete':'j-copete','javi-guerra-1':'j-guerra','daniel-raba':'d-raba'}
  };
  for(const [team,slugs] of Object.entries(mappings)){
    for(const [slug,id] of Object.entries(slugs)){
      const owners=roster.filter(p=>p.club_id===team && profiles[p.id]?.includes(slug));
      assert.deepEqual(owners.map(p=>p.id),[id]);
    }
  }
});

test('verified Betis profiles for Natan and Isco identify one starter each',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players.filter(p=>p.club_id==='real-betis');
  for(const [slug,id] of [['natan','n-souza'],['isco-alarcon','isco']]){
    assert.deepEqual(roster.filter(p=>profiles[p.id]?.includes(slug)).map(p=>p.id),[id]);
  }
});

test('Madrid and Celta confirmed profile variants resolve within the correct club',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players;
  const teams={'real-madrid':{'arda-gler':'a-guler','lvaro-fernandez-1':'a-carreras',
    'fede-valverde':'f-valverde','federico-valverde':'f-valverde'},
    'celta-vigo':{'hugo-lvarez-':'h-alvarez','andrei-radu':'i-radu'}};
  for(const [team,mappings] of Object.entries(teams)){
    for(const [slug,id] of Object.entries(mappings)){
      const owners=roster.filter(p=>p.club_id===team && profiles[p.id]?.includes(slug));
      assert.deepEqual(owners.map(p=>p.id),[id]);
    }
  }
});

test('Racing and Real Sociedad J13 profile aliases identify their own starters',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players;
  for(const [team,slug,id] of [['racing-santander','jeanul-belocian','jeanuel-belocian'],['real-sociedad','orri-steinn-skarsson','o-oskarsson']]){
    const owners=roster.filter(p=>p.club_id===team && profiles[p.id]?.includes(slug));
    assert.deepEqual(owners.map(p=>p.id),[id]);
  }
});

test('Levante J14 confirmed profiles resolve uniquely within its roster',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players.filter(p=>p.club_id==='levante');
  const aliases={'mat-ryan':'m-ryan','dani-requena':'d-requena','nacho-perez-1':'n-perez','victor-garcia-1':'v-garcia'};
  for(const [slug,expected] of Object.entries(aliases)){
    assert.deepEqual(roster.filter(p=>profiles[p.id]?.includes(slug)).map(p=>p.id),[expected]);
  }
});

test('Málaga J14 confirmed profiles identify Lorenzo and Cajuste in its roster',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players.filter(p=>p.club_id==='malaga');
  for(const [slug,id] of [['dani-lorenzo-1','d-lorenzo'],['jens-cajuste','jens-lys-cajuste']]){
    assert.deepEqual(roster.filter(p=>profiles[p.id]?.includes(slug)).map(p=>p.id),[id]);
  }
});

test('Elche and Atlético J14 confirmed profiles resolve uniquely in the correct club',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players;
  const teams={
    elche:{'fernando-nino':'f-nino','federico-redondo':'f-redondo'},
    'atletico-madrid':{'alex-grimaldo':'a-grimaldo','lee-kang-in':'k-lee','lex-baena':'a-baena','julian-lvarez':'j-alvarez'}
  };
  for(const [team,aliases] of Object.entries(teams)){
    for(const [slug,id] of Object.entries(aliases)){
      const owners=roster.filter(p=>p.club_id===team && profiles[p.id]?.includes(slug));
      assert.deepEqual(owners.map(p=>p.id),[id]);
    }
  }
});

test('Celta, Valencia and Deportivo J14 profile variants preserve unique existing identities',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players;
  const cases=[
    ['celta-vigo','a-nunez',['alvaro-nunez','lvaro-nunez']],
    ['valencia','j-luis-gaya',['jose-luis-gaya','jose-gaya']],
    ['deportivo-la-coruna','j-gimenez',['jose-gimenez','jose-maria-gimenez']]
  ];
  for(const [team,id,slugs] of cases){
    for(const slug of slugs){
      assert.deepEqual(roster.filter(p=>p.club_id===team && profiles[p.id]?.includes(slug)).map(p=>p.id),[id]);
      assert.equal(roster.some(p=>p.club_id!==team && profiles[p.id]?.includes(slug)),false);
    }
  }
});

 test('Getafe Terrats profile variants resolve uniquely without crossing clubs',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const roster=require('../catalog/players.json').players;
  for(const slug of ['terrats','ramon-terrats']){
    assert.deepEqual(roster.filter(p=>p.club_id==='getafe' && profiles[p.id]?.includes(slug)).map(p=>p.id),['r-terrats']);
    assert.deepEqual(roster.filter(p=>p.club_id!=='getafe' && profiles[p.id]?.includes(slug)).map(p=>p.id),[]);
  }
});

test('Rudiger FF and Mister spellings persist under the same Madrid identity',()=>{
 const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
 const catalog=require('../catalog/players.json').players;
 for(const slug of ['antonio-rudiger','antonio-ruediger']) {
  assert.deepEqual(catalog.filter(p=>p.club_id==='real-madrid'&&profiles[p.id]?.includes(slug)).map(p=>p.id),['a-rudiger']);
  assert.equal(catalog.filter(p=>p.club_id==='real-sociedad'&&profiles[p.id]?.includes(slug)).length,0);
 }
 const {identityReference}=require('../scripts/forecast/identity-reference.cjs');
 for(const name of ['Antonio Rüdiger','Antonio Rudiger','Antonio Ruediger','Rüdiger']) {
  const ref=identityReference('real-madrid',[{id:'a-rudiger',team:'real-madrid',name:'A. Rüdiger'}],[name]);
  assert.equal(ref.candidates.length,1);assert.equal(ref.candidates[0].id,'a-rudiger');assert.ok(ref.candidates[0].verified_alias);
 }
});

test('all verified catalog profile additions have unique ownership within their clubs',()=>{
 const profiles=require('../supabase/functions/official-xi-reader/profiles.json'),catalog=require('../catalog/players.json').players;
 for(const id of ['alex-campos','marcos-pachon','jorge-castellanos','cheikh-thiam','ruben-montero','aitor-fraga','alex-lebarbier','ebrima-tunkara','orian-goren','javier-gil','jorge-castillo','juani','romeo-hueso']) {
  const p=catalog.find(p=>p.id===id);assert.ok(p);assert.ok(profiles[id]?.length);
  for(const slug of profiles[id]) assert.deepEqual(catalog.filter(x=>x.club_id===p.club_id&&profiles[x.id]?.includes(slug)).map(x=>x.id),[id]);
 }
});

test('official XI bundle is reproducible from the current catalog and verified aliases',()=>{
  const {execFileSync}=require('node:child_process');
  execFileSync(process.execPath,[require.resolve('../scripts/build-official-xi-profiles.cjs'),'--check']);
});

test('official XI slugs have one owner per club including the reader name fallback',()=>{
  const profiles=require('../supabase/functions/official-xi-reader/profiles.json');
  const catalog=require('../catalog/players.json').players;
  const owners=new Map();
  const normalized=name=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  // Check the actual deployed slugs. Short display names alone can legitimately coincide.
  for(const {club_id,id} of catalog){
    const team=catalog.filter(x=>x.club_id===club_id);
    for(const slug of profiles[id]||[]){
      const matches=team.filter(x=>profiles[x.id]?.includes(slug)||normalized(x.display_name)===slug);
      assert.deepEqual(matches.map(x=>x.id),[id],club_id+'/'+slug);
      owners.set(club_id+'/'+slug,id);
    }
  }
  for(const [key,id] of Object.entries({
    'atletico-madrid/koke-resurreccion':'koke',
    'sevilla/giorgi-kochorashvili-1':'g-kochorashvili',
    'rayo-vallecano/scar-valentin':'o-valentin',
    'malaga/juan-cruz-2':'j-cruz',
    'real-betis/ngel-ortiz':'a-ortiz',
    'real-betis/diego-javier-llorente':'d-llorente',
    'racing-santander/andre-almeida-1':'a-almeida',
    'levante/enzo-bardelli':'e-bardeli'
  }))assert.equal(owners.get(key),id,key);
});
