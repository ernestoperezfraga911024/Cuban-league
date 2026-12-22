import {roles} from './continuity.mjs?v=286';
import {compare} from './lineups.mjs?v=344';
import {reliability} from './evidence.mjs?v=303';

const mean=a=>a.reduce((n,v)=>n+v,0)/a.length;
const round=v=>Math.round(v*10)/10;
function add(map,k,value){
  if(!map.has(k))map.set(k,[]);
  map.get(k).push(value);
}
const style={PT:[0,'tiros a puerta'],DF:[1,'centros'],MC:[2,'entradas'],DL:[3,'tiros en el área concedidos']};
const labels={penalties:'Penaltis',direct_free_kicks:'Faltas directas',wide_free_kicks:'Faltas laterales'};

// Shared once across all participants. Standings, balances and other managers'
// choices never enter a player's sporting profile.
export function context(r,forecasts,feed,now){
  const kickoffs=new Map(),pool=new Map(),opponents=new Map(),sources=new Map(),games=new Map();
  const form=roles(r.players);
  for(const p of r.players){
    for(const g of p.history||[]){
      if(!Number.isFinite(g.base))continue;
      if(['b','s'].includes(g.role))add(pool,p.position+'/'+g.role,g);
      if(g.role==='s'){
        add(opponents,p.position+'/'+g.home,g.base);
        add(opponents,p.position+'/'+g.home+'/'+g.opponent,g.base);
      }
    }
  }
  for(const f of forecasts){
    const fixture=r.round.clubs.get(f.team);
    if(!fixture||f.season!=='2026-27'||f.status!=='published'||f.matchday!==r.round.day||
      f.home!==(fixture.home?f.team:fixture.opponent)||f.away!==(fixture.home?fixture.opponent:f.team))continue;
    kickoffs.set(f.team,Date.parse(f.kickoff_at));
    for(const p of [...f.players,...(f.candidates||[])]){
      if(fixture.odds.get(p.id)===p.probability)sources.set(f.team+'/'+p.id,p.source_summary||[]);
    }
  }
  const cutoff=Math.min(now,r.round.start,r.scoredAt||now);
  for(const g of feed?.games||[]){
    if(g.at+7200000>=cutoff||g.day===r.round.day||cutoff-g.at>70*86400000)continue;
    for(const team of [g.home,g.away])add(games,team,{day:g.day,at:g.at,home:g.home===team,
      opponent:g.home===team?g.away:g.home,...g.sides[team]});
  }
  for(const group of games.values())group.sort((a,b)=>a.at-b.at);
  const pieces=feed?.pieces;
  const duties=pieces&&pieces.at<=now+300000&&now-pieces.at<=48*3600000?pieces.result:{};
  return {kickoffs,pool,opponents,sources,games,form,duties,groups:feed?.groups,players:r.players};
}
export function minutes(p,games){
  const apps=[];
  const known=(p.history||[]).filter(g=>['s','b','x'].includes(g.role)).slice(-6);
  for(const g of known){
    const sheet=games.find(m=>m.day===g.day&&m.opponent===g.opponent&&m.at===g.at&&g.home===m.home);
    const record=sheet?.players[p.id];
    if(!record||!['s','b'].includes(g.role)||(record[1]==='B')!==(g.role==='b'))continue;
    const [mins,line,pen,exit]=record;
    apps.push({mins,line,pen,exit,at:g.at,day:g.day});
  }
  const regular=apps.filter(a=>!a.exit&&a.line!=='B'),bench=apps.filter(a=>!a.exit&&a.line==='B');
  const typical=a=>a.length>=2?Math.round(mean(a.map(v=>v.mins))):null;
  const starting=typical(regular),later=typical(bench),s=p.scenarios;
  const estimate=s&&(!s.start||starting!==null)&&(!s.sub||later!==null)?
    Math.round((starting||0)*s.start+(later||0)*s.sub):null;
  const last=regular.slice(-2),older=regular.slice(0,-2);
  const shift=older.length>=2&&last[0].line===last[1].line&&older.slice(-2).every(a=>a.line===older.at(-1).line&&a.line!==last[0].line)?
    [older.at(-1).line,last[0].line]:null;
  const latest=apps.at(-1);
  return {starting,later,estimate,starts:regular.length,subs:bench.length,shift,pen:apps.some(g=>g.pen),
    early:regular.length>=3&&regular.slice(-3).filter(g=>g.mins<65).length>=2,
    injury:!!latest&&latest.exit==='injury'&&latest.at===known.at(-1).at,
    last:latest?[latest.day,latest.mins,latest.line]:null,
    load:apps.filter(g=>g.at>=p.kickoff-7*86400000).reduce((n,g)=>n+g.mins,0)};
}
function matchup(p,c){
  if(!p.fixture||!style[p.position])return null;
  const {opponent,home}=p.fixture,key=p.position+'/'+home;
  const against=c.opponents.get(key+'/'+opponent)||[],all=c.opponents.get(key)||[];
  const [i,label]=style[p.position];
  const stat=g=>g.stats[i];
  const faced=(c.games.get(opponent)||[]).filter(g=>g.home!==home&&Number.isFinite(stat(g))).slice(-5);
  const reference=[...c.games.values()].flat().filter(g=>g.home!==home&&Number.isFinite(stat(g)));
  const trend=faced.length>=3&&reference.length>=20?{label,n:faced.length,value:round(mean(faced.map(stat))),league:round(mean(reference.map(stat)))}:null;
  const points=against.length>=8&&all.length>=30?{n:against.length,value:round(mean(against)),league:round(mean(all))}:null;
  return {points,trend};
}
function dependency(p,c){
  const role=c.form.get(p.id);
  if(role?.alert)return {...role.alert,returning:false};
  if(!role||role.n<6)return null;
  for(const q of c.players){
    const other=c.form.get(q.id);
    if(q.team!==p.team||p.id===q.id||q.position!==p.position||!other?.usual||q.chance<.7||
      other.events.at(-1)?.role==='s')continue;
    const pairs=role.events.filter(g=>!g.forced).map(g=>[g,other.events.find(h=>h.day===g.day&&h.at===g.at)]).filter(([,g])=>g);
    const withQ=pairs.filter(([,g])=>g.role==='s'),withoutQ=pairs.filter(([,g])=>g.role!=='s');
    const count=xs=>xs.filter(([g])=>g.role==='s').length;
    if(withQ.length>=4&&count(withoutQ)>=2&&count(withoutQ)/withoutQ.length-count(withQ)/withQ.length>=.35){
      return {name:q.name,returning:true,withN:withQ.length,withoutN:withoutQ.length,
        withStarts:count(withQ),withoutStarts:count(withoutQ)};
    }
  }
  return null;
}
function inspect(p,c,recent,kickoff){
  const key=p.team+'/'+p.person?.id;
  const votes=c.sources.get(key)||c.sources.get(p.team+'/mister-'+p.id)||[];
  const known=votes.filter(v=>['starter','alternative','not_listed'].includes(v.prediction)||
    v.prediction==='consensus'&&v.ballots>0);
  const yes=known.filter(v=>v.prediction==='starter'||v.prediction==='consensus'&&v.votes*2>v.ballots).length;
  const time=minutes({...p,kickoff},c.games.get(p.team)||[]);
  const relation=dependency(p,c),accuracy=reliability(p,c.groups);
  const pieces=(c.duties?.[key]||[]).filter(([id])=>Object.hasOwn(labels,id)).map(([id,first,conflict])=>
    labels[id]+(conflict?' en disputa':first?' · preferente':''));
  const flags=[];
  if(p.unlistedBy)flags.push('Fuera de '+p.unlistedBy+' pronósticos completos');
  if(p.status==='doubt')flags.push('Duda médica');
  if(yes&&yes<known.length)flags.push(yes+' de '+known.length+' fuentes lo dan titular');
  if(p.probability>=70&&p.games>=3&&p.starts<=1)flags.push('Solo '+p.starts+' titularidades en '+p.games);
  if(time.injury)flags.push('Salió por lesión en su última aparición');
  if(time.load>=160)flags.push(time.load+' min de Liga en 7 días');
  if(time.early)flags.push('Cambio antes del 65 en al menos 2 de 3 titularidades');
  if(time.shift)flags.push('Cambio de línea '+time.shift.join(' → '));
  if(pieces.some(a=>a.includes('disputa')))flags.push('Balón parado en disputa');
  if(relation)flags.push((relation.returning?'Posible regreso de ':'Posible relevo de ')+relation.name);
  if(accuracy?.gap<=-10)flags.push('El rango sobreestimó titularidades');
  const misses=recent.filter(h=>h.misses.includes(p.person?.id)).length;
  if(misses>=2)flags.push(misses+' fallos recientes de titularidad');
  return {p,flags,yes,votes:known.length,time,pieces,relation,accuracy,matchup:matchup(p,c),misses};
}
export function analyzeTeam(r,c,recent=[],excluded=[]){
  const comparison=compare(r,c.pool,excluded);
  const plan=r.xi||r.draft;
  const details=r.own.map(p=>{
    const kickoff=c.kickoffs.get(p.team);
    const info=inspect(p,c,recent,kickoff||r.round.start);
    const limit=comparison.limits.get(p.id);
    const tight=limit?.threshold&&Math.abs(limit.threshold.at-p.chance)<=.1;
    if(tight)info.flags.push('Muy cerca del umbral del relevo');
    const inXI=!!plan?.lineup.some(q=>q.id===p.id);
    const priority=(inXI?3:0)+(p.id===plan?.captain?.id?1:0)+info.flags.length+
      (p.status==='doubt'||info.time.injury||info.relation?.returning?3:0)+(tight?2:0)+(1-p.chance);
    return {...info,limit,inXI,priority};
  }).sort((a,b)=>b.priority-a.priority);
  return {...comparison,details};
}
