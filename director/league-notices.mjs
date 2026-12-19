import {evaluatePilot} from './market-notices.mjs';
import {preferences,subscription} from './push-validation.mjs';
import {kinds} from './alerts.mjs';
import {recommendation,sharedProjection} from './push-team.mjs';

export const peer=id=>Number.isInteger(id)&&id>=2&&id<=19;

export function deviceRequest(body){
  const {action,id,limit=null,enabled}=body||{};
  if(!peer(id)||!['status','activate','settings','disable','test'].includes(action))return null;
  const device=subscription(body.device);
  if(!device&&!(action==='status'&&body.device==null))return null;
  const args={id,device};
  if(action==='activate'||action==='settings'){
    if(!preferences(enabled)||limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>9999999999))return null;
    return {...args,enabled,limit};
  }
  return args;
}

// A public side is a sports selection, never an account or a device credential.
export function sideFor(board,id){
  if(!peer(id))return null;
  const rows=board.managers.filter(m=>m.participantId===id);
  const m=rows[0];
  if(rows.length!==1||!m?.name||m.active===false||!m.id||
    board.managers.filter(q=>q.id===m.id).length!==1)return null;
  return {id,name:m.name,managerId:m.id};
}

export function reviewSide(packet,team,side,device){
  if(!side||side.id!==device.id||side.managerId!==device.managerId||
    sideFor(packet.board,side.id)?.managerId!==side.managerId||!preferences(device.enabled)||
    (device.baseline&&device.baseline.managerId!==side.managerId))throw Error('invalid_side');
  if(team&&(team.participantId!==side.id||team.own.some(p=>p.ownerId!==side.managerId)))throw Error('wrong_squad');
  const target={...side,limit:device.limit};
  const result=evaluatePilot(device.baseline,packet,team,device.enabled,target);
  result.state.managerId=side.managerId;
  return result;
}

// One roster and ban download per batch. Never let a missing forecast suppress confirmed deals.
export async function processBatch({packet,devices,group,dry},deliver,project=recommendation){
  if(!Number.isInteger(group)||group<0||group>5||packet.board.funds!=null)throw Error('batch');
  const stats={sides:0,projected:0,checked:0,failed:0,sent:0,expired:0,dry};
  const shared=sharedProjection(packet).catch(()=>null);
  const jobs=[];
  for(let id=2+group*3;id<5+group*3;id++){
    const side=sideFor(packet.board,id);
    if(!side){stats.failed++;continue;}
    const list=dry?[{id,managerId:side.managerId,baseline:null,enabled:kinds}]:devices.filter(d=>d.id===id);
    if(!list.length)continue;
    stats.sides++;
    const team=await project(packet,{id,name:side.name},shared).catch(()=>null);
    if(team)stats.projected++;
    for(const d of list){
      try{
        const next=reviewSide(packet,team,side,d);
        if(dry){
          if(next.lines.length||!next.checks.cash||next.checks.incomplete)throw Error('probe');
          stats.checked++;
        }else jobs.push(async()=>{
          try{
            const status=await deliver(d,next,side);
            if(status==='expired')stats.expired++;
            else if(status==='sent')stats.sent++;
            stats.checked++;
          }catch{stats.failed++;}
        });
      }catch{stats.failed++;}
    }
  }
  await shared;
  for(let i=0;i<jobs.length;i+=6)await Promise.all(jobs.slice(i,i+6).map(run=>run()));
  return stats;
}
