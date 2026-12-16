// Only predictions captured before kickoff. Official XIs and points are re-read
// so that corrections change the evaluation, never the original prediction.
import {decode} from './projection.mjs?v=293';
import {timeline} from './fixtures.mjs?v=276';
import {bonus} from './core.mjs?v=293';

export function assess(r,model,past,scoring,calendar,now=Date.now()){
  const games=scoring?.season==='2026-27'?timeline(past,calendar):null;
  const slate=calendar?.find(c=>c.day===r.day);
  function measure(pick){
    const xi=pick?.xi;
    if(!Array.isArray(xi)||xi.length>11||new Set(xi.map(p=>p.id)).size!==xi.length||
      (pick.captain!=null&&!xi.some(p=>p.id===pick.captain)))return null;
    let scored=0,total=0,extra=null,altExtra=null,brier=0,predicted=0;
    const hits=[],misses=[],pending=[],unused=[],subs=[],low=[];
    for(const p of xi){
      const fixture=slate?.games?.find(([home,away])=>p.team===home||p.team===away);
      const official=past.filter(g=>g.team===p.team&&g.matchday===r.day&&g.status==='evaluated'&&
        (!fixture||g.home===fixture[0]&&g.away===fixture[1]&&Date.parse(g.kickoff_at)===Date.parse(fixture[2])));
      const ids=official.length===1?official[0].official_starters?.map(x=>x.id):null;
      if(p.player&&ids?.length===11&&new Set(ids.filter(Boolean)).size===11){
        const played=ids.includes(p.player);
        (played?hits:misses).push(p.player);
        if(Number.isFinite(p.chance)){brier+=(p.chance/100-Number(played))**2;predicted++;}
      }else pending.push(p.player);
      const day=model?.playersByMisterId?.get(p.id)?.matchdays.find(d=>d.matchday===r.day);
      const cutoff=games?Math.min(now,Date.parse(scoring.at)):NaN;
      const evidence=Number.isFinite(cutoff)?decode(scoring.cards?.[p.id],p.team,games,cutoff,0).find(g=>g.day===r.day):null;
      const known=evidence?.role==='x'?0:evidence?.base;
      const published=Number.isFinite(day?.points)?Math.round(day.points):null;
      if(day?.provisional||known!=null&&published!=null&&known!==published)continue;
      const base=known??published;
      if(base===null)continue;
      // A missing rating never explains a missed start. Classify only confirmed roles.
      if(p.player&&misses.includes(p.player)){
        if(evidence?.role==='x')unused.push(p.player);
        if(evidence?.role==='b')subs.push(p.player);
      }
      if(p.player&&hits.includes(p.player)&&base<=0&&(!evidence?.role||evidence.role==='s'))low.push(p.player);
      const award=bonus(base,p.mult===3?1:p.mult===2?5000000:10000001);
      total+=base;scored++;
      if(p.id===pick.captain){extra=award;total+=award;}
      if(p.id===pick.alt)altExtra=award;
    }
    return {hits,misses,pending,unused,subs,low,size:xi.length,starts:hits.length,seen:hits.length+misses.length,
      captain:xi.find(p=>p.id===pick.captain)?.player,scored,extra,altExtra,
      total:scored===11?total:null,brier:predicted?brier/predicted:null,predicted};
  }
  const pick=measure(r.pick),base=measure(r.model);
  if(!pick||!base)return null;
  const delta=pick.total!==null&&base.total!==null?pick.total-base.total:null;
  const captainDelta=delta!==null&&pick.extra!==null&&base.extra!==null?pick.extra-base.extra:null;
  const lineupDelta=captainDelta===null?null:delta-captainDelta;
  return {...pick,day:r.day,delta,captainDelta,lineupDelta,
    modelExtra:base.extra,modelStarts:base.starts,modelSeen:base.seen};
}

const closed=(calendar,now)=>calendar.filter(c=>c.day>=17&&c.day<=38&&Date.parse(c.kickoff)<=now)
  .sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff));

export function recordsFor({id,records,model,past,scoring,calendar,now=Date.now()}){
  const result=[];
  for(const [index,c] of closed(calendar,now).entries()){
    const kickoff=Date.parse(c.kickoff);
    const matches=records.filter(r=>r.participant_id===id&&r.day===c.day&&Date.parse(r.kickoff)===kickoff&&
      Date.parse(r.frozen_at)<kickoff&&r.daily);
    function snapshot(list){
      if(list.length!==1)return null;
      const r=list[0],h=assess({...r.daily,day:c.day},model,past,scoring,calendar,now);
      return h?{...h,at:r.frozen_at,players:r.daily.pick.xi.map(p=>p.player)}:null;
    }
    const original=snapshot(matches.filter(r=>!r.closing));
    const last=snapshot(matches.filter(r=>r.closing));
    // Never count two predictions in one matchday or predate a newer daily report.
    const closing=!!last&&(!original||Date.parse(last.at)>=Date.parse(original.at));
    const h=closing?last:original;
    if(h)result.push({...h,closing,original:closing?original:null,recent:index<5});
  }
  return result;
}

