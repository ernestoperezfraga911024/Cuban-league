// Slots run from the goalkeeper upwards, left to right from the team's perspective.
// The provider's lineup enumeration is NOT a set of pitch coordinates.
export const layouts={
  '4-2-3-1':'POR LI DCI DCD LD PI PD EI MP ED DC',
  '4-3-1-2':'POR LI DCI DCD LD II P ID MP DLI DLD',
  '3-5-1-1':'POR DCI C DCD CAI II P ID CAD MP DC',
  '4-3-3':'POR LI DCI DCD LD II P ID EI DC ED',
  '4-4-2':'POR LI DCI DCD LD MI PI PD MD DLI DLD',
  '3-4-2-1':'POR DCI C DCD CAI PI PD CAD MPI MPD DC',
  '3-4-1-2':'POR DCI C DCD CAI PI PD CAD MP DLI DLD',
  '3-5-2':'POR DCI C DCD CAI II P ID CAD DLI DLD'
};
const roles=Object.fromEntries(Object.entries(layouts).map(([k,v])=>[k,v.split(' ')]));
export const names={
  POR:'Portero',LI:'Lateral izquierdo',LD:'Lateral derecho',DCI:'Central izquierdo',
  C:'Central',DCD:'Central derecho',CAI:'Carrilero izquierdo',CAD:'Carrilero derecho',
  PI:'Pivote izquierdo',P:'Pivote',PD:'Pivote derecho',II:'Interior izquierdo',ID:'Interior derecho',
  MI:'Volante izquierdo',MD:'Volante derecho',MP:'Mediapunta',MPI:'Mediapunta izquierdo',
  MPD:'Mediapunta derecho',EI:'Extremo izquierdo',ED:'Extremo derecho',
  DC:'Delantero centro',DLI:'Delantero izquierdo',DLD:'Delantero derecho'
};
export const zones=shape=>roles[shape];
export const lineOf=z=>z==='POR'?'PT':['LI','DCI','C','DCD','LD'].includes(z)?'DF':
  ['DC','DLI','DLD'].includes(z)?'DL':'MC';
// Normalized coordinates on confirmed fields. Accept a formation only if all
// eleven shirts have unique positions in a recognized layout.
const pitch={
  POR:[50,87],LI:[11,66],LD:[89,66],DCI:[32,70],DCD:[68,70],C:[50,72],
  CAI:[11,55],CAD:[89,55],P:[50,56],PI:[32,48],PD:[68,48],II:[26,42],ID:[74,42],
  MI:[11,33],MD:[89,33],MP:[50,34],MPI:[27,29],MPD:[73,29],EI:[11,27],ED:[89,27],
  DC:[50,18],DLI:[32,18],DLD:[68,18]
};
export function pitchField(points){
  if(!Array.isArray(points)||points.length!==11||points.some(a=>!Array.isArray(a)||a.length!==3||
    typeof a[0]!=='string'||!a[0]||!a.slice(1).every(Number.isFinite))||new Set(points.map(p=>p[0])).size!==11)return;
  for(const [shape,zs] of Object.entries(roles)){
    const ids=[];
    for(const z of zs){
      const [x,y]=z==='DCI'&&shape[0]==='3'?[23,69]:z==='DCD'&&shape[0]==='3'?[76,69]:pitch[z];
      const matches=points.filter(([,u,v])=>Math.abs(u-x)<=2&&(Math.abs(v-y)<=2||
        (shape==='3-4-1-2'&&(z==='CAI'||z==='CAD')&&v===33)));
      if(matches.length!==1)break;
      ids.push(matches[0][0]);
    }
    if(new Set(ids).size===11)return {shape,ids};
  }
}
export function validField(field,roster,official){
  const f=field?.ids;
  if(!Object.hasOwn(roles,field?.shape)||!Array.isArray(f)||f.length!==11||new Set(f).size!==11)return false;
  const people=f.map(id=>roster.find(p=>p.id===id));
  if(!people.every((p,i)=>p&&(p.position==='PT')===(i===0)&&(!official||official.has(p.id))))return false;
  // Quarantine contradictory provider diagrams (e.g. keeper in midfield,
  // or a forward at full-back and a defender at centre-forward together).
  const zs=roles[field.shape];
  return !(people.some((p,i)=>p.position==='DL'&&lineOf(zs[i])==='DF')&&
           people.some((p,i)=>p.position==='DF'&&lineOf(zs[i])==='DL'));
}
const families=['POR','LI CAI','LD CAD','DCI C DCD','PI P PD','II ID','MI EI','MD ED','MPI MP MPD','DLI DC DLD']
  .map(s=>s.split(' '));
