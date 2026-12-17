import {reprice} from './core.mjs?v=313';

const valid=n=>Number.isSafeInteger(n)&&n>=0;
const day=86400000;
export function optionsFor(r){
  const players=new Map([...r.own,...r.deals].map(p=>[p.id,p]));
  for(const p of r.players)if(!players.has(p.id)&&p.premiums)players.set(p.id,reprice(p,p.price??p.value));
  return players;
}

// Only unambiguous movements consistent with the present owner can be suggested.
// A sale followed by a repurchase is never credited twice.
export function movements(r,market,players=optionsFor(r)){
  const owner=market.managers.find(m=>m.participantId===r.participantId)?.id;
  if(!owner)return [];
  const used=new Set(),events=[];
  for(const e of market.history?.events||[]){
    const p=players.get(e.playerId);
    if(!p||!valid(e.amount)||!e.amount||!/^\d{4}-\d\d-\d\d$/.test(e.date))continue;
    const date=Date.parse(e.date);
    if(!Number.isFinite(date)||date>r.capturedAt||r.capturedAt-date>31*day)continue;
    if(e.from===e.to||!(p.own?e.to===owner:e.from===owner))continue;
    if(!p.own&&p.ownerId!==e.to)continue;
    events.push({id:p.id,date:e.date,kind:p.own?'in':'out',amount:e.amount});
  }
  return events.sort((a,b)=>b.date.localeCompare(a.date)).filter(e=>{
    if(used.has(e.id))return false;
    used.add(e.id);
    return true;
  });
}

// Amounts are integer euros. "current" already reflects all settled operations.
// "prior" is an explicit manual reconstruction, never inferred from a bank balance.
export function scenario(r,{cash,income=0,reserve=0,margin=0,prior=false,rewind=false,moves=[],keep=[]}){
  if(!Number.isSafeInteger(cash)||![income,reserve,margin].every(valid))
    return {error:'Revisa el saldo, los cobros y la reserva. Usa millones, por ejemplo 9,906.'};
  const players=optionsFor(r),seen=new Set(),out=[],purchased=[],pending=[],sales=[];
  let received=0,spent=0,future=0;
  for(const m of moves){
    const p=players.get(m.id);
    if(!p||seen.has(p.id))return {error:'Revisa las operaciones repetidas o sin jugador.'};
    seen.add(p.id);
    if(!valid(m.amount))return {error:'Revisa el importe de '+p.name+'.'};
    if(m.kind==='out'&&!p.own){out.push(p);received+=m.amount;}
    else if(m.kind==='in'&&p.own){
      purchased.push({...p,own:false,owner:null,ownerId:null,free:false,replay:true,cost:m.amount});
      spent+=m.amount;
    }else if(p.own&&(m.kind==='loss'||m.kind==='sale')){
      (m.kind==='loss'?pending:sales).push(p);future+=m.amount;
    }else return {error:'La plantilla ha cambiado. Revisa el movimiento de '+p.name+'.'};
  }
  if([...sales,...pending,...(rewind?purchased:[])].some(p=>keep.includes(p.id)))
    return {error:'Quita la marca de intocable a los jugadores que salen.'};
  const without=(list,items)=>list.filter(p=>!items.some(q=>q.id===p.id));
  const previous=without(r.own,purchased);
  const original=[...previous,...out];
  const weakened=without(previous,pending);
  const current=r.own;
  const pool=without(rewind?previous:current,[...pending,...sales]);
  const budget=cash-margin+income-reserve+future+(prior?received-spent:0)+(rewind?spent:0);
  if(!Number.isSafeInteger(budget))return {error:'Importe fuera de rango.'};
  return {r:rewind?{...r,own:previous,deals:[...r.deals,...purchased]}:r,
    original,weakened,current,pool,budget,received,spent,future,excluded:out.map(p=>p.id)};
}
