// Server only. The pilot keeps IDs of observed signals, never a budget or a bid.
import {owner,evaluate,marketKinds} from './alerts.mjs';
import {balanceReading} from './advice.mjs';
import {bestXI,reprice} from './core.mjs';
import {projectMarket} from './future.mjs';
import {roles} from './continuity.mjs';
import {strategy,ready} from './strategy.mjs';

const dayMs=86400000;
const valid=n=>Number.isSafeInteger(n)&&n>0;
const fmt=n=>n.toFixed(1).replace('.',',');
const money=n=>n%10000===0?String(n/1e6).replace('.',',')+' M':n.toLocaleString('es-ES')+' €';
const short=name=>String(name).replace(/\s+/g,' ').trim().slice(0,30);
const byCost=(a,b)=>a.cost-b.cost||a.id.localeCompare(b.id);

// Use the gross confirmed sales of each Madrid date, never a rival's balance.
// Retain yesterday to catch a publication across midnight. One crossing per day.
export function collections(packet,prior,managers,quotes,seller=owner){
  const {date,board,kickoff,at}=packet;
  const yesterday=new Date(Date.parse(date)-dayMs).toISOString().slice(0,10);
  const keys=Object.keys(prior||{}).filter(k=>[date,yesterday].includes(k.split('/')[0]));
  const seen=Object.fromEntries(keys.map(k=>[k,true]));
  const groups=new Map(),spent=new Map();
  for(const e of board.events){
    if(![date,yesterday].includes(e.date)||!valid(e.amount)||e.from===e.to||
       !managers.has(e.from)||!managers.has(e.to)||!quotes.has(e.playerId))continue;
    const sale=e.date+'/'+e.from,buy=e.date+'/'+e.to;
    spent.set(buy,(spent.get(buy)||0)+e.amount);
    if(e.from===seller)continue;
    const group=groups.get(sale)||{id:e.from,date:e.date,total:0,positions:new Set()};
    group.total+=e.amount;
    group.positions.add(quotes.get(e.playerId).position);
    groups.set(sale,group);
  }
  const hits=[];
  for(const [key,g] of groups){
    if(!valid(g.total)||g.total<20000000||seen[key])continue;
    seen[key]=true;
    if(!prior)continue;
    const net=g.total-(spent.get(key)||0);
    const stamp=g.date.slice(8)+'/'+g.date.slice(5,7);
    let text=short(managers.get(g.id).name)+' cobró '+money(g.total)+' en cláusulas el '+stamp+'.';
    if(Date.parse(at)<Date.parse(kickoff)-dayMs&&net>0){
      const count=[...quotes.values()].filter(q=>q.ownerId===seller&&valid(q.clause)&&q.clause<=net&&g.positions.has(q.position)).length;
      if(count)text+=' El neto cubriría '+(count===1?'1 cláusula tuya':'cualquiera de '+count+' cláusulas tuyas')+' en esos puestos.';
    }
    hits.push({total:g.total,text});
  }
  hits.sort((a,b)=>b.total-a.total);
  return {seen,lines:hits.map(h=>h.text)};
}

const weeks=plan=>[plan.xi,...plan.weeks];
const risk=['Bajo','Medio','Alto'];
function comparable(plan,target){
  return plan&&plan.sum>=target.sum-1&&risk.includes(plan.risk)&&
    risk.indexOf(plan.risk)<=risk.indexOf(target.risk)&&plan.critical.length<=target.critical.length&&
    plan.fragile.length<=target.fragile.length&&plan.rotation.length<=target.rotation.length;
}

