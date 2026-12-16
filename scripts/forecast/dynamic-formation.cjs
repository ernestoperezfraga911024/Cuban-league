'use strict';
const {geometry,orderSelection} = require('./lineup-layout.cjs');
const {rankWithBenchPenalty} = require('./selection-priority.cjs');
const {starterSupport} = require('./j17-tiebreak.cjs');

const SHAPES = ['4-2-3-1','4-4-2','4-3-3','3-5-2','5-3-2','3-4-3','3-4-2-1'];

// FF and club ballots stagger centre backs, wide players and pivots. Accept only
// observed row patterns. Never break a horizontal tie or fill an empty row.
const STAGGERED = new Map([
  ['2-2-2-1-2-1','4-2-3-1'], ['2-2-2-3-1','4-2-3-1'],
  ['2-2-1-2-2-1','4-3-3'], ['2-2-2-2-2','4-4-2'],
  ['1-2-2-2-1-2','3-5-2'], ['1-2-2-2-2-1','3-4-2-1'],
]);
function readShape(points,source) {
  const rows=[];
  for(const p of points) {
    if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>100||p.y<0||p.y>100) return;
    if(rows.at(-1)?.y===p.y) rows.at(-1).size++;
    else rows.push({y:p.y,size:1});
  }
  if (rows[0]?.size!==1) return;
  const pattern=rows.slice(1).map(r=>r.size).join('-');
  if(SHAPES.includes(pattern)) return pattern;
  if(source==='futbolfantasy'||source==='predicted11') return STAGGERED.get(pattern);
}

function observedShape(packet,source,starterIds,resolve) {
  const field=geometry(packet,source);
  if(!field||starterIds.length!==11) return;
  const points=field.points.filter(p=>p.kind==='starter').sort((a,b)=>b.y-a.y||a.x-b.x);
  if(points.length!==11) return;
  const formation=readShape(points,source);
  if(!formation) return;
  const ids=points.map(p=>resolve(p.name));
  if(new Set(ids).size!==11||ids.some(id=>!starterIds.includes(id))) return;
  const sizes=[1,...formation.split('-').map(Number)];
  let offset=0;
  for(const size of sizes){
    const row=points.slice(offset,offset+size);
    if(new Set(row.map(p=>p.x)).size!==size) return;
    offset+=size;
  }
  return {formation,ids,layout:{rows:sizes.map(()=>({source,sha256:field.sha256}))}};
}

// Only direct links are bidirectional. Never turn A-B-C into a new A-C pair.
function pairIndex(packet,review,resolve,raw) {
  const links=new Map();
  function link(a,b) {
    if(a===b||!raw.has(a)||!raw.has(b)) return;
    for(const [from,to] of [[a,b],[b,a]]) {
      if(!links.has(from)) links.set(from,new Set());
      links.get(from).add(to);
    }
  }
  for(const p of review.selection.players) {
    for(const id of [p.alternative_id,...(p.alternative_ids||[])]) if(id) link(p.id,id);
  }
  function observed(source,starter,other) {
    if(!starter||!review.sources[source].alternatives.some(a=>a.name===other)) return;
    if(review.exclusions?.some(e=>e.source===source&&e.name===other)) return;
    link(resolve(starter),resolve(other));
  }
  for(const source of ['futbolfantasy','jornadaperfecta']) {
    const points=geometry(packet,source)?.points||[];
    for(const alt of points.filter(p=>p.kind==='alternative')) {
      const owners=points.filter(p=>p.kind==='starter'&&p.x===alt.x&&p.y===alt.y);
      if(owners.length===1) observed(source,owners[0].name,alt.name);
    }
  }
  for(const p of packet.comuniate_alternatives.players) observed('comuniate',p.starter,p.name);
  return links;
}

// Each drawing gets its own independent assignment and one bench evaluation.
// Keep the reviewed XI on a full tie. J17 runs only once, on the winner.
function chooseFormation(packet,review,resolve,raw,sources,ordered,fail) {
  const considered=[], omitted=[], drawings=[], shapeVotes=new Map();
  for(const s of sources) {
    const ids=s.id==='predicted11' ? s.predictions.find(p=>p.status==='read')?.starter_ids : s.starter_ids;
    if(!ids || s.status!=='read') continue;
    const candidate=observedShape(packet,s.id,ids,resolve);
    if(!candidate) {omitted.push(s.id); continue;}
    drawings.push({source:s.id,...candidate});
    shapeVotes.set(candidate.formation,(shapeVotes.get(candidate.formation)||0)+1);
  }
  let best;
  function consider(source,formation,order,ranking) {
    const stats={source,formation,sum:0,support:0,shape_votes:shapeVotes.get(formation)||0};
    for(const {id} of ranking.priority.players) {
      const player=ranking.evaluated.get(id);
      stats.sum+=player.probability;
      stats.support+=starterSupport(player);
    }
    considered.push(stats);
    if(!best || stats.sum>best.stats.sum ||
        (stats.sum===best.stats.sum && (stats.support>best.stats.support ||
          (stats.support===best.stats.support && stats.shape_votes>best.stats.shape_votes)))) {
      best={formation,ordered:order,stats,...ranking};
    }
  }
  const initial=rankWithBenchPenalty(ordered.players,raw,fail);
  consider('review',review.selection.formation,ordered,initial);
  const links=pairIndex(packet,review,resolve,raw);
  const confirmed=new Set(ordered.players.filter(p=>p.no_supported_alternative===true).map(p=>p.id));
  for(const candidate of drawings) {
    const players=candidate.ids.map(id=>{
      const alternatives=[...(links.get(id)||[])];
      return {id,alternative_ids:alternatives,...(confirmed.has(id)?{no_supported_alternative:true}:{})};
    });
    const order=orderSelection(packet,{...candidate,players},resolve);
    consider(candidate.source,candidate.formation,order,rankWithBenchPenalty(order.players,raw,fail));
  }
  const comparison={policy:'dynamic-formation-v1',winner:best.stats.source,considered,omitted};
  return {...best,comparison};
}
module.exports={chooseFormation,SHAPES,observedShape};
