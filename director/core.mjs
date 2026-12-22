import {project,unlistedStartCap} from './projection.mjs?v=345';
// Pure, read-only model. All money is integer euros. The price determining
// captaincy is never the release clause or a proposed bid.
export const factor=value=>value<5_000_000?3:value<=10_000_000?2:1.5;
export const bonus=(base,value)=>Math.round(base*factor(value))-base;
export function euros(raw){
  const s=String(raw).trim().replace(',','.');
  if(!/^[+-]?(?:\d{1,4}(?:\.\d{0,6})?|\.\d{1,6})$/.test(s))return null;
  return Math.round(Number(s)*1_000_000);
}
export function budget(balance,income,reserve){
  if(![balance,income,reserve].every(Number.isSafeInteger)||income<0||reserve<0)return null;
  return {balance,income,reserve,net:balance+income,available:Math.max(0,balance+income-reserve)};
}

const positions=['PT','DF','MC','DL'];
const rank=(a,b)=>b.base-a.base||b.chance-a.chance||a.id.localeCompare(b.id);
const byBonus=(a,b)=>b.extra-a.extra||rank(a,b);
const clamp=(x,limit)=>Math.max(-limit,Math.min(x,limit));
const average=(values,prior=0,strength=0)=>(values.reduce((sum,x)=>sum+x,0)+prior*strength)/(values.length+strength||1);
const change=(values,prior,count)=>values.length?average(values,prior,count)-prior:0;

// Only use shapes seen in complete, settled line-ups.
export function formations(rows,day,name=null){
  const shapes=new Map();
  for(const r of rows){
    if((name!==null&&r.participant_name!==name)||!Number.isInteger(r.matchday)||r.matchday<1||r.matchday>=day||
       r.published===false||r.has_postponed_matches||r.negative_balance_no_score||
       !Array.isArray(r.lineup)||r.lineup.length!==11)continue;
    if(r.lineup.some(p=>!p||p.player_id?.startsWith?.('empty-slot-')||p.player_name?.trim?.().toLowerCase()==='posición vacía'))continue;
    const ids=r.lineup.map(p=>p.player_id).filter(Boolean);
    if(new Set(ids).size!==ids.length)continue;
    const counts=positions.map(pos=>r.lineup.filter(p=>p.position===pos).length);
    const [pt,df,mc,dl]=counts;
    if(pt!==1||df<3||df>5||mc<2||mc>6||dl>4||df+mc+dl!==10)continue;
    shapes.set(counts.slice(1).join('-'),counts);
  }
  return shapes;
}

// Same pool and tie order for every profile, including the private owner.
export function leagueFormations(rows,day,managers){
  const active=new Set(managers.filter(m=>m.active!==false&&Number.isInteger(m.participantId)&&m.participantId>=1&&m.participantId<=19).map(m=>m.name));
  const shapes=formations(rows.filter(r=>active.has(r.participant_name)),day);
  return new Map([...shapes].sort(([a],[b])=>a.localeCompare(b)));
}

function officialIndex(past,day,now){
  const teams=new Map(),games=new Map();
  for(const row of past){
    if(row.status!=='evaluated'||!Number.isInteger(row.matchday)||row.matchday>=day||!(Date.parse(row.kickoff_at)<now)||
      ![row.home,row.away].includes(row.team)||row.official_starters?.length!==11)continue;
    const starters=new Set(row.official_starters.map(p=>p.id));
    if(starters.size!==11||starters.has(undefined))continue;
    const fixture={...row,starters,host:row.team===row.home,against:row.team===row.home?row.away:row.home};
    const key=row.team+'/'+row.matchday;
    if(games.has(key))continue;
    games.set(key,fixture);
    if(!teams.has(row.team))teams.set(row.team,[]);
    teams.get(row.team).push(fixture);
  }
  for(const list of teams.values())list.sort((a,b)=>Date.parse(b.kickoff_at)-Date.parse(a.kickoff_at));
  return {teams,games};
}