async function rows(config,table,params,signal){
  const url=new URL(config.url+'/rest/v1/'+table);
  url.search=new URLSearchParams(params);
  const res=await fetch(url,{headers:{apikey:config.publishableKey},credentials:'omit',cache:'no-store',signal});
  if(!res.ok)throw Error('history_unavailable');
  const body=await res.json();
  if(!Array.isArray(body))throw Error('bad_history');
  return body;
}
// The common request never carries a participant ID or a session.
export function readPublished(config,signal,calendar){
  const days=calendar.map(c=>c.day).filter(Number.isInteger);
  return days.length?rows(config,'director_challenge',{select:'participant_id,day,kickoff,frozen_at,daily',
    day:'in.('+days.join(',')+')',order:'kickoff.desc'},signal):Promise.resolve([]);
}
export async function loadHistory({participant,readChallenge,config,signal,archive,now=Date.now()}){
  const played=closed(archive.calendar||[],now);
  if(!played.length)return [];
  const [records,past,last]=await Promise.all([
    participant?readPublished(config,signal,played):readChallenge(signal,true),
    played.length>5?rows(config,'forecast_history_public',{select:'matchday,team,home,away,kickoff_at,status,official_starters',
      matchday:'gte.17',season:'eq.2026-27',status:'eq.evaluated',limit:'500'},signal).catch(()=>archive.past):archive.past,
    participant?rows(config,'director_last_xi',{select:'participant_id,day,kickoff,frozen_at,daily',
      day:'in.('+played.map(c=>c.day).join(',')+')'},signal).catch(()=>[]):[]
  ]);
  return recordsFor({...archive,id:participant?.id??1,records:[...records,...last.map(r=>({...r,closing:true}))],past,now});
}

export function evaluation(records){
  const recent=records.filter(r=>r.recent).slice(0,5);
  const sum=key=>recent.reduce((n,r)=>n+r[key],0);
  const comparable=recent.filter(r=>Number.isFinite(r.delta));
  return {count:recent.length,starts:sum('starts'),seen:sum('seen'),unknown:sum('size')-sum('seen'),
    comparable:comparable.length,net:comparable.length?comparable.reduce((n,r)=>n+r.delta,0):null};
}

const signed=n=>n===null?'pendiente':(n>0?'+':'')+n;
const date=t=>new Date(t).toLocaleString('es-ES',{timeZone:'America/New_York',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
const games=n=>n+(n===1?' jornada':' jornadas');
export function historyView(records,catalog,escape){
  if(!records.length)return '<p class="dd-note">Desde la J17, aquí verás los aciertos y errores del Director cuando empiece cada jornada. Podrás comparar el informe diario con el último once guardado antes del primer partido.</p>';
  const h=evaluation(records);
  const name=id=>escape(catalog.playersById.get(id)?.displayName||id||'Sin identificar');
  const group=(text,ids)=>ids.length?'<p><b>'+text+'</b> · '+ids.map(name).join(', ')+'</p>':'';
  const line=r=>'<details class="dd-history-row"><summary><b>J'+r.day+'</b><span>'+
    (r.seen?r.starts+' de '+r.seen+' titulares':'Titulares pendientes')+'</span><strong>'+
    (r.total===null?r.scored+'/11 notas':r.total+' pts')+'</strong></summary>'+
    '<small>'+(r.closing?'Último once guardado':'Informe diario · Sin cierre disponible')+' · '+date(r.at)+' · Miami</small>'+
    (r.size<11?'<p>Once incompleto · '+r.size+' de 11 plazas cubiertas.</p>':'')+
    group('Aciertos',r.hits)+group('No fueron titulares',r.misses)+group('Por verificar',r.pending)+
    group('No jugaron',r.unused||[])+group('Entraron desde el banco',r.subs||[])+group('Titulares con cero o menos',r.low||[])+
    (Number.isFinite(r.captainDelta)&&(r.captainDelta||r.lineupDelta)?'<p>Frente a la fórmula · Once sin bono '+signed(r.lineupDelta)+' pts · Bono de capitán '+signed(r.captainDelta)+' pts</p>':'')+
    '<p><b>Capitán</b> · '+(r.captain?name(r.captain)+' · Bono '+signed(r.extra):'Sin elección')+'</p>'+
    (r.delta===null?'<p>Faltan datos para comparar los dos onces.</p>':'<p>Director '+r.total+' pts · Fórmula '+(r.total-r.delta)+' pts · Diferencia '+signed(r.delta)+'</p>')+
    (r.original?'<details><summary>Informe diario · '+date(r.original.at)+' · Miami</summary>'+
      group('Once original',r.original.players)+'<p>Capitán · '+(r.original.captain?name(r.original.captain):'Sin elección')+
      '</p><p>'+r.original.starts+' de '+r.original.seen+' titulares verificados · '+
      (r.original.total===null?'Puntos pendientes':r.original.total+' pts')+'</p></details>':'')+'</details>';
  const old=records.filter(r=>!r.recent);
  return '<div class="dd-results"><small>Últimas 5 jornadas · '+games(h.count)+' con pronóstico</small>'+
    '<div class="dd-tally"><div><b>'+(h.seen?Math.round(100*h.starts/h.seen)+' %':'—')+'</b>Acierto</div>'+
    '<div><b>'+h.starts+'</b>Aciertos</div><div><b>'+(h.seen-h.starts)+'</b>Errores</div></div>'+
    (h.unknown?'<p>Por verificar · '+h.unknown+' posibles titulares.</p>':'')+
    (h.comparable?'<p><b>'+signed(h.net)+' pts</b> frente a la fórmula en '+games(h.comparable)+' con ambos onces completos.</p>':'')+
    records.filter(r=>r.recent).map(line).join('')+
    (old.length?'<details><summary>Jornadas anteriores</summary>'+old.map(line).join('')+'</details>':'')+
    '<small>Se evalúa el último once equilibrado guardado antes del primer partido. Si falta el cierre, se usa el informe diario. Solo cuentan titularidades verificadas. Los puntos incluyen el bono del capitán.</small></div>';
}
