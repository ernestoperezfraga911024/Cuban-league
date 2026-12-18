import {breakdown} from './insights.mjs?v=321';
import {withoutPlayer} from './coach.mjs?v=329';
import {num,mult,availability,matchup} from './advice.mjs?v=285';

const lines=[['DL','Delanteros'],['MC','Centrocampistas'],['DF','Defensas'],['PT','Portero']];
const endLines='<path d="M104 10V4h112v6 M61 10v59h198V10 M115 10v22h90V10 M125 69a43 43 0 0 0 70 0 M10 19a9 9 0 0 0 9-9 M301 10a9 9 0 0 0 9 9"/><circle cx="160" cy="49" r="1.8"/>';
const grass=`<svg class="dd-markings" viewBox="0 0 320 420" preserveAspectRatio="none" aria-hidden="true" focusable="false">
  <path d="M10 10H310V410H10Z M10 210H310"/><circle cx="160" cy="210" r="40"/><circle cx="160" cy="210" r="2"/>
  ${endLines}<g transform="rotate(180 160 210)">${endLines}</g></svg>`;

const estimate=(p,xi)=>p.base+(p===xi.captain?p.extra:0);
const shortName=name=>name.replace(/^\p{L}\.\s+/u,'');

// The optimizer supplies the XI. Keep each player's Mister position, without
// suggesting a specific tactical flank or changing the optimizer's array.
export function pitch(result,{escape,portrait,state}){
  const {own,draft}=result;
  const xi=result.xi||draft;
  const provisional=xi.lineup.some(p=>p.probability===null);
  const player=(p,dense)=>{
    const captain=p===xi.captain,points=num(estimate(p,xi));
    const badge=p.person?.crest;
    const title=[p.name,p.club,p.position,captain?'Capitán '+mult(p):'',points+' puntos estimados',state(p)].filter(Boolean).join(' · ');
    const crest=/^catalog\/crests\/[a-z0-9-]+\.webp$/.test(badge)?
      '<img class="dd-badge" src="'+badge+'" width="17" height="17" loading="lazy" alt="">':'';
    const name=dense?shortName(p.name):p.name;
    return `<button class="dd-starter${captain?' dd-skipper':''}" type="button" data-starter="${own.indexOf(p)}"
      aria-haspopup="dialog" aria-label="${escape(title)}" title="${escape(title)}">
      <span class="dd-kit">${portrait(p)}${crest}${captain?'<b class="dd-armband">C</b>':''}</span>
      <span class="dd-surname${name.length>=9?' dd-long':''}">${escape(name)}</span>
      <span class="dd-estimate">${points}${captain?'<b>'+mult(p)+'</b>':''}</span>
    </button>`;
  };
  const groups=lines.map(([position,label])=>{
    const group=own.filter(p=>xi.lineup.includes(p)&&p.position===position);
    const gaps=(draft?.gaps||[]).filter(pos=>pos===position);
    const size=group.length+gaps.length;
    if(!size)return '';
    const empty=gaps.map(()=>`<span class="dd-open-slot"><b>+</b>Falta ${position}</span>`).join('');
    // A six-man midfield has two rows of three, even on a small phone.
    return `<div class="dd-line" role="group" aria-label="${label}" data-position="${position}" data-size="${size}">
      ${group.map(p=>player(p,size>=4)).join('')}${empty}</div>`;
  }).join('');
  return `<section class="dd-xi" aria-label="Once recomendado">
    <div class="dd-xi-head"><div><small>${draft?'Once por completar':provisional?'Once provisional':'Once recomendado'}</small><b>${escape(xi.formation)}</b></div>
      <div><b>${num(xi.total)}</b><small>${draft?'subtotal de '+xi.lineup.length:xi.captain?'pts con capitán':'pts estimados'}</small></div></div>
    <div class="dd-pitch">${grass}${groups}</div>
    <div class="dd-pitch-note">${xi.captain?'':'<small>Sin capitán recomendado.</small>'}
      <small>Toca a un jugador para ver por qué lo alinearía.</small></div>
    <dialog class="dd-report" aria-labelledby="dd-report-title"></dialog>
  </section>`;
}

// Compute a replacement only for the tapped player. This compares complete
// legal teams and can change both the formation and the captain.
export function replacement(result,p){
  const {xi}=result;
  const other=withoutPlayer(result,p);
  if(!other)return 'Sin él no puedo completar un once con los esquemas de la liga y los datos disponibles.';
  const incoming=other.lineup.filter(q=>!xi.lineup.includes(q));
  if(!incoming.length)return '';
  const out=xi.lineup.filter(q=>q!==p&&!other.lineup.includes(q));
  const exits=out.length?' También '+(out.length>1?'saldrían ':'saldría ')+out.map(q=>q.name).join(' y ')+'.':'';
  const delta=xi.total-other.total;
  const changes=incoming.map(q=>q.name).join(' y ')+(other.formation!==xi.formation?' en un '+other.formation.replaceAll('-','‑'):'');
  const captain=other.captain!==xi.captain?(other.captain?' El brazalete pasaría a '+other.captain.name+'.':' Sin capitán recomendado.'):'';
  return 'Si no juega, '+(incoming.length>1?'entrarían ':'entraría ')+changes+'.'+exits+captain+
    (delta>=.05?' El once perdería unos '+num(delta)+' puntos estimados.':
      delta<=-.05?' El once ganaría unos '+num(-delta)+' puntos estimados.':' La proyección del once apenas cambiaría.');
}

export function playerReport(result,p,venues,{escape,portrait,match,limits,millions}){
  const xi=result.xi||result.draft;
  const captain=p===xi.captain,game=matchup(p,venues);
  const points=captain?num(p.base)+' de base y '+num(p.extra)+' extra con el '+mult(p):num(p.base)+' puntos de base';
  return `<div class="dd-report-body">
    <div class="dd-report-head"><span class="dd-face">${portrait(p)}</span>
      <div><b id="dd-report-title">${escape(p.name)}</b>
      <small>${escape(p.club)} · ${p.position}${captain?' · Capitán':''}</small></div>
      <button type="button" data-act="close-report" aria-label="Cerrar ficha" autofocus>×</button></div>
    <div class="dd-verdict"><b>${num(estimate(p,xi))} pts estimados</b><small>${points}</small></div>
    <h4>${match(p)}</h4>
    <p>${escape(availability(p))}</p>
    ${p.oneAway?'<p>4 de 5 amarillas · Si recibe otra, podría perderse el siguiente partido de Liga.</p>':''}
    ${game?'<p>'+escape(game)+'</p>':''}
    ${result.xi?'<h4>Plan B</h4><p>'+escape(replacement(result,p))+'</p>':'<p>Completa el once para comparar sustituciones.</p>'}
    ${p.parts?breakdown(p):p.recent.length?'<h4>Últimas puntuaciones de base</h4><p>'+p.recent.map(r=>'J'+r.day+' <b>'+r.base+'</b>').join(' · ')+'</p>':''}
    <details class="dd-help"><summary>Valor y brazalete</summary>
      <p>${p.price===p.value?'Valor de mercado':'Valor simulado'} · ${millions(p.price)} · ${mult(p)}</p>
      <p>${num(p.base)} de base y ${num(p.extra)} extra como capitán. ${limits(p)}</p>
      ${p.parts?'':'<p>'+p.scores.length+' muestras del cálculo anterior.</p>'}
    </details>
  </div>`;
}
