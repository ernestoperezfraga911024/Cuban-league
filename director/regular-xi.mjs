// Regular XI. Evidence is chronological, independent of next week's prediction.
import {timeline,clubByCode} from './fixtures.mjs';
import {validGame} from './evidence.mjs';
const positions=['PT','DF','MC','DL'];
const order=(a,b)=>b.rank-a.rank||b.n-a.n||a.id.localeCompare(b.id);
const nstart=rows=>rows.filter(r=>r.s).length;
const rate=rows=>rows.length?nstart(rows)/rows.length:null;
const counted=r=>r.s||r.used||r.bench;
const usable=r=>!r.forced&&counted(r);
const scale=x=>x==null?null:Math.round(100*x);
function mean(xs){return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null}
function weight(pairs){
  const xs=pairs.filter(([,v])=>Number.isFinite(v));
  return xs.length?xs.reduce((sum,[w,v])=>sum+w*v,0)/xs.reduce((sum,[w])=>sum+w,0):0;
}
function mode(items){
  const freq=new Map();
  for(const v of items)if(v!=null)freq.set(v,(freq.get(v)||0)+1);
  return [...freq].sort((a,b)=>b[1]-a[1])[0]?.[0];
}
function shapeOK(s){
  if(typeof s!=='string'||!/^([345]-[1-5](-[1-5])?-[1-4])$/.test(s))return false;
  return s.split('-').reduce((t,x)=>t+Number(x),0)===10;
}
function cleanSide(side){
  const t=side?.tactics;
  if(!shapeOK(t?.shape))return {};
  const slots=Object.entries(t.slots||{}).filter(([id,i])=>side.players[id]&&Number.isInteger(i)&&i>=1&&i<=11);
  if(new Set(slots.map(x=>x[1])).size!==slots.length)return {};
  const bench=Array.isArray(t.bench)?t.bench.filter(x=>/^[0-9]{1,9}$/.test(x)):[];
  const swaps=Array.isArray(t.swaps)?t.swaps.filter(pair=>Array.isArray(pair)&&pair.length===2&&
    side.players[pair[0]]&&side.players[pair[1]]?.[1]==='B'&&pair[0]!==pair[1]):[];
  return {coach:typeof t.coach==='string'&&/^[a-z0-9 ]{2,80}$/.test(t.coach)?t.coach:null,shape:t.shape,
    slots:Object.fromEntries(slots),bench,swaps};
}
export function seasonData(input,catalog,feed=[],now=Date.now()){
  if(input.season!=='2026-27'||catalog.clubs.length!==20||!input.cards||!input.official?.length)throw Error('season');
  const calendar=timeline(input.official,input.calendar||[]);
  const reports=new Map(),official=new Map();
  for(const g of [...(input.archive||[]),...feed]){
    if(!validGame(g,now))continue;
    const key=g.home+'/'+g.day, fixture=calendar.get(key);
    if(!fixture||fixture.at!==g.at||fixture.opponent!==g.away)continue;
    const old=reports.get(key);
    if(!old?.sides[g.home]?.tactics||g.sides[g.home]?.tactics)reports.set(key,g);
  }
  for(const f of input.official){
    if(f.status!=='evaluated'||f.ids?.length!==11||new Set(f.ids).size!==11)continue;
    official.set(f.team+'/'+f.matchday,new Set(f.ids));
  }
  const teams=new Map();
  for(const {id:team} of catalog.clubs){
    const roster=catalog.players.filter(p=>p.club_id===team);
    const index=new Map(roster.map(p=>[p.id,new Map((input.cards[p.mister_id]||[]).map(([day,opp,k])=>[day,{opp:clubByCode(opp),k}]))]));
    const games=[];
    for(const [key,g] of calendar){
      if(!key.startsWith(team+'/')||g.at>now+4*3600000)continue;
      const day=g.day, xi=official.get(key);
      const side=reports.get((g.home?team:g.opponent)+'/'+day)?.sides[team], sheet=cleanSide(side);
      const rows=new Map();
      for(const p of roster){
        const id=p.id, mid=p.mister_id;
        const a=index.get(id).get(day), k=a?.opp===g.opponent?a.k:'?';
        const fact=side?.players[mid];
        // XI is authoritative. Never infer a suspension, a bench or fitness from a missing name.
        const s=xi?xi.has(id):k==='s'||(!!fact&&fact[1]!=='B'&&k==='?');
        const used=!s&&(k==='b'||fact?.[1]==='B');
        const bench=!s&&!!sheet.bench?.includes(mid);
        const forced=!s&&!used&&!bench&&(k==='i'||k==='d')?k:null;
        const action=input.minutes?.[day]?.[mid];
        const mins=action&&clubByCode(Number(action[0]))===team?action[1]:null;
        const exits=fact?.[3]==='injury'||fact?.[3]==='red';
        const raw=fact&&s===(fact[1]!=='B')?fact[0]:mins;
        const minutes=exits?null:bench&&!used?0:(s||used)&&Number.isFinite(raw)&&raw>=0&&raw<=130?Math.min(90,raw):null;
        const role=s&&fact&&fact[1]!=='B'?(fact[1]==='MP'?'MC':fact[1]):null;
        rows.set(id,{day,s,used,bench,forced,minutes,role,slot:s?sheet.slots?.[mid]:null,shape:sheet.shape,
          replaced:sheet.swaps?.find(x=>x[1]===mid)?.[0]});
      }
      const starts=nstart([...rows.values()]);
      if(!xi&&(starts<9||starts>11||g.at+7200000>now))continue;
      games.push({day,at:g.at,rows,shape:sheet.shape,coach:sheet.coach,official:!!xi,opponent:g.opponent});
    }
    teams.set(team,{team,roster,games:games.sort((a,b)=>a.at-b.at)});
  }
  return {teams,reports:[...reports.values()]};
}

