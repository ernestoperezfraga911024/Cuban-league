'use strict';
const {collect,validate}=require('./feed.cjs');
const REPO='ernestoperezfraga911024/Cuban-league',BRANCH='probabilities-feed',FILE='probabilities.json';
// Both triggers target the same Miami slot. GitHub may queue a run after :00.
// Only the scheduled local hour is eligible, including for a delayed retry.
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',
 year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
function weeklySlot(instant){
 if(!Number.isFinite(instant)||instant>=Date.parse('2027-07-01T00:00:00Z'))return null;
 const {weekday,year,month,day,hour}=Object.fromEntries(clock.formatToParts(instant).map(x=>[x.type,x.value]));
 return weekday==='Tue'&&hour==='15'?[year,month,day].join('-'):null;
}
function panelSlot(raw,at){
 if(!/^\d{10}$/.test(raw)||!Number.isFinite(at)||at>=Date.parse('2027-07-01T00:00:00Z'))return null;
 const due=Number(raw)*1000;
 return due%60000===0&&at>=due&&at-due<3600000?'panel-'+raw:null;
}
async function publish(api,sha,builder=collect,checkedAt=null,due=''){
 const slot=due?panelSlot(due,checkedAt):weeklySlot(checkedAt);
 if(checkedAt!==null&&!slot)return 'Fuera del turno semanal de Miami';
 if(!/^[a-f0-9]{40}$/.test(sha))throw Error('Revisión no válida');
 let file;
 try{file=await api('GET','contents/'+FILE+'?ref='+BRANCH);}catch(e){if(e.status!==404)throw e;}
 const old=file?JSON.parse(Buffer.from(file.content,'base64').toString()):require('../../data/probabilities.json');
 if(file&&slot&&(due?Date.parse(old.checkedAt||old.generated)>=Number(due)*1000:weeklySlot(Date.parse(old.checkedAt||old.generated))===slot)){
  validate(old);
  return 'Turno ya comprobado · '+slot;
 }
 const next=validate(await builder(old));
 const unchanged=file&&old.fingerprint===next.fingerprint;
 if(unchanged&&!slot)return 'Sin cambios';
 // Mark an unchanged check too, without changing the model timestamp or history.
 const payload=slot?{...next,checkedAt:new Date(checkedAt).toISOString()}:next;
 if(!file){
  try{await api('GET','git/ref/heads/'+BRANCH);}
  catch(e){
   if(e.status!==404)throw e;
   await api('POST','git/refs',{ref:'refs/heads/'+BRANCH,sha});
  }
 }
 await api('PUT','contents/'+FILE,{branch:BRANCH,message:'Actualizar proyección de Primera',
  content:Buffer.from(JSON.stringify(payload)+'\n').toString('base64'),...(file?{sha:file.sha}:{})});
 if(unchanged)return 'Turno comprobado sin cambios · '+slot;
 return 'Publicada · '+next.closed.length+' jornadas cerradas';
}
async function main(){
 if(process.env.GITHUB_REPOSITORY!==REPO||process.env.GITHUB_REF!=='refs/heads/main'||!process.env.GITHUB_TOKEN)
  throw Error('La publicación requiere la rama principal de Cuban League');
 if(!['schedule','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME))throw Error('Evento no permitido');
 console.log(await publish(api,process.env.GITHUB_SHA,collect,Date.now(),process.env.GITHUB_EVENT_NAME==='workflow_dispatch'?process.env.CL_PANEL_DUE:''));
}
async function api(method,path,data){
  const response=await fetch('https://api.github.com/repos/'+REPO+'/'+path,{
   method,headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json','Content-Type':'application/json'},
   body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Object.assign(Error('GitHub '+method+' '+path+' HTTP '+response.status),{status:response.status});
  return response.json();
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={publish,weeklySlot,panelSlot,api,REPO,BRANCH};
