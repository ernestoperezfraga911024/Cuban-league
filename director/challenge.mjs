import {season,standings,mainKeys,styleKeys,impact} from './challenge-score.mjs?v=294';
import {styles} from './coach.mjs?v=288';

const number=n=>n.toLocaleString('es-ES',{maximumFractionDigits:2});
const signed=n=>(n>0?'+':'')+number(n);
const metrics={total:'Total',base:'Once sin bono',bonus:'Brazalete'};
const labels={human:'Tú',balanced:'Algoritmo',review:'Director IA',safe:'Conservador',bold:'Agresivo'};
const colors={human:'#8ce6ba',balanced:'#f6ce82',review:'#b9c3ff'};
const time=ms=>new Date(ms).toLocaleString('es-ES',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'America/New_York'});
const rounds=n=>n===1?'1 jornada':n+' jornadas';
const cup='<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2v2q0 5 5 5m11-7h4v2q0 5-5 5m-5 3v5m-5 1h10"/></svg>';
function emblem(key,id){
  if(key==='balanced')return '<svg aria-hidden="true" width="32" height="32" viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="6" y="6" width="16" height="16" rx="4"/><path d="M10 2v4m8-4v4M10 22v4m8-4v4M2 10h4m-4 8h4m16-8h4m-4 8h4M10 15l3 3 5-8"/></svg>';
  if(key==='review')return '<span class="dc-director" aria-hidden="true"></span>';
  return '<img alt="" src="team-'+String(id).padStart(2,'0')+'.png">';
}
function graph(ranking,count){
  if(count<2)return '';
  const values=ranking.flatMap(r=>r.series.map(s=>s.points)),min=Math.min(0,...values),max=Math.max(...values,0);
  const y=n=>101-89*(n-min)/(max-min||1);
  const x=i=>12+296*i/(count-1);
  const lines=ranking.map((r,i)=>`<g stroke="${colors[r.key]}" fill="none">
    <polyline points="${r.series.map((s,j)=>x(j)+','+y(s.points)).join(' ')}" stroke-width="2.2" stroke-linejoin="round" stroke-dasharray="${['none','7 3','2 2'][i]}"/>
    ${r.series.map((s,j)=>`<circle cx="${x(j)}" cy="${y(s.points)}" r="${3.5-i*.65}" fill="#08271e"><title>J${s.day} · ${labels[r.key]} · ${number(s.points)} pts</title></circle>`).join('')}</g>`).join('');
  return `<section class="dc-chart"><h4>Evolución acumulada</h4><svg viewBox="0 0 320 124" aria-hidden="true">
    ${[12,41.7,71.3,101].map(v=>`<path d="M12 ${v}H308" stroke="#34544c" stroke-dasharray="2 3" />`).join('')}
    ${lines}${ranking[0].series.map((s,i)=>!i||i===count-1||count<=7||i%Math.ceil(count/6)===0&&i<count-2?`<text x="${x(i)}" y="120" fill="#b4cbc1" text-anchor="middle" font-size="10">J${s.day}</text>`:'').join('')}
  </svg><details><summary>Ver puntos acumulados</summary><table><thead><tr><th>J</th>${ranking.map(r=>'<th>'+labels[r.key]+'</th>').join('')}</tr></thead>
    <tbody>${ranking[0].series.map((s,i)=>'<tr><th>'+s.day+'</th>'+ranking.map(r=>'<td>'+number(r.series[i].points)+'</td>').join('')+'</tr>').join('')}</tbody></table></details></section>`;
}
function podium(ranking,count,id){
  const first=ranking[0].points;
  return `<div class="dc-podium">${ranking.map(r=>{
    const rank=ranking.findIndex(a=>a.points===r.points)+1;
    return `<div style="--tone:${colors[r.key]}" class="${count&&first===r.points?'dc-lead':''}">
      <div class="dc-medal">${emblem(r.key,id)}${count?'<b>'+rank+'º</b>':''}</div>
      <b>${labels[r.key]}</b><strong>${count?number(r.points):'—'}</strong>
      <small>${count?number(r.points/count)+' de media':'Sin puntuar'}</small>
      ${count?`<small>${r.wins} V · ${r.ties} E</small>`:''}</div>`;
  }).join('')}</div>${count?'<small>V = victorias en solitario · E = empates en el primer puesto.</small>':''}`;
}
function styleBoard(days){
  const {ranking,count}=standings(days,styleKeys);
  return `<section class="dc-box"><h4>Duelo de estilos</h4>
    <small>${count?rounds(count)+' con los tres onces evaluados.':'Comparamos los tres estilos cuando haya resultados.'}</small>
    ${ranking.map(r=>`<div class="dc-row"><span>${styles.find(s=>s.id===r.key).label}</span><b>${count?number(r.points)+' pts':'—'}</b></div>`).join('')}
    <small>Equilibrado aplica la regla del 70 % de titularidad. Tu selección en el simulador no altera el historial.</small></section>`;
}
function reviewBoard(days){
  const s=impact(days);
  return `<section class="dc-box"><h4>Impacto de la IA</h4>
    <small>${s.rounds?rounds(s.rounds)+' frente a Equilibrado.':'Se medirá desde el primer resultado comparable.'}</small>
    ${s.rounds?`<div class="dc-row">Decisiones distintas<b>${s.changed}</b></div>
      <div class="dc-row">Cambios de capitán<b>${s.captains}</b></div>
      <div class="dc-row">Mejoras · Retrocesos · Empates<b>${s.wins} · ${s.losses} · ${s.changed-s.wins-s.losses}</b></div>
      <div class="dc-row">Puntos ganados / perdidos<b>${signed(s.positive)} / ${signed(s.negative)}</b></div>
      <div class="dc-row">Diferencia neta<b>${signed(s.net)} pts</b></div>`:''}</section>`;
}

