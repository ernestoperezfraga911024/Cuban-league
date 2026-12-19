// A published probability concerns one match. This second indicator is a
// per-match estimate of starting for the two matches AFTER that one.
const started=g=>g.role==='s';
export function continuity(p){
  // decode() already orders by kickoff and removes duplicate matchdays.
  const events=(p.history||[]).filter(g=>['s','b','x'].includes(g.role));
  // Keep the full sequence for teammate absences and reserve scoring.
  const available=events.filter(g=>!g.forced);
  const n=available.length,starts=available.filter(started).length;
  const last=available.slice(-4),recent=last.filter(started).length;
  const rate=n?starts/n:null;
  const known=n>=5&&available.filter(g=>g.role!=='x').length>=2;
  const estimate=known&&!p.unlistedBy&&!['injured','suspended','doubt'].includes(p.status)&&Number.isFinite(p.probability)&&p.probability>=0&&p.probability<=100?
    (.75*p.probability+25*rate)/100:null;
  const usual=n>=8&&rate>=.6;
  const title=!known?'Pocos datos':usual&&recent>=2?'Habitual':usual?'Menos titularidades':
    recent>=3?'En ascenso':rate<.4?'Ocasional':'Rotación';
  return {events,n,starts,rate,usual,recent,last:last.length,estimate,title};
}
const health={injured:'lesionado',suspended:'sancionado',doubt:'en duda'};
function compare(self,other,q){
  if(!other.usual)return null;
  const absence=health[q.status]||(q.unlistedBy?'fuera de los pronósticos':
    Number.isFinite(q.probability)&&q.probability<=35?'con baja previsión de titularidad':null);
  if(!absence)return null;
  // Only compare matched observations for the same club. The position
  // alone never establishes that two players compete for the same place.
  let withN=0,withStarts=0,withoutN=0,withoutStarts=0;
  for(const g of self.events){
    if(g.forced)continue;
    const h=other.events.find(h=>h.day===g.day&&h.at===g.at);
    if(!h)continue;
    if(started(h)){withN++;if(started(g))withStarts++;}
    else{withoutN++;if(started(g))withoutStarts++;}
  }
  const gap=withoutStarts/withoutN-withStarts/withN;
  if(withN<4||withoutStarts<2||withStarts/withN>.45||gap<.35)return null;
  return {name:q.name,absence,withN,withStarts,withoutN,withoutStarts,gap};
}

export function roles(players){
  const all=new Map(players.map(p=>[p.id,continuity(p)]));
  for(const p of players){
    const r=all.get(p.id);
    let alert=null;
    if(r.n>=6&&p.team&&p.position){
      for(const q of players){
        if(p.id===q.id||p.team!==q.team||p.position!==q.position)continue;
        const candidate=compare(r,all.get(q.id),q);
        if(candidate&&(!alert||candidate.gap>alert.gap))alert=candidate;
      }
    }
    r.alert=alert;
    if(alert)r.title='Posible relevo';
    r.stable=r.usual&&r.recent>=2&&!alert;
  }
  return all;
}
