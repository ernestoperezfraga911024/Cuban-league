// A note is one rated Mister DF start, never a substitute or an unused player.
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
function leaders(players,team){
  const ranked=players.filter(p=>p.team===team&&['DL','MC'].includes(p.position)&&
    p.history?.some(rated)).map(p=>({p,total:p.history.reduce((n,g)=>n+(g.base??0),0)}))
    .sort((a,b)=>b.total-a.total||a.p.id.localeCompare(b.p.id)).map(x=>x.p);
  // Keep the same three reference players across injuries and rotations this season.
  // Never silently replace an absent reference with a fit reserve in the comparison.
  const primary=team==='fc-barcelona'?['48657','52375','22547'].map(id=>ranked.find(p=>p.id===id)).filter(Boolean):ranked.slice(0,3);
  const support=ranked.filter(p=>!primary.includes(p)&&p.probability>=60&&
    !['injured','suspended'].includes(p.status)).slice(0,3);
  return {primary,support};
}
const describe=p=>({name:p.name,status:p.status,probability:p.probability??null});
function against(players,df,home,opponent){
  const {primary,support}=leaders(players,opponent);
  const same=df.filter(g=>g.home===home);
  const matches=same.filter(g=>g.opponent===opponent);
  const full=[],rotation=[];
  if(primary.length===3){
    const roles=primary.map(p=>new Map(p.history.filter(g=>g.home===!home).map(g=>[key(g)+'/'+g.opponent,g.role])));
    for(const g of matches){
      const values=roles.map(m=>m.get(key(g)+'/'+g.club));
      if(values.every(v=>v==='s'))full.push(g);
      else if(values.every(v=>['s','b','x'].includes(v)))rotation.push(g);
    }
  }
  return {home,opponent,against:sample(matches),rest:sample(same.filter(g=>g.opponent!==opponent)),
    primary:primary.map(describe),support:support.map(describe),full:sample(full),rotation:sample(rotation)};
}
export function defenseContext(r,cache=new Map()){
  if(!r?.scoredAt||!r.players?.length||!r.own?.length)return [];
  const defenders=r.own.filter(p=>p.position==='DF'&&p.fixture?.opponent&&typeof p.fixture.home==='boolean');
  if(!defenders.length)return [];
  if(!cache.has('starts')){
    // As in projection, a newly promoted player may not have a catalogue ID.
    // Keep verified scores and infer a club only when the market maps it uniquely.
    const clubs=new Map();
    for(const p of r.players)if(p.team&&p.club)
      clubs.set(p.club,clubs.has(p.club)&&clubs.get(p.club)!==p.team?null:p.team);
    cache.set('starts',r.players.filter(p=>p.position==='DF')
      .flatMap(p=>(p.history||[]).filter(rated).map(g=>({...g,club:p.team||clubs.get(p.club)}))));
  }
  const starts=cache.get('starts');
  return defenders.map(p=>{
    const {home,opponent}=p.fixture;
    const k=opponent+'/'+home;
    if(!cache.has(k))cache.set(k,against(r.players,starts,home,opponent));
    return {id:p.id,name:p.name,rival:p.rival||opponent,probability:p.probability??null,status:p.status,
      personal:sample((p.history||[]).filter(g=>rated(g)&&g.home===home)),
      team:sample(starts.filter(g=>g.home===home&&g.club===p.team)),...cache.get(k)};
  });
}
