// Usage: node scripts/director-continuity.cjs /path/to/sports.json
// Input is a sports snapshot with scoring, calendar and evaluated forecast
// history (past, including players, candidates and prediction_published_at).
// No budget, roster, current prices or health status enter this validation.
'use strict';
const {decode}=require('../director/projection.mjs');
const {timeline}=require('../director/fixtures.mjs');
const {forecastSignals}=require('../director/round.mjs');
const {continuity}=require('../director/continuity.mjs');
const catalog=require('../catalog/players.json').players;
function evaluate({past,scoring,calendar},players=catalog){
  const games=timeline(past,calendar);
  const observations=[];
  for(const p of players){
    if(!p.mister_id||!p.club_id)continue;
    const verified=past.filter(g=>g.status==='evaluated'&&g.team===p.club_id&&g.official_starters?.length===11&&
      new Set(g.official_starters.map(v=>v.id).filter(Boolean)).size===11);
    const sequence=decode(scoring.cards[p.mister_id],p.club_id,games,Date.parse(scoring.at),0,scoring.unavailable?.[p.mister_id]);
    for(let i=5;i<sequence.length;i++){
      const anchor=sequence[i],r=verified.find(g=>g.matchday===anchor.day);
      if(!r||!(Date.parse(r.prediction_published_at)<anchor.at))continue;
      const odds=forecastSignals(r).odds;
      const probability=odds.get(p.id)??odds.get('mister-'+p.mister_id);
      if(!Number.isFinite(probability))continue;
      const history=sequence.slice(0,i).filter(g=>g.at+7200000<anchor.at);
      const profile=continuity({history,probability});
      if(profile.estimate==null)continue;
      for(const match of sequence.slice(i+1,i+3)){
        const game=verified.find(g=>g.matchday===match.day);
        if(!game||!['s','x','b'].includes(match.role))continue;
        const actual=Number(game.official_starters.some(g=>g.id===p.id||g.id==='mister-'+p.mister_id));
        observations.push({origin:anchor.day,target:match.day,actual,published:probability/100,
          season:profile.rate,combined:profile.estimate,last4:profile.recent/profile.last});
      }
    }
  }
  function scores(rows){
    const n=rows.length;
    const brier=f=>n?+(rows.reduce((s,r)=>s+(f(r)-r.actual)**2,0)/n).toFixed(5):null;
    return {n,published:brier(r=>r.published),season:brier(r=>r.season),last4:brier(r=>r.last4),
      half:brier(r=>(r.published+r.season)/2),combined:brier(r=>r.combined),
      ninety:brier(r=>.9*r.published+.1*r.season)};
  }
  const check=observations.filter(r=>[14,23,15].includes(r.origin)&&[15,16].includes(r.target));
  return {early:scores(observations.filter(r=>r.origin===13&&r.target===14)),later:scores(check),
    high:scores(check.filter(r=>r.published>=.7))};
}
if(require.main===module)console.log(JSON.stringify(evaluate(JSON.parse(require('node:fs').readFileSync(process.argv[2])))));
module.exports={evaluate};
