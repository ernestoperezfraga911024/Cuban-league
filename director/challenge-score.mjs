// Results use the immutable pre-match selections, never the current optimizer.
import {decode} from './projection.mjs?v=288';
import {timeline} from './fixtures.mjs?v=276';

export const mainKeys=()=>['human','balanced','review'];
export const styleKeys=['safe','balanced','bold'];
const positions=['PT','DF','MC','DL'];
const numeric=v=>v==null||v===''||typeof v==='boolean'?NaN:Number(String(v).replace(',','.'));
const marked=p=>p.is_captain===true||p.is_captain==='true';

function actual(row,model,catalog,participant){
  if(!row||row.published===false)return {reason:'Aún falta publicar tu once.'};
  if(row.has_postponed_matches)return {reason:'Hay partidos aplazados. Resultado provisional.'};
  if(row.negative_balance_no_score)return {excluded:true,reason:'Sin puntuación oficial. Jornada excluida.'};
  let raw=row.lineup;
  if(typeof raw==='string'){try{raw=JSON.parse(raw);}catch{return {reason:'Alineación pendiente de validar.'};}}
  const lineup=Array.isArray(raw)?raw:raw?.players;
  if(lineup?.length!==11||lineup.filter(marked).length>1)return {reason:'Falta el once completo.'};
  const people=[];
  for(const p of lineup){
    const person=catalog.playersById.get(p.player_id);
    const appearance=model?.playersById.get(p.player_id)?.matchdays.find(m=>m.matchday===row.matchday);
    const entry=appearance?.appearances.find(a=>a.participantId===participant.id);
    if(!person?.misterId||!entry||appearance.provisional||!Number.isFinite(appearance.points)||
       !Number.isFinite(entry.captainBonus)||!positions.includes(p.position))
      return {reason:'Once incompleto o puntuaciones sin confirmar.'};
    const captain=marked(p),mult=captain?numeric(p.captain_multiplier):1;
    if(![1,1.5,2,3].includes(mult))return {reason:'Multiplicador sin confirmar.'};
    people.push({id:person.misterId,person,position:p.position,team:p.club_id||person.clubId,
      base:appearance.points,captain,mult,extra:entry.captainBonus});
  }
  if(new Set(people.map(p=>p.id)).size!==11)return {reason:'Identidades pendientes de validar.'};
  const sum=people.reduce((n,p)=>n+p.base+p.extra,0);
  if(!Number.isFinite(numeric(row.points))||Math.abs(numeric(row.points)-sum)>.006)
    return {reason:'El total publicado no coincide con el once. En revisión.'};
  return {people};
}

function summarize(players,official,day){
  const base=players.reduce((n,p)=>n+p.base,0);
  const captain=players.find(p=>p.captain),bonus=captain?.extra??0;
  let seen=0,starts=0;
  for(const player of players){
    const ids=official.get(day+'/'+player.team);
    if(ids){seen++;if(ids.has(player.person.id))starts++;}
  }
  const formation=positions.slice(1).map(pos=>players.filter(p=>p.position===pos).length).join('-');
  return {players,base,bonus,total:base+bonus,captain,formation,seen,starts};
}

