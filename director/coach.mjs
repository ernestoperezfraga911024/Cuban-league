// Local choices only. Scores, eligibility and price bands always come from core.
import {bestXI} from './core.mjs?v=288';
import {num} from './advice.mjs?v=285';

export const styles=[
  {id:'safe',label:'Conservador',icon:'shield',goal:'Prioriza la regularidad en los días difíciles.'},
  {id:'balanced',label:'Equilibrado',icon:'balance',goal:'Busca el mayor total de puntos esperados.'},
  {id:'bold',label:'Agresivo',icon:'bolt',goal:'Busca una gran jornada y acepta más riesgo.'}
];

// Outcomes are ordered by points. Split the mass at the quartile boundary
// rather than counting distinct scores. Round each captain outcome as in Mister.
export function quarter(p,style){
  const outcomes=p.scenarios.outcomes;
  let left=.25,base=0,extra=0;
  for(let i=0;i<outcomes.length&&left>0;i++){
    const [points,weight]=outcomes[style==='safe'?i:outcomes.length-1-i];
    const mass=Math.min(left,weight);
    base+=points*mass;
    extra+=(Math.round(points*p.mult)-points)*mass;
    left-=mass;
  }
  return {base:base*4,extra:extra*4};
}

// Temporary ranking values never reach the pitch, simulations or reports.
function rankPlayer(p,style){
  const tail=quarter(p,style);
  return {player:p,id:p.id,position:p.position,supported:p.supported,chance:p.chance,eligible:p.eligible,
    base:.7*p.base+.3*tail.base,extra:.7*p.extra+.3*tail.extra};
}
function optimize(ranked,shapes){
  const plan=bestXI(ranked,shapes);
  if(!plan)return null;
  const options=plan.lineup.filter(p=>p.eligible).sort((a,b)=>
    b.extra-a.extra||b.base-a.base||b.chance-a.chance||a.id.localeCompare(b.id));
  // A negative lower quartile can drive every adjusted premium below zero.
  // Still offer the strongest eligible captain on the chosen XI.
  const captain=(plan.captain||options[0])?.player??null;
  const lineup=plan.lineup.map(p=>p.player);
  const total=lineup.reduce((sum,p)=>sum+p.base,0)+(captain?.extra??0);
  return {xi:{formation:plan.formation,lineup,captain,total},captains:options.map(p=>p.player)};
}
export function coachAvailable(result){
  return !!(result.xi||result.draft)&&result.own.every(p=>!p.supported||p.chance<=0||p.scenarios?.outcomes?.length);
}
// Only honor changes that survived daily revalidation. The report may include
// other withdrawals that have since been cancelled or superseded.
export function withdrawals(original,applied){
  if(!applied?.xi||!original?.xi||original===applied)return [];
  const kept=new Set(applied.xi.lineup.map(p=>p.id));
  return original.xi.lineup.filter(p=>!kept.has(p.id)).map(p=>p.id);
}
export function coach(result,style,original=result){
  const dropped=withdrawals(original,result);
  if(dropped.length)result={...result,withdrawn:dropped};
  if(!['safe','bold'].includes(style)||!coachAvailable(result))return result;
  const plan=result.xi||result.draft;
  const ranked=result.own.filter(p=>p.supported&&p.chance>0&&!dropped.includes(p.id)).map(p=>rankPlayer(p,style));
  // A draft may reorder starters, but keeps its real vacancies.
  const shapes=result.xi?result.shapes:[[plan.formation,['PT','DF','MC','DL'].map(pos=>plan.lineup.filter(p=>p.position===pos).length)]];
  const choice=optimize(ranked,shapes);
  if(!choice)return result;
  const {xi,captains}=choice;
  return {...result,captains,style,ranked,xi:result.xi?xi:null,draft:result.draft?{...xi,gaps:plan.gaps}:null};
}
export function withoutPlayer(result,player){
  if(result.ranked)return optimize(result.ranked.filter(p=>p.player!==player),result.shapes)?.xi??null;
  return bestXI(result.own.filter(p=>p!==player&&!result.withdrawn?.includes(p.id)),result.shapes);
}
export function styleTip(style,p,alt){
  const kind=style==='safe'?'más difíciles':'más favorables';
  const value=quarter(p,style).extra;
  const other=alt?quarter(alt,style).extra:null;
  const comparison=alt?' frente a '+num(other)+' de '+alt.name:'';
  const trade=alt&&alt.extra-p.extra>=.05?' A cambio, cedes '+num(alt.extra-p.extra)+' puntos de bono esperado.':'';
  return 'En el 25 % de escenarios '+kind+' de cada jugador, el bono de '+p.name+' promedia '+num(value)+' puntos'+comparison+'.'+trade;
}
