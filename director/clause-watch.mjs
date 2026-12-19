// Each profile starts from its own observed squad, before trial sales,
// manual prices or bids. A clause never determines the captain multiplier.
import {bestXI,incompleteTeam,reprice} from './core.mjs?v=335';
import {roles} from './continuity.mjs?v=335';
import {projectMarket} from './future.mjs?v=319';
import {ready,strategy} from './strategy.mjs?v=319';
import {purchaseWindow} from './purchases.mjs?v=319';

const dayMs=86400000;
const valid=n=>Number.isSafeInteger(n)&&n>0;
const fresh=(at,now,days)=>Number.isFinite(at)&&at>now-days*dayMs&&at<=now+300000;
const levels=['Bajo','Medio','Alto'];
const byCost=(a,b)=>a.cost-b.cost||b.points-a.points||a.player.id.localeCompare(b.player.id);

export function watchStatus(r,now){
  if(!Number.isInteger(r.participantId)||r.participantId<1||r.participantId>19)return 'hidden';
  if(!Number.isFinite(r.round.cutoff)||!Number.isFinite(r.round.start)||now>=r.round.start||
    !fresh(r.capturedAt,now,1)||!fresh(r.scoredAt,now,7))return 'stale';
  return now>=r.round.cutoff?'closed':'open';
}

// Compare individual output first, then check the whole team, including the
// captain. A cheap defender can score just as well but cost us the armband.
function coverage(after,stay){
  if(!after||!levels.includes(after.risk)||levels.indexOf(after.risk)>levels.indexOf(stay.risk)||
    after.rotation.length||after.critical.length>stay.critical.length||
    after.fragile.length>stay.fragile.length)return 'uncertain';
  return after.sum<stay.sum-1?'loss':'match';
}
function exposure(clause,cost){
  if(cost-clause>=2e6&&cost*10>=clause*13)return 'high';
  if(cost-clause>=1e6&&cost*10>=clause*11)return 'medium';
  return 'low';
}