// Same prices, fixture adjustments, eligibility, formations and captain bonuses as Mercado.
// Test one change at a time. Never turn an incomplete reference XI into zero points.
export function opportunities(packet,team,quotes,managers,side){
  const {board}=packet,now=Date.parse(packet.at),capturedAt=Date.parse(packet.marketAt);
  if(team?.participantId!==(side?.id??1)||team.capturedAt!==capturedAt||!team.xi||
    !(team.scoredAt>now-7*dayMs&&team.scoredAt<=now+300000)||!team.players?.length)return null;
  const {day,start,cutoff}=team.round,horizon=Math.min(5,39-day);
  if(day!==packet.day||start!==Date.parse(packet.kickoff)||!(now<start)||horizon<1)return null;
  // Public sides can set a device-specific price filter, never use the private balance.
  const reading=side?null:balanceReading(board.funds,capturedAt,now);
  const budget=side?(side.limit??Number.MAX_SAFE_INTEGER):reading?Math.max(0,reading.value-reading.margin):null;
  const priced=projectMarket({...team,deals:[]},{now,calendar:packet.data?.calendar,
    priceDays:board.priceDays,health:board.health});
  const players=priced.players.map(p=>reprice(p,p.price??p.value));
  if(players.some(p=>!quotes.has(p.id)||quotes.get(p.id).ownerId!==p.ownerId))return null;
  const own=players.filter(p=>p.own),byId=roles(players);
  const engine=strategy({players,shapes:team.shapes,byId,horizon,day,cut:now,method:'schedule'});
  const plan=(pool,add)=>{
    const group=add?[...pool,add]:pool;
    const xi=bestXI(group,team.shapes);
    if(!xi)return null;
    const forecast=engine.evaluate(group,xi,add?[add]:[]);
    const sum=horizon===1?xi.total:forecast.sum;
    return Number.isFinite(sum)?{...forecast,xi,sum}:null;
  };
  const stay=plan(own);
  if(!stay)return null;
  const current=weeks(stay),open=now<cutoff;
  const candidates=[];
  for(const p of players){
    if(p.own||!ready(p)||!engine.estimates.has(p.id))continue;
    const free=p.ownerId===null;
    if(!free&&(!open||!managers.has(p.ownerId)))continue;
    const cost=free?p.value:quotes.get(p.id).clause;
    if(valid(cost))candidates.push({...p,free,cost});
  }
  candidates.sort(byCost);
  const signing=budget!==null?[]:null,protect=open?[]:null;
  const gains=[];
  if(budget>0)for(const q of candidates){
    if(q.cost>budget)break;
    const after=plan(own,q);
    if(after)gains.push({q,after});
  }
  for(const {q,after} of gains){
    const gain=after.sum-stay.sum;
    if(!q.free||gain<3||!['Bajo','Medio'].includes(after.risk))continue;
    const improved=weeks(after).filter((xi,i)=>xi.total>current[i].total+.01&&
      xi.lineup.some(p=>p.id===q.id)).length;
    if(improved<Math.ceil(horizon*.6))continue;
    const peer=gains.find(x=>x.q.id!==q.id&&comparable(x.after,after));
    if(peer&&peer.q.cost<q.cost)continue;
    // With no comparable alternative, don't convert the entire balance into a suggested bid.
    const cap=peer?peer.q.cost:q.cost;
    signing.push({id:q.id,gain,cost:q.cost,text:short(q.name)+' libre · '+money(q.cost)+'. +'+fmt(gain)+
      ' pts estimados, mejora '+improved+' de '+horizon+'. '+(peer?'Tope orientativo '+money(cap)+'.':'Puja sugerida al valor.')+
      (side?' Comprueba saldo y subasta.':' Comprueba la subasta.')});
  }
  signing?.sort((a,b)=>b.gain-a.gain||byCost(a,b));
  if(open)for(const p of stay.xi.lineup){
    const clause=quotes.get(p.id).clause;
    if(!valid(clause)||!ready(p))continue;
    const pool=own.filter(x=>x.id!==p.id),without=plan(pool);
    if(without&&stay.sum-without.sum<3)continue;
    // Include the bench, free agents at their base price and *all* legal changes
    // of formation. The first qualifying replacement is the cheapest one.
    let replacement;
    const peer=candidates.find(q=>{
      replacement=plan(pool,q);
      return comparable(replacement,stay);
    });
    if(!peer||peer.cost-clause<2000000||peer.cost*10<clause*13)continue;
    const reshaped=weeks(replacement).some((xi,i)=>xi.formation!==current[i].formation);
    const change=reshaped?' Cambia el esquema.':p.position!==peer.position?' Reorganiza el once.':'';
    protect.push({id:p.id,gap:peer.cost-clause,text:'Protege a '+short(p.name)+' ('+p.position+'). Cláusula de '+money(clause)+
      '. Para mantener la proyección, la opción más barata es '+short(peer.name)+' ('+peer.position+') por '+
      money(peer.cost)+(peer.free?' de base.':'.')+change});
  }
  protect?.sort((a,b)=>b.gap-a.gap||a.id.localeCompare(b.id));
  return {day,signing,protect};
}

export function evaluatePilot(previous,packet,team,enabled,side){
  const next=evaluate(previous,packet,team,enabled,side);
  const old=previous?.market,board=packet.board,now=Date.parse(packet.at),capture=Date.parse(packet.marketAt);
  if(old)next.state.market=old;
  const notices=[],checks={cash:false,sports:false,budget:false};
  try{
    if(board&&capture>now-dayMs&&capture<=now+300000&&(!old||capture>=old.at)&&
      Array.isArray(board.players)&&board.players.length&&Array.isArray(board.events)){
      const managers=new Map(board.managers.filter(m=>m.active!==false&&Number.isInteger(m.participantId)&&
        m.participantId>=1&&m.participantId<=19).map(m=>[m.id,m]));
      const quotes=new Map(board.players.map(p=>[p.id,p]));
      if(managers.get(side?.managerId??owner)?.participantId!==(side?.id??1)||quotes.size!==board.players.length)throw Error('market_identity');
      const cash=collections(packet,old?.cash,managers,quotes,side?.managerId);
      const state=next.state.market={...old,at:capture,cash:cash.seen};
      checks.cash=true;
      if(enabled.includes('windfall')&&cash.lines.length){
        notices.push(...cash.lines.slice(0,3));
        if(cash.lines.length===4)notices.push('Otro rival alcanzó los 20 M.');
        if(cash.lines.length>4)notices.push('Otros '+(cash.lines.length-3)+' rivales alcanzaron los 20 M.');
      }
      const signals=opportunities(packet,team,quotes,managers,side);
      if(signals){
        checks.sports=true;checks.budget=!side&&!!signals.signing;
        for(const type of marketKinds){
          const hits=signals[type];
          if(!hits)continue;
          const prior=old?.[type],seen=new Set(prior?.day===signals.day?prior.ids:[]);
          const fresh=hits.filter(h=>!seen.has(h.id));
          if(prior&&fresh.length&&enabled.includes(type)){
            const extra=fresh.length>1?' (+'+(fresh.length-1)+' más)':'';
            notices.unshift(fresh[0].text+extra);
          }
          for(const h of fresh)seen.add(h.id);
          state[type]={day:signals.day,ids:[...seen]};
        }
      }
    }
  }catch{
    // An unavailable market model must never interrupt the original six alerts.
    checks.incomplete=true;
  }
  return {...next,lines:[...next.lines,...notices],marketOnly:!!notices.length&&!next.lines.length,checks};
}