export function season({participant,records,rows,model,catalog,scoring,calendar=[],past=[],now=Date.now()}){
  const games=timeline(past,calendar),official=new Map();
  const byId=new Map(catalog.players.filter(p=>p.misterId).map(p=>[p.misterId,p]));
  for(const r of past){
    const ids=new Set(r.official_starters?.map(p=>p.id));
    if(r.status==='evaluated'&&ids.size===11&&!ids.has(undefined))official.set(r.matchday+'/'+r.team,ids);
  }
  const cards=new Map();
  function score(id,team,day){
    const posted=model?.playersByMisterId.get(id)?.matchdays.find(m=>m.matchday===day);
    if(posted&&(posted.provisional||!Number.isFinite(posted.points)))return null;
    const key=id+'/'+team;
    if(!cards.has(key)){
      const notes=scoring?.season==='2026-27'?decode(scoring.cards?.[id],team,games,Math.min(now,Date.parse(scoring.at)),0):[];
      cards.set(key,new Map(notes.map(g=>[g.day,g.role==='x'?0:g.base])));
    }
    const value=cards.get(key).get(day);
    if(value!=null&&posted&&Math.abs(value-posted.points)>.006)return null;
    return value??posted?.points??null;
  }
  const days=[];
  for(const c of calendar){
    const {day}=c,kickoff=Date.parse(c.kickoff);
    if(!(day>=17&&day<=38&&kickoff<=now))continue;
    const record=records.find(s=>s.participant_id===participant.id&&s.day===day&&Date.parse(s.kickoff)===kickoff);
    const item={day,kickoff,teams:{}};
    days.push(item);
    const frozen=Date.parse(record?.frozen_at);
    if(!((record?.daily||frozen>=kickoff-3600000)&&frozen<kickoff)){
      item.excluded=true;item.reason='Sin pronóstico guardado a tiempo. Fuera del marcador.';continue;
    }
    item.frozen=frozen;
    const {squad,plans}=record;
    if(!plans?.balanced){item.excluded=true;item.reason='Sin once completo al cierre. Fuera del marcador.';continue;}
    const published=rows.filter(r=>r.matchday===day&&r.participant_name===participant.name&&r.published!==false);
    const row=published.length===1?published[0]:null;
    const {people,reason,excluded}=actual(row,model,catalog,participant);
    if(reason){item.reason=reason;item.excluded=!!excluded;continue;}
    if(people.some(p=>!squad[p.id])){
      item.excluded=true;item.reason='La plantilla cambió después del pronóstico. Jornada no comparable.';continue;
    }
    const realCaptain=people.find(p=>p.captain);
    // The public projection is daily.pick. The authenticated reader returns
    // the daily envelope and also supports the original packed selection.
    const pick=record.daily?.pick??record.daily;
    const review=Array.isArray(pick?.xi)?[pick.captain,...pick.xi.map(p=>p?.id)]:record.pick;
    if(!Array.isArray(review)||review.length!==12||new Set(review.slice(1)).size!==11||
       review.slice(1).some(id=>typeof id!=='string'||!Object.hasOwn(squad,id))||
       (review[0]!==null&&!review.slice(1).includes(review[0]))){
      item.excluded=true;item.reason='Sin once completo de la IA guardado a tiempo. Fuera del marcador.';continue;
    }
    const choices={balanced:plans.balanced,safe:plans.safe,bold:plans.bold,review};
    if(realCaptain&&Object.values(choices).some(choice=>choice?.[0]===realCaptain.id)&&
       squad[realCaptain.id][1]!==realCaptain.mult){
      item.excluded=true;item.reason='Cambió el multiplicador del mismo capitán. Jornada no comparable.';continue;
    }
    function grade(plan){
      if(!Array.isArray(plan)||plan.length!==12)return null;
      const [captain,...ids]=plan;
      if(new Set(ids).size!==11||(captain!==null&&!ids.includes(captain)))return null;
      const players=[];
      for(const id of ids){
        const person=byId.get(id),[position,mult,club]=squad[id]||[];
        if(!person||!positions.includes(position)||![1.5,2,3].includes(mult))return null;
        const team=club||person.clubId;
        const base=score(id,team,day);
        if(!Number.isFinite(base))return null;
        players.push({person,id,team,position,mult,base,captain:captain===id,
          extra:captain===id?Math.round(base*mult)-base:0});
      }
      return summarize(players,official,day);
    }
    item.teams.human=summarize(people,official,day);
    for(const [key,plan] of Object.entries(choices))item.teams[key]=grade(plan);
    if(people.some(p=>score(p.id,p.team,day)===null)||mainKeys().some(k=>!item.teams[k]))
      item.reason='Faltan notas definitivas o hay discrepancias. Pendiente de revisión.';
  }
  return days.sort((a,b)=>a.kickoff-b.kickoff);
}

// Compare only rounds with equivalent coverage. Shared firsts count as ties.
export function standings(days,keys,metric='total'){
  const comparable=days.filter(d=>!d.reason&&keys.every(k=>d.teams[k]));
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