export function prepare(input){
  const {market,model,catalog,round,health=[],past=[],rows,now}=input;
  const owners=new Map(market.managers.filter(m=>m.participantId!==20).map(m=>[m.id,m]));
  const peer=input.participant;
  if(peer!==undefined&&(!Number.isInteger(peer?.id)||peer.id<2||peer.id>19||!peer.name||peer.active===false))
    throw Error('invalid_participant');
  const selected=market.managers.filter(m=>m.participantId===(peer?.id??1));
  const manager=selected[0];
  if(selected.length!==1||manager.name!==(peer?.name??'Ernesto')||(!peer&&manager.id!=='4776132')||
    !manager.id||market.managers.filter(m=>m.id===manager.id).length!==1)throw Error('owner_mismatch');
  const {teams,games}=officialIndex(past,round.day,now);
  const statuses=new Map();
  for(const r of health){
    if(r.season!==market.season||r.matchday!==round.day)continue;
    const key=r.team+'/'+r.player_id;
    if(statuses.get(key)!=='suspended')statuses.set(key,r.status);
  }
  const rolePool=new Map(),context=new Map();
  function observe(bucket,key,x){
    if(!bucket.has(key))bucket.set(key,[]);
    bucket.get(key).push(x);
  }
  const raw=[];
  const byId=new Map(catalog.players.map(p=>[p.misterId,p]));
  for(const p of market.players){
    if(p.ownerId!==null&&!owners.has(p.ownerId))continue;
    const person=byId.get(p.id);
    const team=person?.clubId,fixture=round.clubs.get(team);
    const records=model.playersByMisterId.get(p.id)?.matchdays??[];
    const scores=[],recent=[];
    for(const d of records){
      if(d.provisional||d.matchday>=round.day||!Number.isFinite(d.points)||!person)continue;
      const game=games.get(team+'/'+d.matchday);
      const base=Math.round(d.points);
      recent.push({day:d.matchday,base});
      // Do not mix a known substitute appearance with a starter forecast.
      if(game&&!game.starters.has(person.id))continue;
      scores.push(base);
      observe(rolePool,p.position,base);
      if(game){
        observe(context,p.position+'/all',base);
        observe(context,p.position+'/home/'+game.host,base);
        observe(context,p.position+'/opp/'+game.against,base);
      }
    }
    const last=(teams.get(team)??[]).slice(0,4);
    const starts=last.filter(g=>g.starters.has(person.id)).length;
    const probability=fixture?.odds.get(person?.id)??fixture?.odds.get('mister-'+p.id)??null;
    const unlistedBy=person?.id&&probability===null?fixture?.sourceCount||0:0;
    const status=statuses.get(team+'/'+person?.id);
    // A missing team forecast still uses recent starts. Keep internal estimates
    // separate from actual published odds, including an explicit zero.
    const likelihood=unlistedBy?unlistedStartCap:probability===null?(starts+1)/(last.length+2):probability/100;
    const chance=status==='injured'||status==='suspended'?0:status==='doubt'?Math.min(.5,likelihood):likelihood;
    const owner=owners.get(p.ownerId);
    raw.push({...p,owner:owner?.name,own:owner===manager,team,person,fixture,
      rival:catalog.clubsById.get(fixture?.opponent)?.name,probability,unlistedBy,chance,status,starts,
      games:last.length,scores:scores.slice(-5),recent:recent.slice(-5)});
  }
  const shapes=leagueFormations(rows,round.day,market.managers);
  const shared={shapes,round,capturedAt:Date.parse(market.capturedAt),participantId:manager.participantId};
  const projection=project(raw,input);
  if(projection)return {...shared,...projection};
  const prior=new Map();
  for(const [role,values] of rolePool){
    prior.set(role,{base:average(values),half:average(values.map(x=>bonus(x,10_000_001)))});
  }
  const players=raw.map(p=>{
    const pool=prior.get(p.position)??{base:0,half:0};
    // Shrink small samples with the equivalent of two observations in this role.
    // Venue and opposition use actual starters with published Cuban League scores.
    const neutral=average(context.get(p.position+'/all')||[]);
    const home=change(context.get(p.position+'/home/'+p.fixture?.home)||[],neutral,30);
    const opponent=change(context.get(p.position+'/opp/'+p.fixture?.opponent)||[],neutral,24);
    const adjustment=clamp(home+opponent,1);
    const supported=!!(p.status!=='suspended'&&p.fixture&&p.scores.length&&(p.probability!==null||p.games));
    const conditional=average(p.scores,pool.base,2)+adjustment;
    const base=supported?p.chance*conditional:0;
    // Average rounded premiums over observations, not a rounded mean.
    const premiums={};
    for(const [mult,value] of [[3,1],[2,5_000_000],[1.5,10_000_001]]){
      const premium=score=>bonus(score,value);
      premiums[mult]=supported?p.chance*(average(p.scores.map(premium),mult===1.5?pool.half:pool.base*(mult-1),2)+adjustment*(mult-1)):0;
    }
    return {...p,adjustment,supported,base,premiums};
  });
  return {...shared,players};
}

export function reprice(p,value){
  const mult=factor(value),extra=p.premiums[mult];
  return {...p,price:value,mult,extra,eligible:p.supported&&p.scores.length>=2&&p.chance>=.6&&
    p.status!=='doubt'&&extra>0};
}

