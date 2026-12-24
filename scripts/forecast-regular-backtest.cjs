'use strict';
// Local read-only replay. Keep operational input and sports archives outside the repository.
const {seasonData,hierarchy}=require('../director/regular-xi.mjs');
const {names}=require('../director/regular-positions.mjs');
const fs=require('node:fs');
function replay(input,catalog,feed){
 const {teams}=seasonData(input,catalog,feed);
 const results=[];
 for(const [team,{games,roster}] of teams){
  for(let i=5;i<games.length;i++){
   const target=games[i];
   if(!target.official)continue;
   const past=games.slice(0,i);
   if(!past.every(p=>p.at<target.at))throw Error('future_match');
   const xi=hierarchy(team,past,roster);
   const hits=ids=>ids.filter(id=>target.rows.get(id)?.s).length;
   const previous=[...past.at(-1).rows].filter(([,x])=>x.s).map(([id])=>id);
   const placed=xi.xi.filter(id=>target.rows.get(id)?.zone);
   const exact=placed.filter(id=>xi.players[id].role===names[target.rows.get(id).zone]&&!xi.estimated);
   results.push({team,day:target.day,at:target.at,hits:hits(xi.xi),located:placed.length,exact:exact.length,field:target.field,
      repeat:previous.length===11?hits(previous):null});
  }
 }
 const summary=data=>{
   const count=data.length,correct=data.reduce((n,r)=>n+r.hits,0);
   const paired=data.filter(r=>r.repeat!=null);
   return {count,correct,total:count*11,clubs:new Set(data.map(r=>r.team)).size,
    fields:data.filter(r=>r.field).length,located:data.reduce((n,r)=>n+r.located,0),exact:data.reduce((n,r)=>n+r.exact,0),
    average:count?+(correct/count).toFixed(2):null,paired:paired.length,
    sameSample:paired.reduce((n,x)=>n+x.hits,0),repeat:paired.reduce((n,x)=>n+x.repeat,0)};
 };
 const days=[...new Set(results.sort((x,y)=>x.at-y.at).map(x=>x.day))];
 return {overall:summary(results),days:days.map(day=>({day,...summary(results.filter(x=>x.day===day))}))};
}
module.exports={replay};
if(require.main===module){
 const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
 const [, ,input,feed]=process.argv;
 console.log(JSON.stringify(replay(read(input),require('../catalog/players.json'),read(feed).games),null,2));
}
