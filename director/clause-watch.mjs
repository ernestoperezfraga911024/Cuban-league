// The private market always starts from the observed squad, before trial sales,
// manual prices or bids. A clause never determines the captain multiplier.
import {bestXI,reprice} from './core.mjs?v=321';
import {roles} from './continuity.mjs?v=286';
import {projectMarket} from './future.mjs?v=319';
import {ready,strategy} from './strategy.mjs?v=319';
import {purchaseWindow} from './purchases.mjs?v=319';

const dayMs=86400000;
const valid=n=>Number.isSafeInteger(n)&&n>0;
const fresh=(at,now,days)=>Number.isFinite(at)&&at>now-days*dayMs&&at<=now+300000;
const levels=['Bajo','Medio','Alto'];
const byCost=(a,b)=>a.cost-b.cost||b.points-a.points||a.player.id.localeCompare(b.player.id);

export function watchStatus(r,now){
  if(r.participantId!==1)return 'hidden';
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
  const {day}=r.round,horizon=purchaseWindow(day);
  if(!r.xi||horizon<1)return {status:'incomplete'};
  const rivals=new Set(market.managers.filter(m=>m.active!==false&&Number.isInteger(m.participantId)&&
    m.participantId>1&&m.participantId<=19).map(m=>m.id));
  const projected=projectMarket({...r,deals:[]},{now,calendar:packet.calendar,health:packet.health,
    priceDays:packet.priceDays,season:market.season});
  // r.players holds the raw model. Reprice every player, including the bench.
  const players=projected.players.map(p=>reprice(p,p.price??p.value));
  const own=players.filter(p=>p.own),byId=roles(players);
  const engine=strategy({players,shapes:r.shapes,byId,horizon,day,cut:now,method:'schedule'});
  function plan(pool,add){
    const group=add?[...pool,add]:pool;
    const xi=bestXI(group,r.shapes);
    if(!xi)return null;
    const forecast=engine.evaluate(group,xi,add?[add]:[]);
    const sum=horizon===1?xi.total:forecast.sum;
    return Number.isFinite(sum)?{...forecast,xi,sum}:null;
  }
  const stay=plan(own);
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
      const peer={...q,kind,delta:after?after.sum-stay.sum:null,
        alert:byId.get(q.player.id)?.alert,rotation:!!after?.rotation.length};
      if(!q.free)peers.push(peer);
      else if(kind==='match')auction=peer;
    }
    const reliable=peers.filter(q=>q.kind==='match');
    const reference=reliable[0]??null;
    const gap=reference?reference.cost-player.clause:null;
    const risk=!reference?(peers.length?'uncovered':'unknown'):exposure(player.clause,reference.cost);
    const options=reference?reliable:peers.filter(q=>q.kind==='loss');
    return {...item,reference,gap,risk,auction,peers:options.slice(0,3),
      alternative:peers.find(q=>q.kind==='uncertain'&&(!reference||q.cost<reference.cost))??null};
  });
  const order=['high','medium','uncovered','unknown','low'];
  items.sort((a,b)=>order.indexOf(a.risk)-order.indexOf(b.risk)||(b.gap??0)-(a.gap??0));
  return {status,horizon,items};
}
