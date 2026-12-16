export {assess} from './history.mjs?v=294';
// Scheduled recommendations are immutable. Re-evaluate all live prices and
// eligibility before using one on the pitch. Never use it in a simulation.
import {hour,num} from './advice.mjs?v=285';
const stages=[[48,'Previa'],[25,'Mercado']];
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
export {selectXI} from './core.mjs?v=293';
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

const fmt=t=>new Date(t).toLocaleString('es-US',{timeZone:'America/New_York',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true}).replace(/ | /g,' ');
export function brief({round,reports,now,applied,simulation,escape,mode='captains',dealReady=false}){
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
  return html+'</section>';
}