// For each formation the optimal XI for a fixed captain is the strongest
// ordinary line-up with that captain forced in for the last player of his role.
export function bestXI(players,shapes){
  const groups=positions.map(pos=>players.filter(p=>p.position===pos&&p.supported&&p.chance>0).sort(rank));
  let best=null;
  for(const [formation,counts] of shapes){
    if(groups.some((list,i)=>list.length<counts[i]))continue;
    const normal=groups.flatMap((list,i)=>list.slice(0,counts[i]));
    const sum=normal.reduce((n,p)=>n+p.base,0);
    let gain=0,captain=null,out=null;
    for(const [i,list] of groups.entries()){
      if(!counts[i])continue;
      for(const [index,p] of list.entries()){
        if(!p.eligible)continue;
        const displaced=index<counts[i]?null:list[counts[i]-1];
        const delta=p.extra+(displaced?p.base-displaced.base:0);
        if(delta>gain||(delta===gain&&captain&&rank(p,captain)<0)){
          gain=delta;captain=p;out=displaced;
        }
      }
    }
    if(!best||sum+gain>best.total)best={formation,captain,total:sum+gain,
      lineup:normal.map(p=>p===out?captain:p)};
  }
  return best;
}
// A shortage is a vacancy, never a fabricated player or a zero-point XI.
// Rank by slots covered first, then by the subtotal of supported players.
export function incompleteTeam(own,shapes){
  const have=positions.map(pos=>own.filter(p=>p.position===pos&&p.supported&&p.chance>0).length);
  let best=null;
  for(const [shape,counts] of shapes){
    const used=counts.map((n,i)=>Math.min(n,have[i]));
    const gaps=counts.flatMap((n,i)=>Array(n-used[i]).fill(positions[i]));
    if(!gaps.length||gaps.length===11||best&&gaps.length>best.gaps.length)continue;
    const draft=bestXI(own,[[shape,used]]);
    if(draft&&(!best||gaps.length<best.gaps.length||draft.total>best.total))best={...draft,gaps};
  }
  return best;
}
export function selectTeam(base,own){
  const xi=bestXI(own,base.shapes);
  const draft=!xi&&base.participantId>1?incompleteTeam(own,base.shapes):null;
  const plan=xi||draft;
  const captains=own.filter(p=>p.eligible&&(!plan||plan.lineup.includes(p))).sort(byBonus);
  return {...base,own,xi,draft,captains};
}
export function analyze(base,prices=new Map()){
  const all=base.players.map(p=>reprice(p,p.own&&prices.has(p.id)?prices.get(p.id):p.value));
  const own=all.filter(p=>p.own);
  const {xi,draft,captains}=selectTeam(base,own);
  const deals=[];
  for(const p of all){
    if(p.own)continue;
    const free=p.ownerId===null,cost=free?p.value:p.clause;
    if(!Number.isSafeInteger(cost)||cost<=0)continue;
    const after=(xi||draft?.gaps.length===1)&&p.supported&&p.chance>0?bestXI([...own,p],base.shapes):null;
    const completes=!!(!xi&&after?.lineup.includes(p));
    const gain=xi&&after?Math.max(0,after.total-xi.total):null;
    const replaced=after&&gain>0?xi.lineup.find(q=>!after.lineup.includes(q)):null;
    deals.push({...p,free,cost,gain,replaced,completes,asCaptain:after?.captain?.id===p.id});
  }
  deals.sort((a,b)=>Number(b.completes)-Number(a.completes)||(b.gain??-1)-(a.gain??-1)||rank(a,b)||a.cost-b.cost);
  return {...base,own,xi,draft,captains,deals};
}
export function shortlist(result,funds,free,now,position=''){
  const list=funds?result.deals.filter(p=>p.free===free&&p.cost<=funds.available&&(!position||p.position===position)):[];
  const stale=now-result.capturedAt>24*3600000||now<result.capturedAt-300000;
  const locked=!free&&now>=result.round.cutoff;
  const pick=locked||stale||now>=result.round.start?null:list.find(p=>p.gain>=1&&p.chance>=.7&&
    p.probability!==null&&p.scores.length>=2&&!['injured','doubt','suspended'].includes(p.status))??null;
  return {list,pick,stale,locked};
}

export function selectXI(result,excluded=[],captainId=null){
  if(!Array.isArray(excluded)||excluded.some(id=>!result.own.some(p=>p.id===id)))throw Error('unknown_player');
  const own=result.own.filter(p=>!excluded.includes(p.id));
  const xi=bestXI(own,result.shapes);
  if(!xi?.captain)throw Error('no_complete_xi');
  if(!captainId)return xi;
  const captain=xi.lineup.find(p=>p.id===captainId&&p.eligible);
  if(!captain)throw Error('ineligible_captain');
  return {...xi,captain,total:xi.total-xi.captain.extra+captain.extra};
}
