'use strict';
const {fail,hash}=require('./core.cjs');

// The database issues an allowlist, scoped to the round, clubs and exact kickoff.
// A score (even 90+ minutes in) is never evidence that a game is over.
function scopedGames(games,eligible) {
  const ready=new Set(eligible.map(g=>g.home+'/'+g.away+'/'+Date.parse(g.kickoff)));
  return games.map(g=>g.status==='finished'&&!ready.has(g.home+'/'+g.away+'/'+Date.parse(g.kickoff))
    ? {...g,status:'cooling'} : g);
}

// First validate the full 19-team Mister snapshot. Only then exclude matches
// still playing or inside their hour. Do not modify the source or a final capture.
function provisionalSnapshot(source,payload,games){
  const clubs=new Map(games.flatMap(g=>[g.home,g.away].map(team=>[team,g.status])));
  const result=structuredClone(source);
  const goals=Object.create(null);
  let excluded=false,pending=0;
  for(const row of result.rows){
    const manager=payload.managers[row.mister_rank-1];
    if(!manager||manager.misterManagerId!==row.misterManagerId||manager.lineup.length!==row.lineup.length)
      fail('matchday_slot_context');
    let points=0,reds=0,clean=0,total=0;
    for(const slot of row.lineup){
      const raw=manager.lineup[slot.slot_number-1];
      if(!raw||raw.slotNumber!==slot.slot_number||raw.displayedPoints!==slot.displayed_points)fail('matchday_slot_context');
      if(raw.isEmpty){points+=slot.displayed_points;continue;}
      if(!clubs.has(slot.club_id))fail('matchday_unknown_club');
      if(clubs.get(slot.club_id)!=='finished'){
        pending++;
        if(slot.displayed_points!==0)excluded=true;
        slot.displayed_points=0;
        continue;
      }
      if(raw.deferredStats||raw.status==='pending')fail('matchday_score_pending');
      if(source.playerGoals.players[slot.player_id]!==raw.goals)fail('matchday_goals_missing');
      goals[slot.player_id]=raw.goals;
      points+=slot.displayed_points;
      total+=raw.goals; reds+=raw.redCard; clean+=raw.cleanSheet;
    }
    if(!Number.isSafeInteger(points))fail('matchday_non_integer_total');
    Object.assign(row,{points,goals:total,red_cards:reds,clean_sheets:clean});
  }
  // Preserve Mister's ordering on ties and whenever no live points were removed.
  if(excluded)[...result.rows].sort((a,b)=>b.points-a.points||a.mister_rank-b.mister_rank)
    .forEach((row,index)=>{row.mister_rank=index+1;});
  result.playerGoals.players=goals;
  result.pending=pending;
  result.digest=hash({rows:result.rows,playerGoals:result.playerGoals,pending});
  return result;
}
module.exports={scopedGames,provisionalSnapshot};
