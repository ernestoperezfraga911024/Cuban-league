'use strict';
// Pure sports data from the same market, forecasts and card projection as
// the one-hour report. Never pass the private editorial decision into this loop.
const {bestXI,formations,reprice}=require('../director/core.mjs');
const {coach,coachAvailable}=require('../director/coach.mjs');
const pack=xi=>xi?[xi.captain?.id??null,...xi.lineup.map(p=>p.id)]:null;

function freeze(result,market,rows){
  const day=result.round.day;
  if(day<17||day>38||rows.some(r=>r.matchday===day))return [];
  const managers=market.managers.filter(m=>Number.isInteger(m.participantId)&&m.participantId>=1&&m.participantId<=19);
  const active=new Set(managers.map(m=>m.name));
  const league=formations(rows.filter(r=>active.has(r.participant_name)),day,null);
  const batch=[];
  for(const manager of managers){
    const id=manager.participantId;
    if(managers.some(other=>other!==manager&&(other.id===manager.id||other.participantId===id)))continue;
    // The forecast, health and role pools are participant-independent. Only
    // change the roster and the formation order, as in prepare() for members.
    const own=result.players.filter(p=>p.ownerId===manager.id).map(p=>reprice(p,p.value));
    if(!own.length)continue;
    const shapes=formations(rows,day,manager.name);
    for(const [name,counts] of league)if(!shapes.has(name))shapes.set(name,counts);
    const team=id===1?result:{own,shapes,xi:bestXI(own,shapes)};
    const plans={};
    if(team.xi){
      plans.balanced=pack(team.xi);
      if(coachAvailable(team)){
        for(const style of ['safe','bold'])plans[style]=pack(coach(team,style).xi);
      }
    }
    batch.push({id,plans,clubs:Object.fromEntries(own.filter(p=>p.team).map(p=>[p.id,p.team]))});
  }
  return batch;
}
module.exports={freeze};