function field(team,reference,escape,portrait){
  const diff=p=>!reference.players.some(q=>q.id===p.id&&q.captain===p.captain);
  return `<div class="dd-pitch dc-field">${['DL','MC','DF','PT'].map(pos=>{
    const line=team.players.filter(p=>p.position===pos);
    if(!line.length)return '';
    return `<div class="dd-line" data-size="${line.length}">${line.map(p=>`<div class="dd-starter ${diff(p)?'dc-diff':''}" title="${escape(p.person.displayName)}">
      <span class="dd-kit">${portrait(p)}${p.captain?'<b class="dd-armband">C</b>':''}</span>
      <span class="dd-surname">${escape(p.person.displayName)}</span>
      <span class="dd-estimate">${number(p.base+p.extra)}${p.captain?' ×'+number(p.mult):''}</span>
    </div>`).join('')}</div>`;
  }).join('')}</div>`;
}
function details(day,choice,keys,escape,portrait){
  if(day.reason)return `<p class="dd-note">${day.reason}</p>`;
  const data=day.teams,options=[...keys,'safe','bold'].filter(k=>data[k]);
  const selected=options.includes(choice)?choice:'human';
  const other=selected==='human'?'balanced':'human';
  const current=data[selected],ref=data[other];
  const gain=current.total-ref.total;
  const rows=[['Formación',t=>t.formation],['Titulares',t=>t.seen?t.starts+'/'+t.seen:'—'],['Once',t=>number(t.base)],['Brazalete',t=>signed(t.bonus)],['Total',t=>number(t.total)]];
  return `<small>Guardado el ${time(day.frozen)} · Miami</small>
    <table><thead><tr><th>J${day.day}</th>${keys.map(k=>'<th>'+labels[k]+'</th>').join('')}</tr></thead>
    <tbody>${rows.map(([name,get])=>'<tr><th>'+name+'</th>'+keys.map(k=>'<td>'+get(data[k])+'</td>').join('')+'</tr>').join('')}</tbody></table>
    <small>Titulares sobre los que tienen once oficial verificado.</small>
    <label class="dc-options">Ver alineación<select data-dc="team">${options.map(k=>`<option value="${k}" ${k===selected?'selected':''}>${labels[k]} · ${number(data[k].total)} pts</option>`).join('')}</select></label>
    <div class="dd-tip"><b>${selected==='human'?'Tu once frente al algoritmo':labels[selected]+' frente a tu once'} · ${signed(gain)} pts</b>
      <p>${signed(current.base-ref.base)} por la alineación y ${signed(current.bonus-ref.bonus)} por el brazalete.</p></div>
    ${field(current,ref,escape,portrait)}
    <small>El dorado destaca las diferencias de jugador o capitán. El total del capitán ya incluye el bono.</small>`;
}
export function view({days,id,metric,day,choice,escape,portrait,next,trial=''}){
  const owner=id===1,keys=mainKeys(owner);
  const {ranking,count}=standings(days,keys,metric);
  const current=days.find(d=>d.day===day)||days.at(-1);
  const gap=ranking[0].points-ranking.find(r=>r.key==='human').points;
  const ties=ranking.filter(r=>r.points===ranking[0].points).length;
  const lead=n=>number(n)+(n===1?' punto':' puntos');
  const summary=gap?'Estás a '+lead(gap)+' del primer puesto.':ties>1?'Compartes el primer puesto.':'Lideras por '+lead(ranking[0].points-ranking[1].points)+'.';
  return `<div class="dc-head"><h3>${cup} El Desafío</h3><small>2026/27 · ${rounds(count)}</small></div>
    <div class="dc-layout"><div>
    <div class="dc-metrics" role="group" aria-label="Clasificación">${Object.entries(metrics).map(([k,v])=>`<button type="button" data-metric="${k}" aria-pressed="${metric===k}">${v}</button>`).join('')}</div>
    ${podium(ranking,count,id)}
    ${count?`<p class="dc-status">${summary}</p>`:`<div class="dd-tip"><b>${next?'Próximo duelo · J'+next.day:'A la espera de resultados'}</b>
      <p>Tu once real competirá contra ${owner?'el algoritmo y el Director IA':'el algoritmo'}. Cuenta el último análisis diario guardado antes del primer partido. Tu alineación llega con la publicación de la jornada.</p></div>`}
    ${graph(ranking,count)}
    ${styleBoard(days)}${owner?reviewBoard(days)+trial:''}
    </div><div>
    ${current?`<div class="dc-head"><h4>Por jornada</h4><select aria-label="Jornada" data-dc="day">${[...days].reverse().map(d=>`<option value="${d.day}" ${d===current?'selected':''}>J${d.day}${d.excluded?' · Excluida':d.reason?' · Pendiente':''}</option>`).join('')}</select></div>
      ${details(current,choice,keys,escape,portrait)}`:''}
    <details class="dc-rules"><summary>Cómo se puntúa</summary>
      <p>Desde la J17 se suman solo jornadas comparables. El total incluye el once y el bono del capitán una sola vez. Las otras clasificaciones separan esos dos aportes.</p>
      <p>El capitán real conserva el multiplicador publicado. El algoritmo conserva el del pronóstico. Una ausencia confirmada suma cero. Una nota desconocida queda pendiente.</p>
      <p>Las jornadas sin pronóstico previo quedan fuera. Los resultados se actualizan con las correcciones publicadas.</p></details>
    </div></div>`;
}

