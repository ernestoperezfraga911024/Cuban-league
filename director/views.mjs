// Presentation only. All estimates and simulation results come from the current XI.
import {num,mult,priceWatch} from './advice.mjs?v=285';
import {historyBars,percent} from './insights.mjs?v=321';
import {simulate,trials} from './simulate.mjs?v=276';
import {styleTip} from './coach.mjs?v=288';

const icons={
  shield:'M12 3 4 6v5c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6Z M8.5 12l2.5 2.5 4.5-5',
  balance:'M12 3v17m-5 0h10M4 7l8-2 8 2M5 7l-3 8a4 4 0 0 0 6 0L5 7Zm14 0-3 8a4 4 0 0 0 6 0l-3-8Z',
  bolt:'m14 2-10 12h7l-1 8 10-13h-7Z',
  star:'m12 2 2.9 6.7 7.1.7-5.4 4.8 1.5 7L12 17.5l-6.1 3.7 1.5-7L2 9.4l7.1-.7Z',
  next:'m9 5 7 7-7 7',
  back:'m15 5-7 7 7 7',
  flag:'M5 21V4c6-4 9 4 15 0v10c-6 4-9-4-15 0',
  chart:'M4 20V9m5 11V4m6 16v-7m5 7V6',
  swap:'M3 7h18l-4-4m4 14H3l4 4',
  shirt:'M8 3a4.1 4.1 0 0 0 8 0l6 3-2.5 5L18 10v11H6V10l-1.5 1L2 6Z',
  report:'M9 5H5v16h14V5h-4m-7 7 1.5 1.5L12 11m-4 6h8M9 3h6v4H9Z',
  sim:'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  sync:'M4 10a8.2 8.2 0 0 1 14-4l2 2V3m0 5h-5M20 14a8.2 8.2 0 0 1-14 4l-2-2v5m0-5h5',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-4h-1m1-4h.01'
};
export const icon=k=>`<svg class="dd-icon" aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[k]}"/></svg>`;
export const disclosure=(k,title,content,hint='')=>`<details class="dd-fold"><summary>${icon(k)}${title}${hint?'<small>'+hint+'</small>':''}</summary>${content}</details>`;
export const countLabel=n=>n+' candidato'+(n===1?'':'s');
export const compareLink=n=>n<2?'':`<button class="dd-action" type="button" data-act="compare">${icon('chart')}Comparar capitanes<small>${countLabel(n)}</small>${icon('next')}</button>`;
export const trialLabel=trials.toLocaleString('es-ES')+' simulaciones';

function photo(p,leader,portrait){
  const crest=p.person?.crest;
  const emblem=/^catalog\/crests\/[a-z0-9-]+\.webp$/.test(crest)?`<img class="dd-badge" alt="" src="${crest}" width="22" height="22">`:'';
  return `<span class="dd-kit${p===leader?' dd-picked':''}">${portrait(p)}${emblem}${p===leader?'<b class="dd-armband" aria-label="Capitán recomendado">C</b>':''}</span>`;
}

export function captainCard(p,alt,confirmed,reviewed,{escape,portrait,match},style){
  const games=(p.history??p.recent??[]).slice(-5);
  const difference=alt?p.extra-alt.extra:0;
  const tip=style?styleTip(style,p,alt):reviewed?'Esta elección incorpora la revisión del Director. Consulta el informe para ver los motivos.':
    alt?(difference<.05?'El bono es prácticamente igual al de '+alt.name+'. Revisa la titularidad antes de elegir.':
      'Con el '+mult(p)+', '+p.name+' te daría '+num(difference)+' puntos más de bono que '+alt.name+' ('+mult(alt)+').'):
      'Es el único candidato que cumple los criterios. Comprueba que sea titular antes del cierre.';
  return `<section class="dd-pick">
    <div class="dd-identity"><div><small>${icon('star')}${confirmed?'Mi capitán':'Capitán provisional'}</small>
      <strong>${escape(p.name)}</strong><span>${escape(p.club)} · ${match(p)}</span></div>${photo(p,p,portrait)}</div>
    <div class="dd-totals"><span><small>Brazalete</small><b>${mult(p)}</b></span>
      <span><small>Puntos extra</small><b>+${num(p.extra)}</b></span>
      <span><small>Total estimado</small><b>${num(p.base+p.extra)} <em>pts</em></b></span></div>
  </section>
  <div class="dd-tip"><b>Mi consejo</b><p>${escape(tip)}</p></div>
  ${games.length?`<div class="dd-form"><div><b>${games.length===1?'Último partido':'Últimos '+games.length+' partidos'}</b><small>Puntos sin brazalete</small></div>
    <div class="dd-bars">${historyBars(games,28)}</div></div>`:''}
  <div class="dd-prob">${p.probability===null?'Sin pronóstico de titularidad'+(p.games?' · '+p.starts+'/'+p.games+' de inicio':''):
    `Probabilidad de ser titular<b>${num(p.probability,0)} %</b><i style="--share:${p.probability}%"></i>`}</div>
  ${alt?`<button type="button" class="dd-alternative" data-act="compare">
    ${photo(alt,p,portrait)}<span><small>Alternativa al capitán</small><b>${escape(alt.name)} <em>${mult(alt)}</em></b></span>
    <span class="dd-right">+${num(alt.extra)}<small>pts extra</small></span>${icon('next')}</button>`:''}`;
}

