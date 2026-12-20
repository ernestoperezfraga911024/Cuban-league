// Only director_last_xi is eligible. Never rebuild a prediction after kickoff.
import {decode} from './projection.mjs?v=288';
import {timeline} from './fixtures.mjs?v=276';

export const mainKeys=()=>['human','balanced','review'];
export const styleKeys=['safe','balanced','bold'];
const positions=['PT','DF','MC','DL'];
const numeric=v=>v==null||v===''||typeof v==='boolean'?NaN:Number(String(v).replace(',','.'));
const marked=p=>p.is_captain===true||p.is_captain==='true';
function lineup(row){
  let raw=row?.lineup;
  if(typeof raw==='string'){try{raw=JSON.parse(raw);}catch{return [];}}
  return Array.isArray(raw)?raw:Array.isArray(raw?.players)?raw.players:[];
}

function actual(row,model,catalog,participant){
  if(!row)return {reason:'Aún falta publicar tu once.'};
  if(row.negative_balance_no_score)return {excluded:true,reason:'Sin puntuación oficial. Jornada excluida.'};
  const raw=lineup(row);
  if(raw.length!==11||raw.filter(marked).length>1)return {reason:'Falta el once completo.'};
  const people=[];
  for(const p of raw){
    const person=catalog.playersById.get(p.player_id);
    const appearance=model?.playersById.get(p.player_id)?.matchdays.find(m=>m.matchday===row.matchday);
    const entry=appearance?.appearances.find(a=>a.participantId===participant.id);
    if(!person?.misterId||!entry||!Number.isFinite(entry.points)||
       !Number.isFinite(entry.captainBonus)||!positions.includes(p.position))
      return {reason:'Once incompleto o puntuaciones sin confirmar.'};
    const captain=marked(p),mult=captain?numeric(p.captain_multiplier):1;
    if(![1,1.5,2,3].includes(mult))return {reason:'Multiplicador sin confirmar.'};
    people.push({id:person.misterId,person,position:p.position,team:p.club_id||person.clubId,
      base:entry.points,captain,mult,extra:entry.captainBonus});
  }
  if(new Set(people.map(p=>p.id)).size!==11)return {reason:'Identidades pendientes de validar.'};
  const sum=people.reduce((n,p)=>n+p.base+p.extra,0);
  if(!Number.isFinite(numeric(row.points))||Math.abs(numeric(row.points)-sum)>.006)
    return {reason:'El total publicado no coincide con el once. En revisión.'};
  return {people};
}

function summarize(players,official,day){
  const rated=players.filter(p=>Number.isFinite(p.base)),base=rated.reduce((n,p)=>n+p.base,0);
  const captain=players.find(p=>p.captain),bonus=captain?.extra??0;
  let seen=0,starts=0;
  for(const player of players){
    const ids=official.get(day+'/'+player.team);
    if(ids){seen++;if(ids.has(player.person.id))starts++;}
  }
  const formation=positions.slice(1).map(pos=>players.filter(p=>p.position===pos).length).join('-');
  return {players,base,bonus,total:base+bonus,captain,formation,seen,starts,rated:rated.length};
}

