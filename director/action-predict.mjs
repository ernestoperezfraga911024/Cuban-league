// Keep the player's observed history fixed while varying the fixture and pre-match base.
// The caller checks the profile's identity, team, position, season and expiry.
export function predictActions(data,profile,base,opp,home){
  const model=data?.model;
  const before=model?.teams?.[profile?.opp],after=model?.teams?.[opp];
  if(!profile||typeof home!=='boolean'||typeof profile.home!=='boolean'||profile.club===opp||
     !['PT','DF','MC','DL'].includes(profile.pos)||
     ![profile.base,profile.context,profile.actions,base].every(Number.isFinite)||
     ![before,after,model?.context,model?.actions].every((v,i)=>
       Array.isArray(v)&&v.length===(i<2?2:6)&&v.every(Number.isFinite)))return null;
  const defensive=profile.pos==='PT'||profile.pos==='DF';
  const gf=after[0]-before[0],ga=after[1]-before[1];
  // Identical to fitting the ridge design with this fixture and the same historical data.
  const delta=[base-profile.base,Number(home)-Number(profile.home),gf,ga,defensive?gf:0,defensive?0:ga];
  const evaluate=key=>model[key].reduce((sum,slope,i)=>sum+slope*delta[i],profile[key]);
  const context=evaluate('context'),actions=evaluate('actions');
  return Number.isFinite(context)&&Number.isFinite(actions)?{context,actions}:null;
}
