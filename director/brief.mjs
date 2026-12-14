import {decode} from './projection.mjs?v=276';
import {timeline} from './fixtures.mjs?v=276';
// Scheduled recommendations are immutable. Re-evaluate all live prices and
// eligibility before using one on the pitch. Never use it in a simulation.
import {bestXI,bonus} from './core.mjs?v=277';
import {hour,num} from './advice.mjs?v=276';
const stages=[[48,'Previa'],[25,'Mercado'],[1,'Once final']];
const stamp=v=>Date.parse(v);
const score=x=>Math.round(x*10)/10;
const valid=(r,round,now)=>r?.version==='director-v1'&&r.day===round.day&&stamp(r.kickoff)===round.start&&
  now<round.start&&stamp(r.createdAt)<=now&&stamp(r.createdAt)>=round.start-r.stage*hour&&
  stages.some(([s])=>s===r.stage)&&['complete','partial'].includes(r.status)&&
  Array.isArray(r.pick?.xi)&&r.pick.xi.length===11;
export function currentReports(reports,round,now){
  return (Array.isArray(reports)?reports:[]).filter(r=>valid(r,round,now)).sort((a,b)=>a.stage-b.stage);
}
export function snapshot(xi){
  if(!xi?.captain||xi.lineup.length!==11)throw Error('no_complete_xi');
  const alt=xi.lineup.filter(p=>p.eligible&&p!==xi.captain).sort((a,b)=>b.extra-a.extra||b.chance-a.chance)[0];
  return {captain:xi.captain.id,alt:alt?.id??null,total:score(xi.total),
    xi:xi.lineup.map(p=>({id:p.id,name:p.name,team:p.team,player:p.person.id,position:p.position,
      mult:p.mult,chance:p.probability,extra:score(p.extra),base:score(p.base)}))};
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
export function reconcile(result,r,now){
  if(!r||!valid(r,result.round,now)||now-result.capturedAt>24*hour||result.capturedAt<stamp(r.marketAt)||
     result.own.some(p=>p.value!==p.price))return null;
  const pick=r.pick;
  // A new signing, an unexpected starter or a revised forecast can change the
  // optimum. Keep a readable dated report, but fall back to the fresh model.
  if(!result.xi?.captain||!Array.isArray(r.model?.xi)||result.xi.captain.id!==r.model?.captain||
      !result.xi.lineup.every(p=>r.model.xi.some(x=>x.id===p.id)))return null;
  const lineup=pick.xi.map(x=>result.own.find(p=>p.id===x.id&&p.team===x.team&&p.person?.id===x.player&&
    p.position===x.position&&p.mult===x.mult&&p.supported&&p.chance>0&&
    !(p.status==='doubt'&&x.chance!==null)&&!(Number.isFinite(x.chance)&&
      (p.probability===null||p.probability<x.chance-10))));
  if(lineup.some(p=>!p)||new Set(lineup).size!==11)return null;
  const shape=['PT','DF','MC','DL'].map(pos=>lineup.filter(p=>p.position===pos).length);
  const formation=shape.slice(1).join('-');
  const captain=lineup.find(p=>p.id===pick.captain&&p.eligible);
  if(!captain||shape[0]!==1||!result.shapes.has(formation))return null;
  const total=lineup.reduce((sum,p)=>sum+p.base,captain.extra);
  return {...result,xi:{formation,lineup,captain,total},captains:lineup.filter(p=>p.eligible)
    .sort((a,b)=>b.extra-a.extra||b.chance-a.chance)};
}

// Never infer a zero from missing data. A verified non-appearance contributes
// zero to the XI only. Do not add it to the player's average.
export function assess(r,model,past,scoring,calendar){
  const games=scoring?.season==='2026-27'?timeline(past,calendar):null;
  function measure(pick){
    if(!Array.isArray(pick?.xi)||pick.xi.length!==11||!pick.xi.some(p=>p.id===pick.captain))return null;
    let seen=0,starts=0,scored=0,total=0,extra=null,altExtra=null,brier=0,predicted=0;
    for(const p of pick.xi){
      const row=past.find(g=>g.team===p.team&&g.matchday===r.day&&g.status==='evaluated');
      const ids=row?.official_starters?.map(x=>x.id);
      if(ids?.length===11&&new Set(ids.filter(Boolean)).size===11){
        const played=Number(ids.includes(p.player));
        starts+=played;seen++;
        if(Number.isFinite(p.chance)){brier+=(p.chance/100-played)**2;predicted++;}
      }
      const day=model.playersByMisterId.get(p.id)?.matchdays.find(d=>d.matchday===r.day);
      const evidence=games&&decode(scoring.cards?.[p.id],p.team,games,Date.parse(scoring.at),0).find(g=>g.day===r.day);
      const known=evidence?.role==='x'?0:evidence?.base;
      const published=Number.isFinite(day?.points)?Math.round(day.points):null;
      if(day?.provisional||known!=null&&published!=null&&known!==published)continue;
      const base=known??published;
      if(base===null)continue;
      const award=bonus(base,p.mult===3?1:p.mult===2?5000000:10000001);
      total+=base;scored++;
      if(p.id===pick.captain){extra=award;total+=award;}
      if(p.id===pick.alt)altExtra=award;
    }
    return {starts,seen,scored,extra,altExtra,total:scored===11?total:null,brier:predicted?brier/predicted:null,predicted};
  }
  const pick=measure(r.pick),base=measure(r.model);
  if(!pick||!base)return null;
  return {...pick,day:r.day,delta:pick.total!==null&&base.total!==null?pick.total-base.total:null,
    modelExtra:base.extra,modelStarts:base.starts,modelSeen:base.seen};
}
const fmt=t=>new Date(t).toLocaleString('es-US',{timeZone:'America/New_York',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true}).replace(/ | /g,' ');
export function brief({round,reports,now,applied,simulation,history,escape,mode='captains',dealReady=false}){
  const list=currentReports(reports,round,now),latest=list[0];
  const timeline=stages.map(([s,title],i)=>{
    const done=list.find(r=>r.stage===s),t=round.start-s*hour;
    const state=done?(done.status==='complete'?'done':'partial'):t>now?'next':now<t+hour?'due':'missing';
    const label={done:'Listo',partial:'Parcial',next:fmt(t).replace(', ','<br>'),due:'Por confirmar',missing:'Sin informe'}[state];
    return '<div class="dd-step '+state+'"><i aria-hidden="true">'+(done?(state==='done'?'✓':'!'):i+1)+'</i><strong>'+title+'</strong><small>'+label+'</small></div>';
  }).join('');
  let html='<section class="dd-brief" aria-label="Informes de jornada"><div class="dd-progress">'+timeline+'</div>';
  if(latest){
    const focus=mode==='deals'?list.find(r=>r.stage===25):list.find(r=>r.stage!==25);
    const body=list.filter(r=>mode!=='deals'||r.stage===25).map(r=>{
      const cap=r.pick.xi.find(p=>p.id===r.pick.captain),alt=r.pick.xi.find(p=>p.id===r.pick.alt);
      if(!cap)return '';
      const bars=[cap,alt].filter(Boolean).map(p=>'<div class="dd-bar"><b>'+escape(p.name)+'</b><meter min="0" max="'+
        Math.max(cap.extra,alt?.extra??0,1)+'" value="'+Number(p.extra)+'"></meter><strong>+'+num(p.extra)+'</strong></div>').join('');
      const sources=(Array.isArray(r.sources)?r.sources:[]).map(value=>{
        try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password)return '';
          return '<a target="_blank" rel="noreferrer" href="'+escape(u.href)+'">'+escape(u.hostname.replace(/^www\./,''))+'</a>';
        }catch{return '';}
      }).filter(Boolean).join(' · ');
      const closed=r.stage===25&&now>=round.cutoff;
      const changed=r.stage===25&&r.deal&&!dealReady;
      const note=closed?'Cláusulas cerradas':changed?'Presupuesto o mercado actualizado · revisa la lista actual':r!==focus?'Informe anterior':
        simulation?'Simulación activa':r.stage===25?'Revisión de mercado':applied?'Aplicado al once':'Datos actualizados · revisa el cálculo actual';
      return '<details class="dd-insight" '+(r===focus&&!closed&&!changed&&mode!=='team'&&!simulation&&(applied||r.stage===25)?'open':'')+'><summary>'+stages.find(([s])=>s===r.stage)[1]+
        ' · IA · '+fmt(stamp(r.createdAt))+'</summary><small>'+note+'</small>'+
        '<p>'+escape(r.reason)+'</p>'+(r.stage===25?'':'<small>Puntos extra por el brazalete</small>'+bars)+
        '<p><b>Vigila</b> '+escape(r.risk)+'</p><small>'+sources+'</small></details>';
    }).join('');
    html+=body;
  }else html+='<small class="dd-pending">'+(now>=round.start-48*hour?'Sin informe guardado en esta lectura. Pulsa Actualizar para comprobarlo.':'Horas de Miami · Mientras llega el informe, ves el cálculo de tu plantilla.')+'</small>';
  if(list.find(r=>r.stage===48)?.lesson)html+='<details class="dd-history"><summary>Qué aprendimos</summary><p>'+
    escape(list.find(r=>r.stage===48).lesson)+'</p></details>';
  if(history.length)html+='<details class="dd-history"><summary>Resultados del pronóstico</summary>'+
    history.map(h=>'<div><b>J'+h.day+'</b> · '+(h.seen?h.starts+' de '+h.seen+' titulares verificados':'Titulares pendientes')+
      '<small>Extra del capitán '+(h.extra===null?'pendiente':num(h.extra))+' · '+(h.total===null?h.scored+'/11 con puntos':num(h.total)+' puntos')+
      (h.delta===null?'':' · '+(h.delta>0?'+':'')+num(h.delta)+' frente al cálculo inicial')+'</small></div>').join('')+
    '<small>Cuentan las fichas de Mister y los resultados publicados. Una ausencia confirmada vale cero en el once. Si faltan datos o no coinciden, queda pendiente.</small></details>';
  return html+'</section>';
}
