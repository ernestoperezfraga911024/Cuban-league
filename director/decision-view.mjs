import {defenseContext} from './defense-context.mjs?v=316';
import {validSource} from './daily.mjs?v=311';

const fmt=n=>n.toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2});
const points=row=>row?fmt(row.mean):'—';
const availability=p=>p.status==='injured'?'Lesionado':p.status==='suspended'?'Sancionado':
  p.status==='doubt'?'Duda':Number.isFinite(p.probability)?p.probability+' %':'Sin pronóstico';
const sampleText=row=>row?row.n+' notas · '+row.games+' '+(row.games===1?'partido':'partidos'):'Sin datos';
function figures(players,escape){
  return players.map(p=>'<span>'+escape(p.name)+' <b>'+availability(p)+'</b></span>').join('');
}
function defender(row,escape){
  const {home,personal,team,against,rest,full,rotation,primary,support}=row;
  const metric=(title,data)=>'<div><dt>'+title+'</dt><dd>'+points(data)+'</dd><small>'+sampleText(data)+'</small></div>';
  const pair=(title,data)=>'<p>'+title+'<b>'+points(data)+'</b><small>'+sampleText(data)+'</small></p>';
  return `<details class="dd-match" data-defender="${escape(row.id)}">
    <summary><span><b>${escape(row.name)}</b> · ${availability(row)}
    <small>${home?'Recibe a':'Visita a'} ${escape(row.rival)}</small></span>
    <span>${points(against)}<small>pts por DF</small></span></summary>
    <div class="dd-match-info">
      <div class="dd-context-title">DF titulares · ${home?'En casa':'Fuera de casa'}</div>
      <dl>${metric('Ante este rival',against)}${metric('Ante el resto',rest)}
        ${metric('Su equipo',team)}${metric(escape(row.name),personal)}</dl>
      ${against?`<p>Ante este rival, <b>${against.zeroOrLess} de ${against.n}</b> puntuaron cero o menos. Hubo ${against.negative} ${against.negative===1?'nota negativa':'notas negativas'}.</p>`:''}
      ${primary.length===3?`<div class="dd-context-title">Figuras de ${escape(row.rival)}</div>
        <div class="dd-figures">${figures(primary,escape)}</div>
        ${support.length?`<small>También con opciones de inicio</small><div class="dd-figures">${figures(support,escape)}</div>`:''}
        <div class="dd-split">${pair('Los tres de inicio',full)}${pair('Menos de tres de inicio',rotation)}</div>
        <small>${row.opponent==='fc-barcelona'?'Trío de referencia del Barça para esta temporada.':'Tres medios o delanteros con más puntos de Mister esta temporada.'}
        Los porcentajes estiman titularidad. Un suplente puede jugar. Solo contamos partidos con los tres roles conocidos.
        ${Math.min(full?.games||0,rotation?.games||0)<3?'Hay muy pocos partidos para atribuir la diferencia a las ausencias.':''}</small>`:
        '<small>Faltan datos para comparar tres figuras del rival.</small>'}
    </div></details>`;
}
function differences(original,review,escape){
  if(!review.applied)return '';
  const before=original.xi||original.draft,after=review.applied.xi||review.applied.draft;
  if(!before||!after)return '';
  const only=(a,b)=>a.lineup.filter(p=>!b.lineup.some(q=>q.id===p.id)).map(p=>escape(p.name)).join(', ');
  const enter=only(after,before),exit=only(before,after);
  const change=enter||exit?[enter&&'Entrada · '+enter,exit&&'Salida · '+exit].filter(Boolean):[];
  const cap=after.captain;
  return `<div class="dd-choice"><span>${escape(after.formation)} · ${after.lineup.length}/11</span>
    ${cap?`<span>${before.captain?.id===cap.id?'Capitán':'Nuevo capitán'} · ${escape(cap.name)} ×${escape(String(cap.mult).replace('.',','))}</span>`:''}</div>
    ${change.length?'<div class="dd-contrast">'+change.map(x=>'<span>'+x+'</span>').join('')+'</div>':''}`;
}
function references(urls,escape){
  const links=urls.filter(validSource).map((url,i)=>{
    const u=new URL(url);
    const name=u.hostname.replace(/^www\./,'');
    const title=u.pathname.split('/').filter(Boolean).pop()?.replace(/^\d+-/,'').replace(/[-_]+/g,' ');
    return `<a target="_blank" rel="noopener noreferrer" href="${escape(u.href)}"><b>${i+1} · ${escape(name)} ↗</b>${title?'<span>'+escape(title)+'</span>':''}</a>`;
  });
  return links.length?'<details class="dd-references"><summary>Fuentes de la revisión · '+links.length+'</summary>'+links.join('')+'</details>':'';
}
export function decisionContent(original,review,{escape,time},contexts){
  const {reason,risk,sources}=review.entry;
  const rows=contexts??defenseContext(original);
  return `<div class="dd-reading"><div class="dd-stamp">J${original.round.day} · ${escape(time(review.at))} Miami</div>
    ${review.adjusted?`<p class="dd-latest"><b>${escape(review.label)}</b> · ${escape(review.note)}</p>`:''}
    ${differences(original,review,escape)}
    <div class="dd-reason-grid"><section><h4>${review.adjusted?'Informe original':'Por qué este once'}</h4>
      <p>${escape(reason)}</p></section><section><h4>Riesgos y alternativas</h4><p>${escape(risk)}</p></section></div>
    ${rows.length?`<section class="dd-opponents"><h4>Defensas ante su rival</h4>
      <p>Toca un defensa para ver las figuras del rival y las notas de Mister. La titularidad publicada puede diferir de la revisión puntual de la IA.</p>
      ${rows.map(row=>defender(row,escape)).join('')}
      <small>La media incluye a centrales y laterales titulares en la misma condición de local o visitante, sin bono de capitán. Es un dato de esta temporada, independiente de la recomendación.</small></section>`:''}
    ${references(sources,escape)}</div>`;
}
