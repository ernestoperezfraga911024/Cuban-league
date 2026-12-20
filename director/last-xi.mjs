// Same balanced recommendation as the pitch, evaluated once for the whole league.
// No simulations, user overrides, cash balances or additional AI calls.
import {prepare,reprice,selectTeam} from './core.mjs';
import {upcoming} from './round.mjs';
import {activeBans} from './suspensions.mjs';
import {coach,coachAvailable,withdrawals} from './coach.mjs';
import {dailyReview} from './daily.mjs';

function pack(result){
  const plan=result.xi||result.draft;
  return [plan?.captain?.id??null,...(plan?.lineup||[]).map(p=>p.id)];
}
export function lastXI({day,kickoff,at,data},catalog,bans){
  const now=Date.parse(at);
  const {market,rows,forecasts,health,past,calendar,scoring,daily}=data;
  const round=upcoming(forecasts,now,calendar);
  if(!round||day!==round.day||round.start!==Date.parse(kickoff)||now>=round.start||
     !calendar.some(c=>c.day===day&&Date.parse(c.kickoff)===round.start)||
     round.clubs.size!==20||[...round.clubs.values()].some(c=>c.odds.size<11))throw Error('invalid_round');
  const confirmed=activeBans(bans,day,now);
  if(!confirmed||now-Date.parse(confirmed.at)>=86400000||confirmed.unmatched.length)throw Error('missing_suspensions');
  const captured=Date.parse(market.capturedAt);
  if(!(captured>now-86400000&&captured<=now+300000))throw Error('stale_market');
  // With official scorecards the projection uses the full card history for every
  // player. Never substitute the fallback based on a participant's appearances.
  const base=prepare({market,rows,round,catalog,health:[...health,...confirmed.rows],past,now,scoring,calendar,
    model:{playersByMisterId:new Map()}});
  if(!base.scoredAt||!Object.keys(scoring.cards).length||!base.shapes.size)throw Error('missing_projection');
  return Array.from({length:19},(_,i)=>{
    const id=i+1,managers=market.managers.filter(m=>m.participantId===id);
    if(managers.length!==1||!managers[0].id||market.managers.filter(m=>m.id===managers[0].id).length!==1)
      throw Error('invalid_manager');
    const own=base.players.filter(p=>p.ownerId===managers[0].id).map(p=>reprice({...p,own:true},p.value));
    if(!own.length)throw Error('missing_squad');
    const result=selectTeam({...base,participantId:id},own);
    const report=dailyReview(result,daily,now);
    const pick=report?.applied||result;
    // Match panel.mjs: both risk styles honor the validated withdrawals.
    const reference=withdrawals(result,pick).length?pick:result;
    const styles=coachAvailable(reference)?{
      safe:pack(coach(reference,'safe',result)),bold:pack(coach(reference,'bold',result))
    }:{};
    return {id,model:pack(result),pick:pack(pick),...styles,
      clubs:Object.fromEntries(own.map(p=>[p.id,p.team])),
      info:Object.fromEntries(own.filter(p=>p.person).map(p=>[p.id,[p.person.id,p.probability]]))};
  });
}
