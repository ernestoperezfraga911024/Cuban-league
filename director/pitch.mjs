import {breakdown} from './insights.mjs?v=321';
import {withoutPlayer} from './coach.mjs?v=329';
import {num,mult,availability,matchup} from './advice.mjs?v=335';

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

// Take a single snapshot only on a change of style in Mi once. Positions are
// relative to the pitch so scrolling and changes in the text above it cancel out.
export function capturePitch(output,result){
  const field=output.querySelector('.dd-pitch');
  const plan=result.xi||result.draft;
  if(!field||!plan)return null;
  const snapshot={plan,style:result.style||'balanced',players:new Map()};
  const view=field.ownerDocument.defaultView;
  if(!field.animate||view.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return snapshot;
  const box=field.getBoundingClientRect();
  if(!box.width||!box.height)return snapshot;
  for(const button of field.querySelectorAll('[data-starter]')){
    const player=result.own[button.dataset.starter];
    const kit=button.querySelector('.dd-kit');
    const {left,top,width,height}=kit.getBoundingClientRect();
    snapshot.players.set(player.id,{button,kit,width,x:left+width/2-box.left,y:top+height/2-box.top});
  }
  return snapshot;
}

const glide='cubic-bezier(.22,.8,.22,1)';
const move=(x,y,scale=1)=>'translate('+x+'px,'+y+'px) scale('+scale+')';

// The old tree is already detached. Reuse just the portrait and name for
// the exit, never a second button, report target or captain's armband.
function exitMarker(field,old){
  const marker=field.ownerDocument.createElement('span');
  marker.className='dd-exit';
  marker.setAttribute('aria-hidden','true');
  marker.style.left=old.x+'px';
  marker.style.top=old.y+'px';
  old.kit.style.width=old.width+'px';
  old.kit.querySelector('.dd-armband')?.remove();
  marker.append(old.kit,old.button.querySelector('.dd-surname'));
  field.append(marker);
  return marker;
}

function changeMarker(field,element,entering,x,y,width){
  const distance=(x<width/2?-1:1)*Math.min(120,width*.31);
  const lift=entering?-27:27;
  const duration=entering?550:445,delay=entering?385:215;
  const ns='http://www.w3.org/2000/svg';
  const trail=field.ownerDocument.createElementNS(ns,'svg');
  trail.setAttribute('aria-hidden','true');
  trail.setAttribute('class','dd-trail');
  const path=field.ownerDocument.createElementNS(ns,'path');
  path.setAttribute('d',`M${x} ${y} q${distance*.3} ${lift*1.65} ${distance} ${lift*.6}`);
  path.setAttribute('stroke',entering?'#9bffce':'#ffab95');
  trail.append(path);
  field.append(trail);
  const fade=trail.animate([{opacity:0},{opacity:.85},{opacity:0}],{duration,delay,fill:'both'});
  fade.onfinish=fade.oncancel=()=>trail.remove();
  const frames=[
    {transform:move(0,0),opacity:1},
    {transform:move(distance*.32,lift,1.04),opacity:.94},
    {transform:move(distance,lift*.6,.74),opacity:0}
  ];
  element.dataset.move=entering?'in':'out';
  const animation=element.animate(entering?frames.reverse():frames,{
    duration,delay,endDelay:entering?780:0,fill:entering?'backwards':'both',
    easing:entering?glide:'cubic-bezier(.55,.05,.8,.5)'
  });
  animation.onfinish=animation.oncancel=()=>{
    if(entering)delete element.dataset.move;
    else element.remove();
  };
}

export function animatePitch(output,from,result){
  const field=output.querySelector('.dd-pitch');
  const plan=result.xi||result.draft;
  if(!field||!plan)return;
  if(plan.formation!==from.plan.formation){
    const label=output.querySelector('.dd-xi-head b');
    const previous=field.ownerDocument.createElement('span');
    previous.className='dd-old-shape';
    previous.textContent=from.plan.formation+' → ';
    label.prepend(previous);
  }
  if(!from.players.size)return;
  const box=field.getBoundingClientRect();
  // Finish all layout reads before starting any animations.
  const current=[...field.querySelectorAll('[data-starter]')].map(button=>{
    const id=result.own[button.dataset.starter].id;
    const {left,top,width,height}=button.querySelector('.dd-kit').getBoundingClientRect();
    return {id,button,x:left+width/2-box.left,y:top+height/2-box.top};
  });
  for(const {id,button,x,y} of current){
    const old=from.players.get(id);
    if(!old){
      changeMarker(field,button,true,x,y,box.width);
      continue;
    }
    from.players.delete(id);
    const dx=old.x-x,dy=old.y-y;
    if(Math.hypot(dx,dy)>1){
      button.animate([{transform:move(dx,dy)},{transform:move(0,0)}],
        {delay:230,duration:595,easing:glide,fill:'backwards'});
    }
  }
  for(const old of from.players.values()){
    changeMarker(field,exitMarker(field,old),false,old.x,old.y,box.width);
  }
  if(plan.captain?.id!==from.plan.captain?.id){
    field.querySelector('.dd-armband')?.animate([
      {transform:'scale(.5)',opacity:0},{transform:'scale(1.32)',opacity:1},{transform:'scale(1)',opacity:1}
    ],{duration:410,delay:500,fill:'backwards',easing:glide});
  }
}