export function pitchAdvice(leader,alt,reviewed,escape,style){
  if(!leader)return '';
  const advice=style?styleTip(style,leader,alt):reviewed?'Consulta el análisis del Director para ver los motivos.':priceWatch(leader,alt).trim()||
    (alt?'Si no sale de inicio, revisaría la titularidad de '+alt.name+'.':'Confirma que salga de inicio antes del cierre.');
  return `<div class="dd-tip"><b>${icon('flag')}${leader.probability===null?'Capitán provisional':'Mi capitán'} · ${escape(leader.name)}</b><p>${escape(advice)}</p></div>`;
}

// Keep the choice local to this open panel. Never reorder or reprice the actual XI.
export function pairFor(candidates,leader,ids){
  const first=candidates.find(p=>p.id===ids[0])||leader;
  const second=candidates.find(p=>p.id===ids[1]&&p!==first)||candidates.find(p=>p!==first);
  return [first,second];
}

function metric(title,left,right,format,scale=1){
  const bar=value=>`<i style="--size:${Math.max(0,Math.min(100,100*value/scale))}%"></i>`;
  return `<div class="dd-measure"><b>${format(left)}</b><span>${title}</span><b>${format(right)}</b>
    <div aria-hidden="true">${bar(left)}${bar(right)}</div></div>`;
}

export function duelView(result,leader,pair,{escape,portrait}){
  const [a,b]=pair;
  const candidates=result.captains;
  const player=p=>`<div>${photo(p,leader,portrait)}<strong>${escape(p.name)}</strong>
    <small>${escape(p.club)} <em>${mult(p)}</em></small></div>`;
  const select=(p,other,i)=>`<label>Candidato ${i+1}<select data-side="${i}">${candidates.map((c,j)=>
    `<option value="${j}"${c===p?' selected':''}${c===other?' disabled':''}>${escape(c.name)}</option>`).join('')}</select></label>`;
  const stats=simulate(result);
  const x=stats.find(s=>s.p===a),y=stats.find(s=>s.p===b);
  const top=a.extra>b.extra?a:b;
  const diff=Math.abs(a.extra-b.extra);
  let advice=diff<.05?'Ambos ofrecen un bono muy similar.':
    top.name+' aporta '+num(diff)+' puntos más de bono que '+(top===a?b:a).name+'.';
  if(x&&y&&Math.round(100*x.low)!==Math.round(100*y.low)){
    const safe=x.low<y.low?a:b;
    advice+=safe===top&&diff>=.05?' También tiene menos riesgo de sumar cero o menos.':
      ' Si prefieres reducir el riesgo de cero o menos, elegiría a '+safe.name+'.';
  }
  if(result.style){
    const pick=candidates.indexOf(a)<candidates.indexOf(b)?a:b;
    advice='Entre los dos elegiría a '+pick.name+'. '+styleTip(result.style,pick,pick===a?b:a);
  }
  const prob=p=>p.probability==null?'Sin pronóstico':num(p.probability,0)+' %';
  return `<div class="dd-duel-head"><button type="button" data-act="advice" aria-label="Volver al consejo">${icon('back')}</button>
    <strong>Duelo de capitanes</strong>
    ${candidates.length>2?`<button type="button" data-act="change-pair" aria-expanded="false" aria-controls="dd-pickers">${icon('swap')}Cambiar</button>`:''}</div>
    <div id="dd-pickers" hidden>${select(a,b,0)}${select(b,a,1)}</div>
    <div class="dd-contenders">${player(a)}<b>VS</b>${player(b)}</div>
    ${metric('Puntos extra',a.extra,b.extra,v=>'+'+num(v),Math.max(10,a.extra,b.extra))}
    ${a.probability==null||b.probability==null?`<div class="dd-measure"><b>${prob(a)}</b><span>Titularidad</span><b>${prob(b)}</b></div>`:
      metric('Titularidad',a.probability,b.probability,v=>num(v,0)+' %',100)}
    ${x&&y?`<div class="dd-trials">${trialLabel}</div>
      ${metric(result.xi||result.draft?'Mayor bono del once':'Mayor bono del grupo',x.win,y.win,percent)}
      ${metric('Más de 15 puntos',x.high,y.high,percent)}
      ${metric('Cero puntos o menos',x.low,y.low,percent)}`:
      metric('Total estimado',a.base+a.extra,b.base+b.extra,v=>num(v),Math.max(15,a.base+a.extra,b.base+b.extra))}
    <div class="dd-tip"><b>${icon('flag')}¿A quién elegiría?</b><p>${escape(advice)}</p></div>`;
}
