'use strict';
// Read-only walk forward. The folder contains the sports snapshot league.json,
// the immutable T-25h archives market{13..16}.json and odds{13..16}.json.
// Never publish raw snapshots, budget data or the identities of managers.
const fs=require('node:fs'),path=require('node:path');
const {restoreArchive}=require('./mister-market/restore-archive.cjs');
const {catalog}=require('./director-report.cjs');
const {prepare,analyze,bestXI}=require('../director/core.mjs');
const {roles}=require('../director/continuity.mjs');
const {ready,strategy}=require('../director/strategy.mjs');
const {opponent}=require('../director/outlook.mjs');
const {timeline,clubByCode}=require('../director/fixtures.mjs');
const {decode}=require('../director/projection.mjs');
const hour=3600000;
const {purchases}=require('../director/purchases.mjs');
const {plan}=require('../director/planner.mjs');
const methods={
  // season, consistency, continued starts, calendar, form, efficiency
  schedule:[0,0,100,0,0,0],
  proposed:[25,20,20,15,10,10],
  regular:[25,30,20,15,10,0],
  continuity:[15,10,45,20,10,0]
};
function backtestModel(key){
  if(key==='schedule')return 'schedule';
  if(!methods[key])return null;
  const [season,regular,continuity,calendar,recent,economy]=methods[key];
  return ({q,p,entry,factor,dev})=>{
    const scores=p.scores,last=scores.slice(-5),ref=entry.starting.base;
    const stable=ref-.5*dev*scores.length/(scores.length+3);
    const form=(mean(last)*last.length+3*ref)/(last.length+3);
    return (season*ref+regular*stable+continuity*q.base+calendar*(ref+factor.adjust)+recent*form)/(100-economy);
  };
}
const variants=['immediate','typical',...Object.keys(methods)];
const model={playersByMisterId:new Map()};
const mean=a=>a.length?a.reduce((n,v)=>n+v,0)/a.length:null;
const check=(b,msg)=>{if(!b)throw Error(msg);};
const million=1e6;
function read(folder,name){return JSON.parse(fs.readFileSync(path.join(folder,name+'.json'),'utf8'));}
function source(folder){
  const {market,scoring,rows}=read(folder,'league');
  const games=timeline(),observed=new Map();
  const managers=market.managers.filter(m=>m.participantId<=19);
  const time=day=>{
    const start=Math.min(...[...games.values()].filter(g=>g.day===day).map(g=>g.at));
    return {day,start,cutoff:start-24*hour,lock:start-25*hour};
  };
  function history(id,team){
    const key=id+'/'+team;
    if(!observed.has(key))observed.set(key,decode(scoring.cards[id],team,games,Date.parse(scoring.at),0,scoring.unavailable?.[id]));
    return observed.get(key);
  }
  function scenario(day,archived){
    const round=time(day),now=round.lock;
    const marketAt=archived?restoreArchive(read(folder,'market'+day)).captures.at(-1):null;
    if(archived)check(Date.parse(marketAt.completedAt)<=now&&Date.parse(marketAt.completedAt)>now-24*hour,'market cut');
    const odds=archived?read(folder,'odds'+day):[];
    if(archived)check(odds.length===20&&new Set(odds.map(o=>o.team)).size===20&&
      odds.every(o=>Date.parse(o.published_at)<=now),'forecast cut');
    const pool=archived?marketAt.players.map(p=>({id:p.playerId,position:p.position,value:p.marketValue,
      name:p.name,ownerId:p.ownerId,clause:p.clauseValue,team:clubByCode(p.clubId)})):
      market.players.map(p=>({...p,ownerId:null,value:12000000,clause:null}));
    const people=new Map(catalog.players.map(p=>[p.misterId,p]));
    const players=pool.flatMap(p=>{
      const person=people.get(p.id);
      if(!person)return [];
      const team=archived?p.team:person.clubId;
      if(!team)return [];
      return [{...p,team,club:team}];
    });
    const roster={...catalog,players:players.map(p=>({...people.get(p.id),clubId:p.team}))};
    const clubs=new Map();
    for(const p of players){
      if(!clubs.has(p.team)){
        const f=opponent(p.team,day,now);
        check(f&&!f.played,'early fixture');
        const snapshot=odds.find(o=>o.team===p.team);
        clubs.set(p.team,{...f,odds:new Map(Object.entries(snapshot?.odds??{}))});
      }
      if(!archived){
        // No odds, prices or owners assumed from today's market. For this
        // separate sports test, proxy starts only from past official roles.
        const known=history(p.id,p.team).filter(g=>g.at+2*hour<now&&!g.forced&&['s','b','x'].includes(g.role));
        const freq=a=>a.filter(g=>g.role==='s').length/a.length;
        if(known.length>=5)clubs.get(p.team).odds.set(people.get(p.id).id,
          100*(.75*freq(known.slice(-4))+.25*freq(known)));
      }
    }
    round.clubs=clubs;
    const input={market:{managers,players,capturedAt:marketAt?.completedAt??new Date(now).toISOString(),season:scoring.season},
      model,catalog:roster,round,now,rows:rows.filter(r=>r.matchday<day&&Date.parse(r.updated_at)<=now),
      scoring:{...scoring,at:new Date(now).toISOString()}};
    // Only the time-independent ID mapping is taken from the current roster.
    function result(id){
      const participant=managers.find(m=>m.participantId===id);
      const base=prepare({...input,participant:id>1?{...participant,id}:undefined});
      check(base.players.every(p=>p.history.every(g=>g.at+2*hour<now&&g.day!==day)),'future score');
      return analyze(base);
    }
    return result;
  }
  function score(p,day){
    const g=history(p.id,p.team).find(g=>g.day===day);
    return g?.role==='x'?0:g?.base??null;
  }
  function actual(xis,day){
    let n=0;
    for(const [i,xi] of xis.entries()){
      if(!xi)return null;
      for(const p of xi.lineup){
        const v=score(p,day+i);
        if(v==null)return null;
        n+=p.id===xi.captain?.id?Math.round(v*p.mult):v;
      }
    }
    return n;
  }
  return {scenario,score,actual};
}
function engine(r,horizon,key,players){
  return strategy({players,byId:roles(players),shapes:r.shapes,horizon,day:r.round.day,cut:r.round.lock,method:backtestModel(key)});
}
function sports(src){
  const data=[];
  for(let day=7;day<=12;day++){
    const r=src.scenario(day,false)(1),pool=r.deals;
    const list=pool.filter(ready);
    const metrics={};
    for(const method of variants){
      const {estimates}=engine(r,5,method,pool);
      metrics[method]=new Map(list.flatMap(p=>{
        const e=estimates.get(p.id);if(!e)return [];
        const sum=method==='immediate'?5*p.base:p.base+(e.games?.reduce((n,g)=>n+g.normal.base,0)??4*e.normal.base);
        return [[p.id,sum]];
      }));
    }
    for(const pos of ['PT','DF','MC','DL']){
      const candidates=list.filter(p=>p.position===pos&&variants.every(k=>metrics[k].has(p.id)));
      if(candidates.length<3)continue;
      const row={day,pos};
      for(const method of variants){
        const get=p=>metrics[method].get(p.id);
        const top=candidates.slice().sort((a,b)=>get(b)-get(a)||a.id.localeCompare(b.id)).slice(0,3);
        const actual=top.map(p=>Array.from({length:5},(_,i)=>src.score(p,day+i))).flat();
        row[method]=actual.includes(null)?null:actual.reduce((a,b)=>a+b,0)/3;
      }
      if(variants.every(m=>row[m]!=null))data.push(row);
    }
  }
  return data;
}
function replay(src,day,horizon,settled=horizon){
  const scenario=src.scenario(day,true),data=[];
  for(let id=1;id<=19;id++){
    const r=scenario(id);
    if(!r.xi)continue;
    const players=[...r.own,...r.deals],choices=r.deals.filter(p=>ready(p)&&p.cost<=20*million);
    const all={};
    for(const method of variants){
      const e=engine(r,horizon,method,players);
      const baseline=e.evaluate(r.own,r.xi,[]);
      if(baseline.sum==null)continue;
      const cashWeight=(methods[method]?.[5]||0)/100;
      const plans=all[method]=[{rank:0,cost:0,xis:[r.xi,...baseline.weeks]}];
      for(const p of choices){
        const pool=[...r.own,p],xi=bestXI(pool,r.shapes);
        const q=e.evaluate(pool,xi,[p]);
        const gain=method==='immediate'?p.gain:q.sum==null?null:q.sum-baseline.sum;
        if(gain==null||gain<1||q.sum==null)continue;
        const rank=gain*(1-cashWeight+cashWeight/(1+p.cost/1e7));
        plans.push({rank,cost:p.cost,free:p.free,id:p.id,xis:[xi,...q.weeks]});
      }
      plans.sort((a,b)=>b.rank-a.rank||a.cost-b.cost);
    }
    if(!variants.every(v=>all[v]))continue;
    for(const free of [false,true])for(const budget of [5,10,20]){
      const row={day,id,free,budget},picks=[];
      for(const key of variants){
        const p=all[key].find(p=>!p.cost||p.free===free&&p.cost<=budget*million);
        if(horizon===5&&key==='schedule'){
          const live=purchases(r,{available:budget*million},free,r.round.lock);
          check(live.pick?.id===p.id,'live decision differs from replay');
        }
        picks.push(p.id);
        row[key]=src.actual(p.xis.slice(0,settled),day);
      }
      if(picks.some(Boolean)&&variants.every(m=>row[m]!=null))data.push({...row,changed:new Set(picks).size>1});
    }
  }
  return data;
}
function combined(src,day,horizon,settled){
  const scenario=src.scenario(day,true),rows=[];
  for(let id=1;id<=19;id++){
    const r=scenario(id),row={day,id};
    for(const method of ['typical','schedule']){
      const a=plan(r,{method,horizon,source:'mixed',cash:10*million,sell:false,now:r.round.lock});
      row[method]=a.prudent?.later?src.actual([a.prudent.xi,...a.prudent.weeks].slice(0,settled),day):null;
    }
    if(row.typical!=null&&row.schedule!=null)rows.push(row);
  }
  return rows;
}
function stats(rows){
  return {n:rows.length,teams:new Set(rows.map(r=>r.id).filter(Boolean)).size,means:Object.fromEntries(variants.map(m=>[m,mean(rows.map(r=>r[m]))?.toFixed(3)]))};
}
if(require.main===module){
  const src=source(process.argv[2]);
  if(process.argv.includes('--validation')){
    for(const horizon of [3,5]){
      const rows=[13,14].flatMap(day=>combined(src,day,horizon,3));
      console.log(horizon,'mixed',rows.length,mean(rows.map(r=>r.typical)),mean(rows.map(r=>r.schedule)));
    }
    const validation=[];
    for(const d of [13,14,15,16]){
      const rows=replay(src,d,5,Math.min(3,17-d));
      console.log('five forecast',d,stats(rows));
      if(d<=14)validation.push(...rows);
    }
    console.log('five forecast, first three rounds',stats(validation));
    for(const free of [true,false])console.log(free?'Free':'Clause',stats(validation.filter(r=>r.free===free)));
    for(const k of ['typical','immediate'])console.log(k,'wins/ties/losses',
      [1,0,-1].map(sign=>validation.filter(r=>Math.sign(r.schedule-r[k])===sign).length));
    process.exit(0);
  }
  const results={five:sports(src),j13:replay(src,13,3),j14:replay(src,14,3),j15:replay(src,15,2),j13x4:replay(src,13,4)};
  for(const [k,rows] of Object.entries(results))console.log(k,stats(rows));
  const rows=[...results.j13,...results.j14];
  for(const free of [true,false])console.log(free?'free':'clauses',stats(rows.filter(r=>r.free===free)));
  console.log('paired',stats(rows),'different picks',stats(rows.filter(r=>r.changed)));
  if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify(results),{mode:0o600});
}
module.exports={source,sports,replay,stats};
