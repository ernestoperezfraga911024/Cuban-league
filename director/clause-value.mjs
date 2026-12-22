// Compare only observed release clauses. No budget, simulated price, captain
// bonus, manager's formation or proposed transfer feeds the football rating.
import {compatibleRoles} from './clause-watch.mjs?v=347';
const mean=values=>values.reduce((sum,n)=>sum+n,0)/values.length;
const median=values=>{
  const sorted=[...values].sort((a,b)=>a-b);
  return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;
};
const positions=['PT','DF','MC','DL'];
const band=.6,roleBand=.15;
function warning(p,last,rate,starts){
  if(p.status==='suspended')return 'Sancionado';
  if(p.injury||p.status==='injured')return 'Lesionado';
  if(p.status==='doubt')return 'En duda';
  if(p.unlistedBy)return 'Fuera de los pronósticos';
  if(Number.isFinite(p.probability)&&p.probability<60)return 'Titularidad prevista del '+p.probability+' %';
  if(last?.forced&&p.status!=='available'&&!Number.isFinite(p.probability))
    return 'Baja en J'+last.day+' · Revisar regreso';
  if(rate<.6||starts<2)return 'Poca continuidad';
  return '';
}
function profile(p){
  // The shared Mister decoder orders by actual kickoff and distinguishes
  // unavailable (forced), not fielded (x), missing (u) and a real zero.
  const history=p.history||[];
  const events=history.filter(g=>!g.forced&&(g.role==='x'||
    (g.role==='s'||g.role==='b')&&Number.isFinite(g.base)));
  const played=events.filter(g=>g.role!=='x');
  if(played.length<5)return null;
  const cap=Math.max(0,median(played.map(g=>g.base))+4);
  const points=events.map(g=>g.role==='x'?0:Math.min(g.base,cap));
  const average=mean(points),recent=mean(points.slice(-5)),middle=median(points);
  const started=g=>g.role==='s';
  const starts=events.filter(started).length,rate=starts/events.length;
  const last=events.slice(-4).filter(started).length;
  return {p,level:.5*average+.25*recent+.25*middle,average,recent,middle,
    rate,starts,n:events.length,played:played.length,last,warning:warning(p,history.at(-1),rate,last)};
}
const byValue=(a,b)=>b.discount-a.discount||b.saving-a.saving||b.level-a.level||a.p.id.localeCompare(b.p.id);
export function compareClauses(r,market){
  const active=market.managers.filter(m=>m.active!==false&&Number.isInteger(m.participantId)&&m.participantId>=1&&m.participantId<=19);
  const owners=new Set(active.map(m=>m.id));
  const selected=active.filter(m=>m.participantId===r.participantId);
  if(selected.length!==1||!selected[0].id||owners.size!==active.length||
     r.players.some(p=>p.own!==(p.ownerId===selected[0].id)))return null;
  const priced=r.players.filter(p=>p.ownerId&&owners.has(p.ownerId)&&positions.includes(p.position)&&
    Number.isSafeInteger(p.clause)&&p.clause>0);
  const pool=priced.map(profile).filter(Boolean);
  const items=[];
  let comparable=0;
  for(const x of pool){
    // Rank neighbours before inspecting prices. An outlandish clause must
    // never buy a place in the peer group or dominate its median.
    const distance=y=>Math.abs(y.level-x.level)/band+Math.abs(y.rate-x.rate)/roleBand;
    const peers=pool.filter(y=>y.p.id!==x.p.id&&compatibleRoles(x.p,y.p)&&
      Math.abs(y.level-x.level)<=band+1e-9&&Math.abs(y.rate-x.rate)<=roleBand+1e-9)
      .sort((a,b)=>distance(a)-distance(b)||a.p.id.localeCompare(b.p.id)).slice(0,7);
    if(peers.length<3)continue;
    comparable++;
    const reference=Math.round(median(peers.map(y=>y.p.clause)));
    const saving=reference-x.p.clause;
    if(saving<=0)continue;
    peers.sort((a,b)=>a.p.clause-b.p.clause||a.p.id.localeCompare(b.p.id));
    items.push({...x,peers,reference,saving,discount:saving/reference});
  }
  return {total:priced.length,measured:pool.length,comparable,items:items.sort(byValue)};
}