// Restrict decisions to the current coach when match sheets establish a transition.
function era(games){
  let coach,first=games.length;
  for(let i=games.length-1;i>=0;i--){
    if(!games[i].coach)continue;
    if(coach&&games[i].coach!==coach)return games.slice(first);
    coach=games[i].coach; first=i;
  }
  return games;
}
function profile(p,games){
  const rows=games.map(g=>g.rows.get(p.id)), eligible=rows.filter(usable);
  const latest=eligible.slice(-5),prior=eligible.slice(-10,-5), sample=eligible.slice(-10);
  const pos=mode(latest.slice().reverse().map(r=>r.role))||p.position;
  const minutes=sample.filter(r=>r.minutes!=null);
  const minuteRate=minutes.length>=3?mean(minutes.map(r=>r.minutes/90)):null;
  const current=rate(latest),before=rate(prior), long=rate(eligible);
  let run=0;
  for(const r of latest.slice().reverse()){if(!r.s)break;run++}
  const n=eligible.length, n10=sample.length;
  const unknown=rows.slice(-10).filter(r=>!r.forced&&!counted(r)).length;
  const absence=rows.findLastIndex(r=>r.forced==='i');
  const returning=absence>=0&&rows.slice(absence+1).some(counted)&&rows.slice(absence+1).filter(counted).length<=2
    &&rate(rows.slice(0,absence).filter(usable).slice(-5))>=.6&&run<2&&!rows.at(-1).forced;
  const delta=prior.length>=4?Math.round(100*(current-before)):null;
  const bothMins=[prior,latest].map(xs=>xs.map(r=>r.minutes).filter(m=>m!=null));
  const trend=bothMins.every(x=>x.length>=3)?Math.round(mean(bothMins[1])-mean(bothMins[0])):null;
  let state='review';
  if(returning)state='recovering';
  else if(n10>=4){
    if(prior.length===5&&nstart(prior)<=1&&nstart(latest)>=4)state='breakout';
    else if(before>=.6&&prior.length>=4&&nstart(latest)<=1)state='dropped';
    else if(current<.8&&delta!=null&&delta<=-20&&(trend==null||trend<=0))state='falling';
    else if(n10>=8&&rate(sample)>=.8&&current>=.8)state='regular';
    else if(delta>=20&&(trend==null||trend>=0))state='rising';
    else if(nstart(sample)===0&&sample.filter(x=>x.used).length<=1)state='fringe';
    else if(rate(sample)<=.25)state='reserve';
    else if(current>=.8&&n10<8)state='review';
    else state='rotation';
  }
  return {id:p.id,mid:p.mister_id,pos,base:p.position,rows,n,n10,current,before,long,minuteRate,run,state,unknown,
    trend,delta,starts:nstart(sample),last:nstart(latest),prev:nstart(prior),recentN:latest.length,prevN:prior.length,
    slot:mode(rows.slice(-8).reverse().map(r=>r.slot)),shape:mode(rows.slice(-8).reverse().filter(r=>r.s).map(r=>r.shape)),minutes:minutes.length};
}
function pair(a,b){
  let together=0,opps=0,starts=0,absent=0,fills=0,swaps=0,exclusive=0,slots=0,compared=0,decisions=0;
  let streak=0,back=0,after=false;
  for(let i=0;i<a.rows.length;i++){
    const x=a.rows[i],y=b.rows[i];
    if(usable(x)&&usable(y)){
      opps++;if(x.s)starts++;
      if(x.s&&y.s)together++;
      if(x.s!==y.s)exclusive++;
      if(x.s||y.s)decisions++;
      if(after)back++;
    }
    if(x.s||y.s){
      if(y.s&&x.forced){streak++;after=true;back=0}
      else if(x.s)streak=0;
      else if(!x.forced&&usable(x)&&back>=3)streak=0;
    }
    if(x.forced&&usable(y)){absent++;if(y.s)fills++}
    if(a.mid&&y.replaced===a.mid)swaps++;
    if(!x.s&&y.s&&a.slot&&y.slot&&a.shape===y.shape){compared++;if(a.slot===y.slot)slots++}
  }
  const same=a.pos===b.pos;
  const matching=compared?slots/compared:(same ? .65 : 0);
  const support=opps>=3&&decisions>=3&&exclusive>=2&&together/decisions<.4;
  // A common line alone (two central midfielders, for example) is insufficient.
  const equivalent=same&&(a.pos==='PT'||swaps>0||slots>0||
    (a.slot&&a.slot===b.slot&&a.shape&&a.shape===b.shape));
  const provisional=equivalent&&b.rows.slice(-4).some(r=>r.s)&&streak>0&&back<3&&support&&starts/opps>=.65&&(absent>=2||a.pos==='PT')
    &&a.n>=5&&fills/absent>=.66&&together<=opps*.25;
  const strength=weight([[35,absent?fills/absent:null],[25,swaps?Math.min(1,swaps/3):null],
    [20,matching],[15,decisions?exclusive/decisions:null],[5,same?1:0]])*(1-.8*together/(decisions||1));
  return {a,b,opps,starts,together,absent,fills,swaps,slots,exclusive,decisions,back,provisional,strength,
    competitor:support&&(equivalent||(!a.slot&&!b.slot&&same&&exclusive>=3))};
}
function shapeOf(g,roster){
  if(g.shape)return g.shape;
  const roles=roster.filter(p=>g.rows.get(p.id).s).map(p=>g.rows.get(p.id).role||p.position);
  const shape=positions.slice(1).map(r=>roles.filter(x=>x===r).length).join('-');
  return roles.filter(x=>x==='PT').length===1&&shapeOK(shape)?shape:null;
}
function choose(squad,shapes){
  const counts=new Map();
  for(const s of shapes)if(s)counts.set(s,(counts.get(s)||0)+1);
  const observed=[...counts.keys()],options=observed.length?observed:['4-4-2','4-3-3','4-5-1','3-5-2','5-4-1'];
  let best;
  for(const shape of options){
    const parts=shape.split('-').map(Number),need=[1,parts[0],parts.slice(1,-1).reduce((s,x)=>s+x),parts.at(-1)];
    const lines=positions.map((pos,i)=>squad.filter(q=>q.pos===pos&&q.n>0).sort(order).slice(0,need[i]));
    if(lines.flat().length!==11)continue;
    const score=lines.flat().reduce((s,q)=>s+q.rank,0)+10*(counts.get(shape)||0);
    const slot=p=>mode(p.rows.slice(-10).reverse().filter(r=>r.shape===shape).map(r=>r.slot))||p.slot||12;
    const xi=lines.flatMap(line=>line.sort((a,b)=>slot(a)-slot(b)||order(a,b)));
    if(!best||score>best.score)best={shape,score,xi,estimated:!observed.length};
  }
  if(!best&&observed.length)return choose(squad,[]);
  if(!best)throw Error('formation');
  return best;
}