export function season({participant,records,rows,model,catalog,scoring,calendar=[],past=[],now=Date.now()}){
  const games=timeline(past,calendar),official=new Map(),days=[];
  const byId=new Map(catalog.players.filter(p=>p.misterId).map(p=>[p.misterId,p]));
  for(const r of past){
    const ids=new Set(r.official_starters?.map(p=>p.id));
    if(r.status==='evaluated'&&ids.size===11&&!ids.has(undefined))official.set(r.matchday+'/'+r.team,ids);
  }
  const cards=new Map();
  function card(id,team,day){
    const key=id+'/'+team;
    if(!cards.has(key)){
      const at=Date.parse(scoring?.at);
      const notes=scoring?.season==='2026-27'&&Number.isFinite(at)&&at<=now+300000?
        decode(scoring.cards?.[id],team,games,Math.min(now,at),0):[];
      cards.set(key,new Map(notes.map(g=>[g.day,g.role==='x'?0:g.base])));
    }
    return cards.get(key).get(day);
  }
  for(const c of calendar){
    const {day}=c,kickoff=Date.parse(c.kickoff);
    if(!(day>=17&&day<=38&&kickoff<=now))continue;
    const matches=records.filter(r=>r.participant_id===participant.id&&r.day===day&&Date.parse(r.kickoff)===kickoff&&
      Date.parse(r.frozen_at)>=kickoff-15*60000&&Date.parse(r.frozen_at)<kickoff);
    const record=matches.length===1?matches[0]:null;
    const item={day,kickoff,teams:{}},teams=item.teams;
    days.push(item);
    const published=rows.filter(r=>r.matchday===day&&r.published!==false);
    const own=published.filter(r=>r.participant_name===participant.name);
    const row=own.length===1?own[0]:null;
    item.live=!row||!!row.has_postponed_matches;
    item.updated=Date.parse(row?.updated_at);
    const {people,reason,excluded}=actual(row,model,catalog,participant);
    // The importer removes pending games for the whole league. A nonzero
    // contribution proves both clubs were included. A zero alone proves nothing.
    const included=new Set();
    if(item.live)for(const r of published){
      if(r.negative_balance_no_score)continue;
      for(const p of lineup(r)){
        const team=p.club_id||catalog.playersById.get(p.player_id)?.clubId;
        if(!numeric(p.displayed_points)||!team)continue;
        included.add(team);
        const fixture=games.get(team+'/'+day);
        if(fixture)included.add(fixture.opponent);
      }
    }
    const real=new Map(people?.map(p=>[p.id,p]));
    let conflict=false;
    function score(id,team){
      const posted=model?.playersByMisterId.get(id)?.matchdays.find(m=>m.matchday===day);
      const value=card(id,team,day),personal=real.get(id);
      const base=personal?.base??posted?.points;
      if(personal?.captain&&[record?.daily?.model,record?.daily?.pick].some(plan=>plan?.captain===id&&
         plan.xi?.find?.(p=>p?.id===id)?.mult!==personal.mult))conflict=true;
      if(!item.live&&posted&&(posted.provisional||!Number.isFinite(posted.points)||
          value!=null&&Math.abs(value-posted.points)>.006))conflict=true;
      if(Number.isFinite(base)){
        if(item.live&&base===0&&!included.has(team)&&value!==0)return null;
        return base;
      }
      // Only use a scorecard for an unselected player once that game was imported.
      return !item.live||included.has(team)?value??null:null;
    }
    function pending(team){
      return games.get(team+'/'+day)?.at>now?'Por jugar':'Sin nota';
    }
    if(people)teams.human=summarize(people.map(p=>{
      const base=score(p.id,p.team);
      return base===null?{...p,base,extra:null,pending:pending(p.team)}:p;
    }),official,day);
    if(!record){
      item.excluded=true;item.reason='Sin acta definitiva válida antes del primer partido. Fuera del marcador.';continue;
    }
    item.frozen=Date.parse(record.frozen_at);
    function grade(plan){
      const xi=plan?.xi;
      if(!Array.isArray(xi)||!xi.length||xi.length>11||new Set(xi.map(p=>p?.id)).size!==xi.length||
         (plan.captain!==null&&!xi.some(p=>p?.id===plan.captain)))return null;
      const players=[];
      for(const p of xi){
        const person=byId.get(p?.id);
        if(!person||person.id!==p.player||!positions.includes(person.position)||!p.team||![1.5,2,3].includes(p.mult))return null;
        const base=score(p.id,p.team),captain=p.id===plan.captain;
        players.push({person,id:p.id,team:p.team,position:person.position,mult:p.mult,base,captain,
          pending:base===null?pending(p.team):null,extra:base===null?null:captain?Math.round(base*p.mult)-base:0});
      }
      return summarize(players,official,day);
    }
    for(const [key,plan] of Object.entries({balanced:'model',review:'pick',safe:'safe',bold:'bold'})){
      const team=grade(record.daily?.[plan]);
      if(team)teams[key]=team;
    }
    if(!teams.balanced||!teams.review){
      item.excluded=true;item.reason='Acta con datos incompletos. Fuera del marcador.';
    }else if(teams.balanced.players.length<11||teams.review.players.length<11){
      item.excluded=true;item.reason='El acta tiene plazas vacantes. No cuenta en el acumulado.';
    }else if(reason){
      item.reason=reason;item.excluded=!!excluded;
    }else if(item.live){
      item.reason='Resultado provisional. Los partidos pendientes y aplazados no suman hasta su publicación.';
    }else if(conflict||mainKeys().some(k=>teams[k].rated<11)){
      item.reason='Faltan notas definitivas o hay discrepancias. Pendiente de revisión.';
    }
  }
  return days.sort((a,b)=>a.kickoff-b.kickoff);
}

// Compare only rounds with equivalent coverage. Shared firsts count as ties.
export function standings(days,keys,metric='total'){
  const comparable=days.filter(d=>!d.reason&&keys.every(k=>d.teams[k]?.rated===11));
  const ranking=keys.map(key=>({key,points:0,wins:0,ties:0,series:[]}));
  for(const day of comparable){
    const scores=keys.map(k=>day.teams[k][metric]);
    const best=Math.max(...scores),tie=scores.filter(x=>x===best).length>1;
    for(const r of ranking){
      const value=day.teams[r.key][metric];
      r.points+=value;
      r.series.push({day:day.day,points:r.points});
      if(value===best)r[tie?'ties':'wins']++;
    }
  }
  ranking.sort((a,b)=>b.points-a.points);
  return {ranking,count:comparable.length};
}
export function impact(days){
  const stats={rounds:0,changed:0,captains:0,wins:0,losses:0,positive:0,negative:0,net:0};
  for(const {teams:{balanced:a,review:b},reason} of days){
    if(reason||!a||!b)continue;
    stats.rounds++;
    const captain=a.captain?.id!==b.captain?.id;
    if(captain)stats.captains++;
    if(!captain&&a.players.every(p=>b.players.some(q=>q.id===p.id)))continue;
    stats.changed++;
    const delta=b.total-a.total;
    if(delta>0){stats.wins++;stats.positive+=delta;}
    if(delta<0){stats.losses++;stats.negative+=delta;}
    stats.net+=delta;
  }
  return stats;
}
