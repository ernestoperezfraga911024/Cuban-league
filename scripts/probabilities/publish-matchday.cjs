'use strict';
const {validate,nextRound,collect}=require('./matchday.cjs');
const {api,REPO,BRANCH}=require('./publish.cjs');
const {check}=require('./model.cjs');
const seed=require('../../data/matchdays-calibrated.json');
const file='contents/matchdays-calibrated.json',source=file+'?ref='+BRANCH;
const decode=entry=>validate(JSON.parse(Buffer.from(entry.content,'base64').toString('utf8')));

async function publish(request=api,find=nextRound,build=collect,clock=Date.now){
 let entry;
 try{entry=await request('GET',source);}catch(e){if(e.status!==404)throw e;}
 const archive=entry?decode(entry):validate(structuredClone(seed));
 check(JSON.stringify(archive.rounds[0])===JSON.stringify(seed.rounds[0]),'Revisar el archivo de J17');
 const round=await find(clock());
 let item;
 if(round&&!archive.rounds.some(d=>d.day===round.day)){
  item=await build(round);
  if(item){
   check(item.day===round.day&&Date.parse(item.kickoff)===round.start&&
    Date.parse(item.saved)<=clock()&&clock()<round.start,'Corte vencido o incorrecto');
   archive.rounds.push(item);
  }
 }
 if(!item&&entry)return 'Sin jornada nueva. Se conserva el archivo.';
 validate(archive);
 // Only append with optimistic locking. Never overwrite a concurrent change.
 const content=Buffer.from(JSON.stringify(archive)+'\n').toString('base64');
 await request('PUT',file,{branch:BRANCH,message:'Pronóstico de Primera · J'+archive.rounds.at(-1).day,
  content,...(entry?{sha:entry.sha}:{})});
 check(JSON.stringify(decode(await request('GET',source)))===JSON.stringify(archive),'Verificación fallida');
 return 'Pronóstico guardado y verificado · J'+archive.rounds.at(-1).day;
}

async function main(){
 const env=process.env;
 check(env.GITHUB_REPOSITORY===REPO&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_TOKEN&&
  ['schedule','workflow_dispatch','push'].includes(env.GITHUB_EVENT_NAME),'Publicación fuera de main');
 console.log(await publish());
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={publish};