export function hierarchy(team,history,roster){
  const games=era(history);
  if(!games.length)throw Error('empty');
  const squad=roster.map(p=>profile(p,games));
  for(const a of squad){
    const peers=a.n?squad.filter(b=>a!==b&&b.n>0).map(b=>pair(a,b)):[];
    a.links=peers.filter(x=>x.a.pos===x.b.pos||x.slots>=2||x.swaps>=2);
    const opponent=a.links.filter(x=>x.competitor).sort((x,y)=>y.strength-x.strength||y.opps-x.opps)[0];
    const vs=opponent?opponent.starts/opponent.opps:null;
    const index=weight([[40,vs],[20,a.long],[20,a.current],[10,a.minuteRate],[10,a.run/5]]);
    // Sparse participation is not proof of fitness. Regularize small samples for selection.
    a.rank=scale(index)*Math.min(1,(a.n+1)/6)*(1-a.unknown*.055);
    a.index=a.n?scale(index):null;
    a.confidence=a.n10>=8&&a.unknown<=1&&a.minutes>=3&&opponent?'high':
      a.n10>=5&&a.unknown<=4?'mid':'low';
    a.vs=opponent?[opponent.b.id,opponent.starts,opponent.opps]:null;
  }
  // A temporary replacement must not take every place in a multi-player line.
  const covers=squad.flatMap(a=>a.links.filter(x=>x.provisional))
     .sort((x,y)=>y.strength-x.strength||y.fills-x.fills||y.opps-x.opps);
  const paired=new Set();
  for(const x of covers){
    const {a,b}=x;
    if(paired.has(a.id)||paired.has(b.id)||a.n<3)continue;
    paired.add(a.id);paired.add(b.id);
    a.cover=b.id;b.for=a.id;
    b.rank=Math.min(b.rank,a.rank-.5);
    if(a.state==='review'&&a.n>=8&&a.current>=.8)a.state='regular';
  }
  const formation=choose(squad,games.slice(-10).reverse().map(g=>shapeOf(g,roster)));
  const xi=formation.xi.map(x=>x.id),players={};
  const assigned=new Set();
  for(const p of squad)if(!xi.includes(p.for))p.for=null;
  const links=formation.xi.flatMap(p=>p.links.filter(x=>!xi.includes(x.b.id)&&
    (!x.b.for||x.b.for===p.id)&&(x.swaps||x.slots||x.fills||x.exclusive>=2)&&
    (x.decisions<3||x.together/x.decisions<.65)))
    .sort((x,y)=>Number(y.a.cover===y.b.id)-Number(x.a.cover===x.b.id)||
      (y.strength+.003*y.b.rank)-(x.strength+.003*x.b.rank));
  for(const round of [1,2])for(const x of links){
    const {a,b}=x;
    if(assigned.has(b.id)||(a.alts||[]).length>=round)continue;
    if(b.for===a.id)b.state='temporary';
    const label=b.for===a.id?'cover':x.competitor?'direct':x.swaps&&a.pos!==b.pos?'tactical':
      x.together>=2?'compatible':'possible';
    const rel={id:b.id,label,together:x.together,opps:x.opps,starts:x.starts,absent:x.absent,
      fills:x.fills,swaps:x.swaps,slots:x.slots,back:x.back};
    (a.alts??=[]).push(rel);b.parent=a.id;assigned.add(b.id);
  }
  for(const p of squad){
    // Do not publish raw match events or medical history.
    const {pos,index,confidence,state,n,starts,n10,last,recentN,prev,prevN,minutes,trend,delta,vs,alts,parent}=p;
    players[p.id]={pos,index,confidence,state,n,starts,n10,last,recentN,prev,prevN,minutes,trend,delta,vs,alts,parent};
  }
  const day=games.at(-1).day;
  return {team,day,asOf:new Date(games.at(-1).at).toISOString(),games:games.length,
    newCoach:games.length!==history.length,shape:formation.shape,estimated:formation.estimated,
    xi,players};
}

