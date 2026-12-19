import {prepare,reprice,selectTeam} from './core.mjs';
import {upcoming} from './round.mjs';
import {activeBans,readBans} from './suspensions.mjs';
import {dailyReview} from './daily.mjs';

async function catalog(){
  const url='https://ernestoperezfraga911024.github.io/Cuban-league/catalog/players.json';
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('catalog');
  const raw=await response.json();
  return {clubsById:new Map(raw.clubs.map(c=>[c.id,c])),
    players:raw.players.map(p=>({id:p.id,displayName:p.display_name,clubId:p.club_id,misterId:p.mister_id}))};
}

export async function sharedProjection({at,day,kickoff,data}){
  if(!data?.forecasts)return null;
  const now=Date.parse(at);
  const {market,rows,forecasts,health,past,calendar,scoring,daily}=data;
  const round=upcoming(forecasts,now,calendar);
  if(!round||round.day!==day||round.start!==Date.parse(kickoff)||round.clubs.size!==20||
     [...round.clubs.values()].some(c=>c.odds.size<11)||
     !(Date.parse(market.capturedAt)>now-86400000&&Date.parse(market.capturedAt)<=now+300000))return null;
  const [people,bans]=await Promise.all([catalog(),readBans()]);
  const confirmed=activeBans(bans,day,now);
  if(!confirmed||confirmed.unmatched.length||now-Date.parse(confirmed.at)>86400000)return null;
  return {market,rows,round,catalog:people,health:[...health,...confirmed.rows],past,
    now,scoring,calendar,daily,model:{playersByMisterId:new Map()}};
}

export async function recommendation(packet,participant,shared=sharedProjection(packet)){
  const input=await shared;
  if(!input)return null;
  const {daily,now}=input;
  const base=prepare({...input,participant});
  if(!base.scoredAt||!base.shapes.size)return null;
  const own=base.players.filter(p=>p.own).map(p=>reprice(p,p.value));
  const original=selectTeam(base,own);
  return dailyReview(original,daily,now)?.applied||original;
}