export function clauseWatch(r,{market,packet={}},now=Date.now()){
  const status=watchStatus(r,now);
  if(status==='hidden'||status==='stale')return {status};
  const {day}=r.round;
  const active=market.managers.filter(m=>m.active!==false&&Number.isInteger(m.participantId)&&
    m.participantId>=1&&m.participantId<=19);
  const selected=active.filter(m=>m.participantId===r.participantId);
  if(selected.length!==1||!selected[0].id||
    r.players.some(p=>p.own!==(p.ownerId===selected[0].id)))return {status:'hidden'};
  const rivals=new Set(active.filter(m=>m.participantId!==r.participantId).map(m=>m.id));
  const projected=projectMarket({...r,deals:[]},{now,calendar:packet.calendar,health:packet.health,
    priceDays:packet.priceDays,season:market.season});
  // r.players holds the raw model. Reprice every player, including the bench.
  // The same temporary inputs must reach continuity, bench coverage and both XIs.
  // Keep the real probabilities on the source model and on all returned players.
  const originals=new Map();
  const players=projected.players.map(raw=>{
    const p=reprice(raw,raw.price??raw.value);
    // Once the club publishes, even a zero or an omitted name is authoritative.
    if(p.probability!==null||p.unlistedBy||p.fixture?.odds?.size!==0||
       !p.supported||!Number.isInteger(p.games)||p.games<2||!Number.isFinite(p.chance)||p.chance<=0||p.chance>1||
       ['injured','suspended','doubt'].includes(p.status))return p;
    originals.set(p.id,p);
    return {...p,probability:p.chance*100};
  });
  const observed=p=>originals.get(p.id)??p;
  const provisional=projected.players.some(p=>p.fixture?.odds?.size===0&&p.probability===null);
  const own=players.filter(p=>p.own),byId=roles(players);
  let shapes=r.shapes,horizon=purchaseWindow(day),partial=null;
  if(horizon<1)return {status:'incomplete'};
  // Hold the existing vacancies fixed in every comparison. Use the same
  // occupied slots as Mi once, never an invented score for the missing player.
  if(!r.xi){
    const draft=incompleteTeam(own,shapes);
    if(!draft)return {status:'incomplete'};
    const counts=['PT','DF','MC','DL'].map(pos=>draft.lineup.filter(p=>p.position===pos).length);
    shapes=new Map([[draft.formation,counts]]);
    partial={size:draft.lineup.length,gaps:draft.gaps};
    horizon=1;
  }
  const build=()=>strategy({players,shapes,byId,horizon,day,cut:now,method:'schedule'});
  let engine=build();
  function plan(pool,add){
    const group=add?[...pool,add]:pool;
    const xi=bestXI(group,shapes);
    if(!xi)return null;
    const forecast=engine.evaluate(group,xi,add?[add]:[]);
    const sum=horizon===1?xi.total:forecast.sum;
    return Number.isFinite(sum)?{...forecast,xi,sum}:null;
  }
  let stay=plan(own);
  if(!stay&&horizon>1){
    // A later round can lack enough projections even with a valid current XI.
    // Shorten the period for the baseline and every replacement together.
    horizon=1;
    engine=build();
    stay=plan(own);
  }
  if(!stay)return {status:'incomplete'};
  const weeks=[stay.xi,...stay.weeks];
  function points(p){
    const games=engine.estimates.get(p.id)?.games;
    if(horizon===1)return p.base;
    if(games?.length!==horizon-1||games.some(g=>!Number.isFinite(g.normal?.base)))return null;
    return games.reduce((sum,g)=>sum+g.normal.base,p.base);
  }
  const core=[];
  for(const player of stay.xi.lineup){
    const score=points(player);
    if(!ready(player)||!valid(player.clause)||!Number.isFinite(score)||score<=0)continue;
    const appearances=weeks.filter(x=>x.lineup.some(q=>q.id===player.id)).length;
    if(appearances<Math.ceil(horizon*.6))continue;
    const pool=own.filter(p=>p.id!==player.id),without=plan(pool);
    const loss=without?stay.sum-without.sum:null;
    if(loss!==null&&loss<horizon)continue;
    const captain=weeks.filter(x=>x.captain?.id===player.id).length;
    core.push({player,points:score,loss,captain,appearances,pool});
  }
  // A vacancy outranks a measurable loss. Never price an incomplete XI at zero.
  core.sort((a,b)=>Number(b.loss===null)-Number(a.loss===null)||(b.loss??0)-(a.loss??0)||
    b.points-a.points||a.player.id.localeCompare(b.player.id));
  const candidates=[];
  for(const player of players){
    if(player.own||!ready(player))continue;
    const free=player.ownerId===null,cost=free?player.value:player.clause;
    if(!valid(cost)||!free&&!rivals.has(player.ownerId))continue;
    const score=points(player);
    if(Number.isFinite(score))candidates.push({player,points:score,cost,free});
  }
  candidates.sort(byCost);
  const items=core.slice(0,5).map(({pool,...item})=>{
    const {player}=item,peers=[];
    let auction=null;
    for(const q of candidates){
      if(q.player.position!==player.position||q.points<item.points-1)continue;
      if(q.free&&auction)continue;
      const after=plan(pool,q.player);
      const kind=coverage(after,stay);
      const peer={...q,player:observed(q.player),kind,delta:after?after.sum-stay.sum:null,
        alert:byId.get(q.player.id)?.alert,rotation:!!after?.rotation.length};
      if(!q.free)peers.push(peer);
      else if(kind==='match')auction=peer;
    }
    const reliable=peers.filter(q=>q.kind==='match');
    const reference=reliable[0]??null;
    const gap=reference?reference.cost-player.clause:null;
    const risk=!reference?(peers.length?'uncovered':'unknown'):exposure(player.clause,reference.cost);
    const options=reference?reliable:peers.filter(q=>q.kind==='loss');
    return {...item,player:observed(player),reference,gap,risk,auction,peers:options.slice(0,3),
      alternative:peers.find(q=>q.kind==='uncertain'&&(!reference||q.cost<reference.cost))??null};
  });
  const order=['high','medium','uncovered','unknown','low'];
  items.sort((a,b)=>order.indexOf(a.risk)-order.indexOf(b.risk)||(b.gap??0)-(a.gap??0));
  return {status,horizon,partial,items,provisional};
}
