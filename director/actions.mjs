import {actionData} from './action-data.mjs?v=318';
import {predictActions} from './action-predict.mjs?v=318';

// The model predicts the residual for starters, never a new start probability.
// A subsequent round can use its live base and opponent while a refresh is pending.
// Decay provisional adjustments linearly over the eight-round evaluation window.
export function currentProfile(p,round,now,season,data=actionData){
  if(data.season!==season||!(data.generatedAt<=now&&now<round.start)||
    !(data.generatedAt<data.cut&&data.cut<=round.start)||!Number.isInteger(round.day)||
    !(p.chance>0&&p.chance<=1)||p.unlistedBy||['suspended','injured'].includes(p.status))return null;
  const age=round.day-data.day;
  if(age<0||age>=8||round.start-data.cut>=84*86400000)return null;
  const a=data.players[p.id],opp=p.fixture?.opponent,home=p.fixture?.home;
  if(!a||a.club!==p.team||a.pos!==p.position||a.n<2||
     (age===0&&(data.cut!==round.start||a.opp!==opp||a.home!==home)))return null;
  return a;
}

export function actionProfile(p,round,now,season,base,startBase,data=actionData){
  const a=currentProfile(p,round,now,season,data);
  if(!a||!Number.isFinite(base))return null;
  const age=round.day-data.day,opp=p.fixture?.opponent,home=p.fixture?.home;
  const predicted=predictActions(data,a,startBase,opp,home);
  if(!predicted)return null;
  const {context,actions}=predicted;
  const weight=(1-age/8)*p.chance;
  const contextDelta=weight*(context-startBase);
  const actionDelta=weight*(actions-context);
  const delta=contextDelta+actionDelta;
  if(!Number.isFinite(delta))return null;
  return {...a,opp,home,base:startBase,context,actions,before:base,delta,contextDelta,actionDelta,
    age,sourceDay:data.day,generatedAt:data.generatedAt};
}

// Interpolate between adjacent integer scores. This preserves the expected
// change but still lets Mister round every individual x1.5 captain outcome.
export function moved(distribution,delta){
  if(!delta)return distribution;
  const lo=Math.floor(delta),fraction=delta-lo;
  const byValue=new Map();
  for(const [score,mass] of distribution){
    const lower=score+lo;
    byValue.set(lower,(byValue.get(lower)||0)+mass*(1-fraction));
    if(fraction)byValue.set(lower+1,(byValue.get(lower+1)||0)+mass*fraction);
  }
  return [...byValue].sort((a,b)=>a[0]-b[0]);
}
