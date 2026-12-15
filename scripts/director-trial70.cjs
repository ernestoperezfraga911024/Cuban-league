'use strict';
// Experiment only. The baseline XI, prices, eligibility and captain stay intact.
const positions=['PT','DF','MC','DL'];
const rank=(a,b)=>b.base-a.base||b.chance-a.chance||a.id.localeCompare(b.id);

function trial70({own,shapes,xi},day){
  if(!Number.isInteger(day)||day<17||day>21||xi?.lineup?.length!==11)return null;
  const captain=xi.captain?.id??null;
  const candidates=[];
  for(const p of own){
    if(!p.supported||p.chance<=0)continue;
    // Do not count a fallback without role projections as a tested pair.
    const outcomes=p.scenarios?.outcomes;
    if(!outcomes?.length)return null;
    const base=p.chance<.70?outcomes.reduce((n,[score,w])=>n+score*w,0):p.base;
    if(!Number.isFinite(base))return null;
    candidates.push({id:p.id,position:p.position,chance:p.chance,base});
  }
  // The premium is constant in all legal shapes. Reserve the captain's slot
  // before ranking the remaining players, including when his new mean falls.
  const groups=positions.map(pos=>candidates.filter(p=>p.position===pos)
    .sort((a,b)=>Number(b.id===captain)-Number(a.id===captain)||rank(a,b)));
  let best=null;
  for(const counts of shapes.values()){
    if(groups.some((list,i)=>list.length<counts[i]))continue;
    const lineup=groups.flatMap((list,i)=>list.slice(0,counts[i]));
    if(lineup.length!==11||captain!==null&&!lineup.some(p=>p.id===captain))continue;
    const total=lineup.reduce((n,p)=>n+p.base,0);
    if(!best||total>best.total)best={lineup,total};
  }
  return best?[captain,...best.lineup.map(p=>p.id)]:null;
}
// Optional, read-only summary for the first preview after J21. Only counts
// and totals leave the local process, never the frozen rosters.
function summary(data,packet,records,now=Date.now()){
  const {compare}=require('../director/trial70.mjs');
  const {gameModel}=require('./director-report.cjs');
  const {rounds,total}=compare({records,rows:data.rows,model:gameModel(data.rows),
    scoring:packet.scoring,past:data.past,calendar:packet.calendar,now});
  return {rounds:rounds.map(({day,locked,pairs,base,trial,own})=>({
    day,locked,pairs,net:pairs?trial-base:null,personal:own?own.b.total-own.a.total:null
  })),total,complete:rounds.length===5&&rounds.every(r=>r.locked>0&&r.locked===r.pairs)};
}
if(require.main===module){
  const read=f=>JSON.parse(require('node:fs').readFileSync(f,'utf8'));
  const [cache,packet,records]=process.argv.slice(2);
  console.log(JSON.stringify(summary(read(cache),read(packet),read(records))));
}
module.exports={trial70,summary};