export function project(input,catalog,feed,bans,now){
  const {teams,reports}=seasonData(input,catalog,feed,now);
  const records=[];
  for(const {team,roster,games} of teams.values()){
    if(games.length<5)throw Error('coverage');
    const cur=hierarchy(team,games,roster);
    const before=hierarchy(team,games.slice(0,-1),roster);
    cur.changed=[];
    for(const [id,p] of Object.entries(cur.players)){
      const old=before.players[id];
      if(old.state!==p.state||cur.xi.includes(id)!==before.xi.includes(id)){
        cur.changed.push({id,from:old.state,was:before.xi.includes(id)});
      }
    }
    for(const [club,id,k,detail] of input.health||[]){
      if(team===club&&cur.players[id]&&['injured','doubt'].includes(k)){
        const eta=String(detail).match(/(?:baja hasta|regreso en) ([^.;]{2,48})/i);
        cur.players[id].health=k;
        if(eta)cur.players[id].eta=eta[1];
      }
    }
    if(bans?.day===input.rounds?.[team]&&bans.season===input.season)for(const r of bans.rows||[]){
      if(r.team===team&&r.matchday===bans.day&&r.status==='suspended'&&cur.players[r.player_id])cur.players[r.player_id].ban=true;
    }
    records.push(cur);
  }
  return {records,games:reports,notes:{matches:[...teams.values()].reduce((sum,t)=>sum+t.games.length,0),
    reports:reports.length,version:1}};
}