async function publicRows(config,table,params,signal){
  const url=new URL(config.url+'/rest/v1/'+table);
  url.search=new URLSearchParams(params);
  const res=await fetch(url,{cache:'no-store',credentials:'omit',headers:{apikey:config.publishableKey},signal});
  if(!res.ok)throw Error('history_unavailable');
  const data=await res.json();
  if(!Array.isArray(data))throw Error('invalid_history');
  return data;
}
export async function mount(host,{signal,config,participant,readChallenge,readTrial,verify,rows,model,catalog,scoring,calendar,past,escape,portrait}){
  if(!document.getElementById('dc-css')){
    const css=document.createElement('link');
    css.id='dc-css';css.rel='stylesheet';css.href=new URL('./challenge.css?v=309',import.meta.url).href;
    document.head.append(css);
  }
  if(!Array.isArray(calendar)||!await verify()||signal.aborted)throw Error('challenge_unavailable');
  const person=participant||{id:1,name:'Ernesto'};
  const now=Date.now(),next=calendar.filter(c=>Date.parse(c.kickoff)>now).sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff))[0];
  const finished=calendar.filter(c=>Date.parse(c.kickoff)<=now);
  let records=[],pairs=[];
  const pilot=!participant&&typeof readTrial==='function';
  if(finished.length){
    // The public request is identical across member profiles. It carries no
    // participant identifier, session, live recommendations or private pick.
    const [history,official,trialRecords]=await Promise.all([
      participant?publicRows(config,'director_challenge',{select:'participant_id,day,kickoff,frozen_at,squad,plans,daily:daily->pick->xi->>0',order:'day.asc'},signal):readChallenge(signal),
      finished.length>5?publicRows(config,'forecast_history_public',{select:'matchday,team,home,away,kickoff_at,status,official_starters',
        matchday:'gte.17',season:'eq.2026-27',status:'eq.evaluated',limit:'500'},signal).catch(()=>past):past,
      pilot&&finished.some(c=>c.day>=17&&c.day<=21)?Promise.resolve().then(()=>readTrial(signal)).catch(()=>null):[]
    ]);
    if(signal.aborted)return;
    if(!Array.isArray(history))throw Error('missing_challenge');
    records=history;pairs=trialRecords;
    past=official;
  }
  if(signal.aborted)return;
  const days=season({participant:person,records,rows,model,catalog,scoring,calendar,past,now});
  let trial='';
  if(pilot){
    try{
      const {trialBoard}=await import('./trial70.mjs?v=294');
      trial=trialBoard({records:pairs,calendar,rows,scoring,model,past,now,escape,catalog});
    }catch{trial='<p class="dd-note">Prueba del 70 % no disponible.</p>';}
    if(signal.aborted)return;
  }
  const state={days,id:person.id,next,trial,escape,portrait,metric:'total',day:days.at(-1)?.day,choice:'human'};
  const paint=()=>{host.innerHTML=view(state);};
  paint();
  host.addEventListener('click',e=>{
    const button=e.target.closest('[data-metric]');
    if(!button)return;
    state.metric=button.dataset.metric;
    paint();
    host.querySelector('[data-metric][aria-pressed=true]').focus({preventScroll:true});
  },{signal});
  host.addEventListener('change',e=>{
    const key=e.target.dataset.dc;
    if(!['team','day'].includes(key))return;
    if(key==='team')state.choice=e.target.value;
    else state.day=Number(e.target.value);
    paint();
    host.querySelector('[data-dc="'+key+'"]').focus({preventScroll:true});
  },{signal});
}
