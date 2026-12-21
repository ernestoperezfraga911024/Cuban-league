import {singlePitch,versus,spotlight,showDecisions} from './challenge-pitch.mjs?v=342';
import {season,standings,mainKeys,styleKeys,impact} from './challenge-score.mjs?v=338';
import {styles} from './coach.mjs?v=288';

const number=n=>n==null?'—':n.toLocaleString('es-ES',{maximumFractionDigits:2});
const signed=n=>(n>0?'+':'')+number(n);
const metrics={total:'Total',base:'Once sin bono',bonus:'Brazalete'};
const labels={human:'Tú',balanced:'Matemático',review:'Director IA',safe:'Conservador',bold:'Agresivo'};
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

const score=p=>!p?'·':p.base===null?'—':number(p.base+p.extra);
const value=t=>t?.rated?number(t.total):'—';
const different=(p,ref)=>ref&&!ref.players.some(q=>q.id===p.id&&q.captain===p.captain&&(!p.captain||p.mult===q.mult));
function matrix(data,keys,diffs,escape){
  const columns=keys.filter(k=>data[k]);
  if(!columns.length)return '';
  const union=new Map(columns.flatMap(k=>data[k].players.map(p=>[p.id,p])));
  const rows=[...union.values()].map(p=>({p,changed:columns.some(k=>different(p,data[k]))}))
    .filter(r=>!diffs||r.changed).sort((a,b)=>Number(b.changed)-Number(a.changed));
  if(columns.length<2)return '<p class="dd-note">Falta otra alineación para comparar.</p>';
  if(!rows.length)return '<p class="dd-note">Coinciden todos los jugadores y el capitán.</p>';
  const cell=p=>!p?'<span aria-label="Fuera del once">·</span>':(p.captain?'<small>C ×'+number(p.mult)+'</small>':'')+
    (p.pending?'<span aria-label="'+p.pending+'">—</span>':score(p));
  return `<table class="dc-matrix"><thead><tr><th>Jugador</th>${columns.map(k=>'<th>'+({balanced:'Mat.',review:'IA'}[k]||labels[k])+'</th>').join('')}</tr></thead>
    <tbody>${rows.map(({p,changed})=>`<tr class="${changed?'dc-delta':''}"><th scope="row">${escape(p.person.displayName)}</th>${columns.map(k=>'<td>'+cell(data[k].players.find(q=>q.id===p.id))+'</td>').join('')}</tr>`).join('')}
    <tr><th>Total</th>${columns.map(k=>'<td>'+value(data[k])+'</td>').join('')}</tr></tbody></table>
    <small>— Pendiente &nbsp; · &nbsp; Fuera del once<br>El capitán ya incluye el bono.</small>`;
}
function details(day,choice,keys,escape,portrait,mode,pair){
  const data=day.teams,options=[...keys,'safe','bold'].filter(k=>data[k]);
  const selected=options.includes(choice)?choice:options[0],current=data[selected];
  const other=selected==='human'?'balanced':'human',ref=data[other];
  const note=day.reason&&(!day.live||day.excluded||!data.human)?'<p class="dd-note">'+day.reason+'</p>':'';
  if(!current)return note;
  const dual=options.length>1;
  if(!dual&&mode==='duel')mode='field';
  const gain=ref?current.total-ref.total:null;
  const capt=current.captain;
  const cards=keys.map(k=>`<button type="button" data-xi="${k}" style="--tone:${colors[k]}" aria-pressed="${mode==='field'&&selected===k}" ${data[k]?'':'disabled'}>
    <b>${labels[k]}</b><strong>${value(data[k])}</strong><small>${data[k]?data[k].rated+'/'+data[k].players.length+' con nota':'Pendiente'}</small></button>`).join('');
  const tabs={...(dual?{duel:'Duelo'}:{}),field:'Un once',all:'Tabla',diff:'Diferencias'};
  const comparable=ref&&current.rated&&ref.rated&&current.players.length===11&&ref.players.length===11;
  const advantage=comparable?`<div class="dd-tip"><b>${selected==='human'?'Tu once frente al matemático':labels[selected]+' frente a tu once'} · ${signed(gain)} pts</b>
      <p>${signed(current.base-ref.base)} por la alineación y ${signed(current.bonus-ref.bonus)} por el brazalete.</p></div>`:'';
  const info=`<small>${current.formation} · ${current.seen?current.starts+'/'+current.seen+' titulares verificados · ':''}${capt?
    'Capitán '+escape(capt.person.displayName)+' · '+(capt.pending?'×'+number(capt.mult)+' pendiente':number(capt.base)+' × '+number(capt.mult)+' → '+score(capt)+' pts'):'Sin capitán'}</small>`;
  const comparison=selected==='safe'||selected==='bold'?['human',selected]:keys;
  const tabsView=`<div class="dc-metrics dc-tabs" role="group" aria-label="Vista de la jornada">${Object.entries(tabs).map(([k,label])=>`<button type="button" data-display="${k}" aria-pressed="${mode===k}">${label}</button>`).join('')}</div>`;
  const helpers={labels,escape,portrait};
  const body=mode==='duel'?versus(data,options,pair,helpers):`<div class="dc-live" aria-live="polite">${cards}</div>
    <label class="dc-options">Ver alineación<select data-dc="team">${options.map(k=>`<option value="${k}" ${k===selected?'selected':''}>${labels[k]} · ${value(data[k])} pts</option>`).join('')}</select></label>
    ${mode==='field'?info+singlePitch(current,ref,helpers)+advantage:matrix(data,comparison,mode==='diff',escape)}`;
  return `${tabsView}${note}${body}
    <small>${day.live?'Provisional':day.reason?'En revisión':'Final'}${Number.isFinite(day.updated)?' · Mister '+time(day.updated)+' · Miami':''}</small>
    ${day.frozen?'<p class="dd-note">Acta definitiva · '+time(day.frozen)+' Miami'+(!data.safe||!data.bold?' · Sin acta completa de Conservador y Agresivo.':'')+'</p>':''}`;
}
export function view({days,id,metric,day,choice,escape,portrait,next,mode='duel',pair=['human','review']}){
  const keys=mainKeys();
  const {ranking,count}=standings(days,keys,metric);
  const current=days.find(d=>d.day===day)||days.at(-1);
  const gap=ranking[0].points-ranking.find(r=>r.key==='human').points;
  const ties=ranking.filter(r=>r.points===ranking[0].points).length;
  const lead=n=>number(n)+(n===1?' punto':' puntos');
  const summary=gap?'Estás a '+lead(gap)+' del primer puesto.':ties>1?'Compartes el primer puesto.':'Lideras por '+lead(ranking[0].points-ranking[1].points)+'.';
  return `<div class="dc-head"><h3>${cup} Desafío</h3>${current?`<select aria-label="Jornada" data-dc="day">${[...days].reverse().map(d=>`<option value="${d.day}" ${d===current?'selected':''}>J${d.day}${d.excluded?' · Excluida':d.live?' · En curso':d.reason?' · Pendiente':' · Final'}</option>`).join('')}</select>`:'<small>2026/27</small>'}</div>
    <div class="dc-layout"><div>
    ${current?details(current,choice,keys,escape,portrait,mode,pair):`<div class="dd-tip"><b>${next?'Próximo duelo · J'+next.day:'A la espera de resultados'}</b>
      <p>Tu once real competirá contra el algoritmo y el Director IA. Las recomendaciones se muestran tras el primer saque y tu once llega con la publicación de Mister.</p></div>`}
    </div><div>
    <div class="dc-head"><h4>Acumulado</h4><small>${rounds(count)} computadas</small></div>
    <div class="dc-metrics" role="group" aria-label="Clasificación">${Object.entries(metrics).map(([k,v])=>`<button type="button" data-metric="${k}" aria-pressed="${metric===k}">${v}</button>`).join('')}</div>
    ${podium(ranking,count,id)}
    ${count?`<p class="dc-status">${summary}</p>`:'<small>Se suman solo jornadas cerradas y comparables.</small>'}
    ${graph(ranking,count)}
    ${styleBoard(days)}${reviewBoard(days)}
    <details class="dc-rules"><summary>Cómo se puntúa</summary>
      <p>Desde la J17 comparamos tu once de Mister con el matemático equilibrado y el Director IA del acta definitiva anterior al primer partido. Los cambios posteriores no modifican el acta.</p>
      <p>El capitán real conserva el multiplicador publicado. Las recomendaciones conservan el del acta. Cada bono se suma una sola vez. Una ausencia confirmada suma cero. Una nota desconocida queda pendiente.</p>
      <p>Cada avance publicado actualiza los puntos provisionales. Solo cuentan para la clasificación los duelos completos y verificados al cierre.</p></details>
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

export async function mount(host,{signal,config,participant,readChallenge,verify,rows,model,catalog,scoring,calendar,past,escape,portrait,points}){
  if(!document.getElementById('dc-css')){
    const css=document.createElement('link');
    css.id='dc-css';css.rel='stylesheet';css.href=new URL('./challenge.css?v=342',import.meta.url).href;
    document.head.append(css);
  }
  if(!Array.isArray(calendar)||!await verify()||signal.aborted)throw Error('challenge_unavailable');
  const person=participant||{id:1,name:'Ernesto'};
  const now=Date.now(),next=calendar.filter(c=>Date.parse(c.kickoff)>now).sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff))[0];
  const finished=calendar.filter(c=>c.day>=17&&Date.parse(c.kickoff)<=now);
  const filters={day:'in.('+finished.map(c=>c.day).join(',')+')'};
  const official=()=>publicRows(config,'forecast_history_public',{select:'matchday,team,home,away,kickoff_at,status,official_starters',
    matchday:'gte.17',season:'eq.2026-27',status:'eq.evaluated',limit:'500'},signal).catch(()=>past);
  let records=[];
  if(finished.length){
    [records,past]=await Promise.all([
      participant?publicRows(config,'director_last_xi',{select:'participant_id,day,kickoff,frozen_at,daily',...filters},signal):
        readChallenge(signal,'closing'),
      finished.length>5?official():past
    ]);
    if(!Array.isArray(records))throw Error('missing_challenge');
  }
  if(signal.aborted)return;
  const evaluate=()=>season({participant:person,records,rows,model,catalog,scoring,calendar,past});
  const state={days:evaluate(),id:person.id,next,escape,portrait,metric:'total',choice:'human',mode:'duel',pair:['human','review']};
  state.day=state.days.at(-1)?.day;
  const inspect=id=>{
    state.player=id;
    if(id||host.querySelector('.dc-looking'))spotlight(host,state.days.find(d=>d.day===state.day)?.teams||{},id,labels);
  };
  const decisions=(open,userAction=false)=>{
    state.decisions=open&&!!host.querySelector('.dc-dual');
    showDecisions(host,state.days.find(d=>d.day===state.day),{labels,escape,portrait},state.decisions,userAction);
    if(userAction)host.querySelector(state.decisions?'[data-decisions=close]':'[data-decisions=open]')?.focus({preventScroll:true});
  };
  const paint=()=>{
    const restore=host.ownerDocument.activeElement?.matches('[data-decisions=close]')&&host.contains(host.ownerDocument.activeElement);
    host.innerHTML=view(state);
    if(state.decisions){
      decisions(true);
      if(restore)host.querySelector('[data-decisions=close]')?.focus({preventScroll:true});
    }else if(state.player)inspect(state.player);
  };
  host.addEventListener('error',e=>{
    const img=e.target;
    if(img.matches?.('.dc-turf .dd-kit>img:first-child')){
      const role=host.ownerDocument.createElement('span');
      role.textContent=img.closest('[data-position]').dataset.position;
      img.replaceWith(role);
    }
  },{signal,capture:true});
  paint();
  host.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||(!state.player&&!state.decisions))return;
    e.preventDefault();e.stopPropagation();
    if(state.decisions){decisions(false,true);return;}
    host.querySelector('.dd-starter[aria-pressed=true]')?.focus({preventScroll:true});
    inspect(null);
  },{signal});
  host.addEventListener('click',e=>{
    const action=e.target.closest('[data-decisions]');
    if(action){
      e.stopPropagation();
      inspect(null);
      decisions(action.dataset.decisions==='open',true);
      return;
    }
    const target=e.target.closest('[data-focus-player]');
    if(target){
      e.stopPropagation();
      if(state.decisions)return;
      const id=target.dataset.focusPlayer;
      inspect(state.player===id?null:id);
      return;
    }
    const button=e.target.closest('[data-metric],[data-display],[data-xi]');
    if(!button)return;
    e.stopPropagation();
    if(!button.dataset.metric){state.player=null;state.decisions=false;}
    if(button.dataset.metric)state.metric=button.dataset.metric;
    if(button.dataset.display)state.mode=button.dataset.display;
    if(button.dataset.xi){state.choice=button.dataset.xi;state.mode='field';}
    const attr=button.dataset.metric?'metric':button.dataset.display?'display':'xi';
    paint();
    host.querySelector('[data-'+attr+'][aria-pressed=true]')?.focus({preventScroll:true});
  },{signal});
  host.addEventListener('change',e=>{
    const key=e.target.dataset.dc;
    if(!['team','day','first','second'].includes(key))return;
    state.player=null;
    if(key==='team')state.choice=e.target.value;
    else if(key==='day')state.day=Number(e.target.value);
    else{
      const i=key==='first'?0:1;
      const pair=[...host.querySelectorAll('.dc-side select')].map(s=>s.value);
      if(pair[0]===pair[1])pair[1-i]=e.target.querySelector('[selected]').value;
      state.pair=pair;
    }
    paint();
    host.querySelector('[data-dc="'+key+'"]').focus({preventScroll:true});
  },{signal});

  // Cache checks are tiny. Rebuild the shared points model only on a new import,
  // not once per minute. Do not touch the predictions during a refresh.
  if(!finished.length||!points)return;
  const doc=host.ownerDocument;
  let busy=false;
  const played=new Set(finished.map(c=>c.day));
  const lastUpdate=()=>Math.max(0,...rows.filter(r=>played.has(r.matchday)).map(r=>Date.parse(r.updated_at)||0));
  const refresh=async()=>{
    if(signal.aborted||busy||doc.hidden||!host.isConnected||host.closest('[hidden]'))return;
    busy=true;
    try{
      const [stats,sports]=await Promise.all([
        publicRows(config,'matchday_stats',{select:'updated_at',published:'eq.true',season:'eq.2026/27',
          matchday:filters.day,order:'updated_at.desc',limit:'1'},signal),
        publicRows(config,'director_league_sports',{select:'at:scoring->>at',season:'eq.2026-27',limit:'1'},signal).catch(()=>[])
      ]);
      const changed=Date.parse(stats[0]?.updated_at)>lastUpdate();
      const cards=Date.parse(sports[0]?.at)>(Date.parse(scoring?.at)||0);
      if(signal.aborted||!(changed||cards)||!await verify())return;
      const [fresh,packet,history]=await Promise.all([
        changed?points.readRows({force:true}):rows,
        cards?publicRows(config,'director_league_sports',{select:'scoring',season:'eq.2026-27',limit:'1'},signal).catch(()=>[]):[],
        changed?official():past
      ]);
      if(signal.aborted||!host.isConnected)return;
      if(changed){rows=fresh;model=points.snapshot().model;past=history;}
      if(packet[0]?.scoring?.season==='2026-27')scoring=packet[0].scoring;
      state.days=evaluate();
      const expanded=host.querySelector('.dc-rules')?.open;
      paint();
      if(expanded)host.querySelector('.dc-rules').open=true;
    }catch{
      // A failed poll must not clear the last verified publication.
    }finally{busy=false;}
  };
  const timer=setInterval(refresh,60000);
  signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
  doc.addEventListener('visibilitychange',refresh,{signal});
  void refresh();
  return refresh;
}