const group=Object.fromEntries(families.flatMap((zs,i)=>zs.map(z=>[z,i])));
export const likeRole=(a,b)=>!!a&&!!b&&group[a]===group[b];
const links=['PI II','PD ID','P II','P ID','II MP','ID MP','II MPI','ID MPD','CAI MI','CAD MD',
  'EI MPI','ED MPD','EI MI','ED MD','EI DLI','ED DLD','MPI DLI','MPD DLD','MP DC'];
const adjacent=new Set(links.flatMap(s=>[s,s.split(' ').reverse().join(' ')]));
function closeness(a,b){
  if(a===b)return 1;
  if(likeRole(a,b))return group[a]===3||group[a]===4||group[a]===9 ? .83 : .74;
  if(adjacent.has(a+' '+b))return .5;
  return 0;
}
// Weight the current coach's assignments most. A new coach resets the hierarchy,
// but the club's older positional evidence still describes where a player can play.
export function roleProfile(id,history,games){
  const obs=[],from=history.length-games.length;
  for(let i=0;i<history.length;i++){
    const r=history[i].rows.get(id);
    if(!r?.s||!r.zone)continue;
    const age=history.length-1-i;
    obs.push([r.zone,(i<from ? .18 : 1)*(age<4?2.2:age<9?1.4:.8)]);
  }
  const scores=new Map();
  for(const [z,w] of obs)scores.set(z,(scores.get(z)||0)+w);
  const main=[...scores].reverse().sort((a,b)=>b[1]-a[1])[0]?.[0];
  return {obs,main};
}
function fit(p,z){
  if(!p.obs.length)return p.pos===lineOf(z) ? .20 : 0;
  let sum=0,total=0,best=0;
  for(const [v,w] of p.obs){
    const c=closeness(v,z);
    sum+=w*c;total+=w;best=Math.max(c,best);
  }
  return .62*sum/total+.38*best;
}
// Minimum-cost rectangular assignment. One distinct player per role, optimized
// over the whole field so a versatile full-back cannot displace two starters.
function assign(costs){
  const n=costs.length,m=costs[0].length;
  if(m<n)return;
  const u=Array(n+1).fill(0),v=Array(m+1).fill(0),p=Array(m+1).fill(0),way=Array(m+1);
  for(let i=1;i<=n;i++){
    p[0]=i;
    let col=0;
    const min=Array(m+1).fill(Infinity),used=Array(m+1).fill(false);
    do{
      used[col]=true;
      const row=p[col];let d=Infinity,next;
      for(let j=1;j<=m;j++)if(!used[j]){
        const c=costs[row-1][j-1]-u[row]-v[j];
        if(c<min[j]){min[j]=c;way[j]=col}
        if(min[j]<d){d=min[j];next=j}
      }
      for(let j=0;j<=m;j++)if(used[j]){u[p[j]]+=d;v[j]-=d}else min[j]-=d;
      col=next;
    }while(p[col]);
    do{const last=way[col];p[col]=p[last];col=last}while(col!==0);
  }
  const result=[];
  for(let j=1;j<=m;j++)if(p[j])result[p[j]-1]=j-1;
  return result;
}
export function positionalXI(squad,games){
  const fields=games.filter(g=>g.field).slice(-10).reverse();
  if(!fields.length)return;
  const options=new Map();
  for(const [i,g] of fields.entries())options.set(g.shape,(options.get(g.shape)||0)+(i<4?1.5:1));
  const players=squad.filter(p=>p.n).sort((a,b)=>a.id.localeCompare(b.id));
  let best;
  for(const [shape,n] of options){
    const zs=zones(shape);
    const costs=zs.map(z=>players.map(p=>{
      if((z==='POR')!==(p.base==='PT'))return 10000;
      const suitability=fit(p,z);
      const invalid=suitability===0;
      // A change in shirt order, a single good rating or a higher start count
      // cannot on its own put a player into an unrelated position.
      return (invalid?260:0)+78*(1-suitability)-p.rank+(p.for?14:0);
    }));
    const indexes=assign(costs);
    if(!indexes||indexes.some((j,i)=>costs[i][j]>150))continue;
    const score=n*12-indexes.reduce((s,j,i)=>s+costs[i][j],0);
    if(!best||score>best.score)best={shape,score,xi:indexes.map(j=>players[j]),estimated:false};
  }
  return best;
}
