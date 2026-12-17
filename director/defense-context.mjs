// A note is one rated Mister start, never a substitute or an unused player.
// All history has already gone through the season, date and fixture checks in projection.
const rated=g=>g.role==='s'&&Number.isFinite(g.base);
function sample(items){
  const n=items.length;
  if(!n)return null;
  return {n,games:new Set(items.map(g=>key(g)+'/'+g.opponent+'/'+g.home)).size,
    mean:+(items.reduce((sum,g)=>sum+g.base,0)/n).toFixed(2),
    zeroOrLess:items.filter(g=>g.base<=0).length,negative:items.filter(g=>g.base<0).length};
}
const key=g=>g.at+'/'+g.day;
function leaders(players,team,position){
  const positions=position==='DL'?['PT','DF']:position==='MC'?['MC']:['DL','MC'];
  const ranked=players.filter(p=>p.team===team&&positions.includes(p.position)&&
    p.history?.some(rated)).map(p=>({p,total:p.history.reduce((n,g)=>n+(g.base??0),0)}))
    .sort((a,b)=>b.total-a.total||a.p.id.localeCompare(b.p.id)).map(x=>x.p);
  // Keep the same three reference players across injuries and rotations this season.
  // Never silently replace an absent reference with a fit reserve in the comparison.
  const primary=position==='DL'?
    [...ranked.filter(p=>p.position==='PT').slice(0,1),...ranked.filter(p=>p.position==='DF').slice(0,2)]:
    team==='fc-barcelona'&&position!=='MC'?
      ['48657','52375','22547'].map(id=>ranked.find(p=>p.id===id)).filter(Boolean):ranked.slice(0,3);
  const support=ranked.filter(p=>!primary.includes(p)&&p.probability>=60&&
    !['injured','suspended'].includes(p.status)).slice(0,3);
  return {primary,support};
}
const describe=p=>({name:p.name,status:p.status,probability:p.probability??null});
function paired(matches,rest){
  const byPlayer=new Map();
  for(const g of rest){
    if(!byPlayer.has(g.id))byPlayer.set(g.id,[]);
    byPlayer.get(g.id).push(g.base);
  }
  let n=0,worse=0,before=0,faced=0;
  for(const g of matches){
    const other=byPlayer.get(g.id);
    if(!g.id||!other||other.length<2)continue;
    const average=other.reduce((a,b)=>a+b,0)/other.length;
    n++;before+=average;faced+=g.base;worse+=Number(g.base<average);
  }
  return n?{n,worse,against:+(faced/n).toFixed(2),rest:+(before/n).toFixed(2)}:null;
}
function against(players,starts,home,opponent,position,comparePeers){
  const {primary,support}=leaders(players,opponent,position);
  const same=starts.filter(g=>g.home===home);
  const matches=same.filter(g=>g.opponent===opponent);
  const rest=same.filter(g=>g.opponent!==opponent);
  const full=[],rotation=[];
  if(primary.length===3){
    const roles=primary.map(p=>new Map(p.history.filter(g=>g.home===!home).map(g=>[key(g)+'/'+g.opponent,g.role])));
    for(const g of matches){
      const values=roles.map(m=>m.get(key(g)+'/'+g.club));
      if(values.every(v=>v==='s'))full.push(g);
      else if(values.every(v=>['s','b','x'].includes(v)))rotation.push(g);
    }
  }
  return {home,opponent,against:sample(matches),rest:sample(rest),
    ...(comparePeers?{paired:paired(matches,rest)}:{}),
    primary:primary.map(describe),support:support.map(describe),full:sample(full),rotation:sample(rotation)};
}
export function defenseContext(r,cache=new Map()){
  return positionContext(r,'DF',cache,false);
}
export function positionContext(r,position,cache=new Map(),comparePeers=true){
  if(!r?.scoredAt||!r.players?.length||!r.own?.length)return [];
  const roster=r.own.filter(p=>p.position===position&&p.fixture?.opponent&&typeof p.fixture.home==='boolean');
  if(!roster.length)return [];
  const index='starts/'+position;
  if(!cache.has(index)){
    // As in projection, a newly promoted player may not have a catalogue ID.
    // Keep verified scores and infer a club only when the market maps it uniquely.
    const clubs=new Map();
    for(const p of r.players)if(p.team&&p.club)
      clubs.set(p.club,clubs.has(p.club)&&clubs.get(p.club)!==p.team?null:p.team);
    cache.set(index,r.players.filter(p=>p.position===position)
      .flatMap(p=>(p.history||[]).filter(rated).map(g=>({...g,id:p.id,club:p.team||clubs.get(p.club)}))));
  }
  const starts=cache.get(index);
  return roster.map(p=>{
    const {home,opponent}=p.fixture;
    const k=[opponent,home,position,comparePeers].join('/');
    if(!cache.has(k))cache.set(k,against(r.players,starts,home,opponent,position,comparePeers));
    return {id:p.id,name:p.name,rival:p.rival||opponent,probability:p.probability??null,status:p.status,
      personal:sample((p.history||[]).filter(g=>rated(g)&&g.home===home)),
      team:sample(starts.filter(g=>g.home===home&&g.club===p.team)),...cache.get(k)};
  });
}
