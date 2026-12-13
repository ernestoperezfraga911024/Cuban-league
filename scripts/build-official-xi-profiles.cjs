// Exact profile slugs only. The runtime also checks the current team's authorized roster.
const fs=require('node:fs');
const path=require('node:path');
const catalog=require('../catalog/players.json').players;
const aliases=require('../docs/automation/identity-aliases.json');
const verified={
  'g-kochorashvili':['giorgi-kochorashvili-1'],
  'f-boyomo':['boyomo'], 'd-vivian':['dani-vivian'], 'a-djalo':['lvaro-djalo'],
  'r-fernandez':['roberto-fernandez-1'], 'mister-5521760':['alejandro-santiago'],
  'j-hernandez':['javier-hernandez'], 'r-bauza':['rafel-bauza'],
  'm-fernandez-espanyol':['marcos-fernandez-1'], 'u-gonzalez':['urko-gonzalez-de-zarate'],
  'a-calatrava':['lex-calatrava'], 'a-fortuno':['ngel-fortuno'],
  'j-otto':['jonny-castro'], 't-martinez':['antonio-martinez'], 'a-perez-alaves':['angel-perez-1'],
  'g-tsitaishvili':['georgiy-tsitaishvili'], 'a-ratiu':['andrei-florin'],
  'j-copete':['jose-manuel-copete'], 'j-guerra':['javi-guerra-1'], 'd-raba':['daniel-raba'],
  'n-souza':['natan'], 'isco':['isco-alarcon'],
  'a-guler':['arda-gler'], 'a-carreras':['lvaro-fernandez-1'],
  'f-valverde':['federico-valverde'],
  'h-alvarez':['hugo-lvarez-'], 'i-radu':['andrei-radu'],
  'jeanuel-belocian':['jeanul-belocian'], 'o-oskarsson':['orri-steinn-skarsson'],
  'a-pastor':['lex-pastor'],
  'm-ryan':['mat-ryan'], 'd-requena':['dani-requena'],
  'n-perez':['nacho-perez-1'], 'v-garcia':['victor-garcia-1'],
  'd-lorenzo':['dani-lorenzo-1'], 'jens-lys-cajuste':['jens-cajuste'],
  'f-nino':['fernando-nino'], 'f-redondo':['federico-redondo'],
  'a-grimaldo':['alex-grimaldo'], 'k-lee':['lee-kang-in'],
  'a-baena':['lex-baena'], 'j-alvarez':['julian-lvarez'],
  'pedri':['pedri-gonzalez'],
  'r-terrats':['terrats'],
  'a-nunez':['lvaro-nunez'], 'j-luis-gaya':['jose-gaya'],
  'j-gimenez':['jose-maria-gimenez']
};
const profiles={};
for(const p of catalog){
  const slugs=new Set(verified[p.id]||[]);
  for(const url of [p.mister_source?.url,p.source?.url,...aliases.filter(a=>a.id===p.id && a.team===p.club_id && a.mister_id===p.mister_id).map(a=>a.profile_url)]){
    if(!url) continue;
    const match=/^https:\/\/(?:mister\.mundodeportivo\.com\/players\/\d+|www\.futbolfantasy\.com\/jugadores)\/([a-z0-9-]+)(?:\/laliga-26-27)?\/?$/.exec(url);
    if(match) slugs.add(match[1]);
  }
  if(slugs.size) profiles[p.id]=[...slugs].sort();
}
const target=path.join(__dirname,'../supabase/functions/official-xi-reader/profiles.json');
const content=JSON.stringify(profiles,null,1)+'\n';
if(process.argv.includes('--check')){
  if(fs.readFileSync(target,'utf8')!==content){
    console.error('Mapa de titulares desactualizado. Ejecuta node scripts/build-official-xi-profiles.cjs, revisa los cambios y despliega official-xi-reader tras integrar el PR.');
    process.exitCode=1;
  }
}else{
  fs.writeFileSync(target,content);
}
