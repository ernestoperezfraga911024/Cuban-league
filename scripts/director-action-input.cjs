'use strict';
// Export only pre-match inputs. Never copy the snapshot or a manager roster.
const fs=require('node:fs');
const {league}=require('./director-daily.cjs');
const {project}=require('../director/projection.mjs');
function candidates(snapshot){
  const {packet,data}=snapshot;
  const {result}=league(snapshot,data.at).teams[0];
  const {round}=result;
  const forced=result.players.map(p=>({...p,probability:100,chance:1,unlistedBy:0,status:null}));
  const {players}=project(forced,{round,now:data.at,market:data.market,scoring:packet.scoring,
    calendar:packet.calendar,past:data.past,skipActions:true});
  return players.filter(p=>p.team&&p.fixture&&p.supported).map(p=>({mid:p.id,co:p.name,club:p.team,opp:p.fixture.opponent,
    home:p.fixture.home,madeAt:data.at,day:round.day,cut:round.start,at:round.start,pos:p.position,base:p.base}));
}
if(require.main===module){
  const [, ,input,output]=process.argv;
  fs.writeFileSync(output,JSON.stringify(candidates(JSON.parse(fs.readFileSync(input,'utf8')))),{flag:'wx'});
}
module.exports={candidates};
