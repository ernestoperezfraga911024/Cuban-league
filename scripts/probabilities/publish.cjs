'use strict';
const {collect,validate}=require('./feed.cjs');
const REPO='ernestoperezfraga911024/Cuban-league',BRANCH='probabilities-feed',FILE='probabilities.json';
async function publish(api,sha,builder=collect){
 if(!/^[a-f0-9]{40}$/.test(sha))throw Error('Revisión no válida');
 let file;
 try{file=await api('GET','contents/'+FILE+'?ref='+BRANCH);}catch(e){if(e.status!==404)throw e;}
 const old=file?JSON.parse(Buffer.from(file.content,'base64').toString()):require('../../data/probabilities.json');
 const next=validate(await builder(old));
 if(file&&old.fingerprint===next.fingerprint)return 'Sin cambios';
 if(!file){
  try{await api('GET','git/ref/heads/'+BRANCH);}
  catch(e){
   if(e.status!==404)throw e;
   await api('POST','git/refs',{ref:'refs/heads/'+BRANCH,sha});
  }
 }
 await api('PUT','contents/'+FILE,{branch:BRANCH,message:'Actualizar proyección de Primera',
  content:Buffer.from(JSON.stringify(next)+'\n').toString('base64'),...(file?{sha:file.sha}:{})});
 return 'Publicada · '+next.closed.length+' jornadas cerradas';
}
async function main(){
 if(process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_REF!=='refs/heads/main'||!process.env.GITHUB_TOKEN)
  throw Error('La publicación requiere la rama principal de Cuban League');
 if(Date.now()>=Date.parse('2027-07-01T00:00:00Z'))return;
 const api=async(method,path,data)=>{
  const response=await fetch('https://api.github.com/repos/'+REPO+'/'+path,{
   method,headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json'},
   body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Object.assign(Error('GitHub '+method+' '+path+' HTTP '+response.status),{status:response.status});
  return response.json();
 };
 console.log(await publish(api,process.env.GITHUB_SHA));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={publish};
