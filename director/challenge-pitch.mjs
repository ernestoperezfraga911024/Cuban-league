// The pitch consumes the same scored, immutable teams as the table.
const roles=['PT','DF','MC','DL'];
const fmt=n=>n.toLocaleString('es-ES',{maximumFractionDigits:2});
const points=p=>p.base===null?null:p.base+p.extra;
const pointsText=p=>p.pending||fmt(points(p))+' pts';
const player=(t,id)=>t.players.find(p=>p.id===id);
const changed=(p,q)=>!q||p.captain!==q.captain||(p.captain&&p.mult!==q.mult);
const clock='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.7" aria-hidden="true"><circle cx="8" cy="8" r="6.4"/><path d="M8 4v4l2.8 1.5"/></svg>';
const end='<path d="M131 10V4h98v6M77 10v68h206V10M128 10v30h104V10M147 78a41 41 0 0 0 66 0M10 20a10 10 0 0 0 10-10M340 10a10 10 0 0 0 10 10"/><circle cx="180" cy="58" r="2"/>';
const field=`
  <path d="M10 10H350V590H10Z M10 300H350"/><circle cx="180" cy="300" r="46"/><circle cx="180" cy="300" r="2"/>
  ${end}<g transform="rotate(180 180 300)">${end}</g>`;
const markings=`<svg class="dc-grass" aria-hidden="true" viewBox="0 0 360 600" preserveAspectRatio="none">${field}</svg>`;
const wide=`<svg class="dc-grass dc-wide" aria-hidden="true" viewBox="0 0 600 360" preserveAspectRatio="none">
  <g transform="translate(600 0) rotate(90)">${field}</g></svg>`;
function badge(p){
  const n=points(p);
  const kind=n===null?'waiting':n<0?'minus':n===0?'zero':n>=10?'high':n>=6?'good':'regular';
  const label=n===null?(p.pending==='Por jugar'?clock:'?'):fmt(n);
  return `<span class="dc-rating" data-grade="${kind}">${label}</span>`;
}
function description(p){
  if(!p)return 'Fuera del once';
  if(!p.captain)return pointsText(p);
  const mult='×'+fmt(p.mult);
  return p.pending?'C '+mult+' · '+p.pending:fmt(p.base)+' '+mult+(p.base*p.mult===points(p)?' = ':' → ')+pointsText(p);
}
function rows(team,ref,{escape,portrait},side){
  // Keep shared players aligned, even if Mister and the acta use opposite orders.
  const order=side===1?[...roles].reverse():roles;
  return order.map(pos=>{
    const line=team.players.filter(p=>p.position===pos);
    if(!line.length)return pos==='PT'?'<div class="dc-rank"><span class="dc-vacant">Sin portero</span></div>':'';
    const shared=p=>ref&&player(ref,p.id)?.position===pos?1:0;
    line.sort((a,b)=>shared(b)-shared(a)||a.id.localeCompare(b.id));
    return `<div class="dc-rank" data-size="${line.length}" data-position="${pos}">${line.map(p=>{
      const diff=ref&&changed(p,player(ref,p.id)),name=escape(p.person.displayName);
      const compact=line.length>=4?p.person.displayName.replace(/^\p{L}\.\s+/u,''):p.person.displayName;
      const title=name+' · '+(p.captain?'Capitán · ':'')+description(p)+(diff?' · Diferencia':'');
      return `<button type="button" class="dd-starter${diff?' dc-diff':''}" data-focus-player="${escape(p.id)}" aria-pressed="false" aria-label="${title}" title="${title}">
        <span class="dd-kit">${portrait(p)}${p.captain?'<b class="dd-armband">C</b>':''}</span>
        <span class="dd-surname${compact.length>=10?' dc-long':''}">${escape(compact)}</span>
        ${badge(p)}
      </button>`;
    }).join('')}</div>`;
  }).join('');
}
const key=`<div class="dc-key"><span>${clock} Por jugar</span><span><b>?</b> Sin nota</span><span><i></i> Diferencia</span></div>`;

export function singlePitch(team,ref,helpers){
  return `<div class="dc-turf dc-solo">${markings}<div class="dc-half">${rows(team,ref,helpers,1)}</div></div>${key}`;
}

function summary(a,b){
  const common=a.players.filter(p=>player(b,p.id)).length;
  const same=a.captain?.id===b.captain?.id&&a.captain?.mult===b.captain?.mult;
  if(common===11&&same)return a.captain?'Mismo once y capitán':'Mismo once · Sin capitán';
  return common+' en común · '+(same?(a.captain?'Mismo capitán':'Sin capitán'):'Capitán distinto');
}
const caption=(t,name)=>`<span class="dc-shirt-label">${name} <span>${t.formation}</span></span>`;
function sidePicker(teams,options,selected,side,labels){
  const t=teams[selected];
  return `<div class="dc-side dc-side-${side}">
    <label class="dc-picker"><span>${labels[selected]}</span>
      <select data-dc="${side}" aria-label="${side==='first'?'Primer once':'Segundo once'}">${options.map(k=>`<option value="${k}" ${k===selected?'selected':''}>${labels[k]} · ${teams[k].rated?fmt(teams[k].total)+' pts':'Sin nota'}</option>`).join('')}</select>
    </label>
    <button type="button" data-xi="${selected}" aria-label="Ver once de ${labels[selected]} · ${t.rated?fmt(t.total)+' pts':'Sin nota'} · ${t.rated} de ${t.players.length} con nota">
      <strong>${t.rated?fmt(t.total):'—'}</strong><small>${t.rated}/${t.players.length} con nota</small>
    </button>
  </div>`;
}
function verdict(a,b,left,right){
  if(a.players.length<11||b.players.length<11)return 'Hay plazas vacantes';
  if(!a.rated||!b.rated)return 'En espera de notas';
  const margin=Math.abs(a.total-b.total);
  return margin?(a.total>b.total?left:right)+' +'+fmt(margin)+' pts':'Empate';
}

// Split each total into a shared subtotal and the decisions that can move the
// margin. For a shared player with a different armband, only the published
// bonus is at stake. Do not multiply again (Mister can round or correct it).
function splitDecisions(a,b){
  const common=[],picks=[[],[]];
  let mismatch=false;
  for(const p of a.players){
    const q=player(b,p.id);
    if(!q){picks[0].push({p,value:points(p)});continue;}
    if(p.base!==q.base)mismatch=true;
    const bonusOnly=changed(p,q)||p.extra!==q.extra;
    common.push(bonusOnly?p.base:points(p));
    if(bonusOnly){
      if(p.captain)picks[0].push({p,value:p.extra,bonus:true});
      if(q.captain)picks[1].push({p:q,value:q.extra,bonus:true});
    }
  }
  for(const p of b.players)if(!player(a,p.id))picks[1].push({p,value:points(p)});
  for(const list of picks)list.sort((l,r)=>Number(r.p.captain)-Number(l.p.captain));
  return {common,picks,mismatch};
}
function subtotal(values){
  const rated=values.filter(Number.isFinite);
  if(values.length&&!rated.length)return '—';
  const n=rated.reduce((sum,v)=>sum+v,0);
  return fmt(n)+(Math.abs(n)===1?' pt':' pts');
}
function decisionPick({p,value,bonus}, {escape,portrait}){
  const name=escape(p.person.displayName);
  const role=p.captain?(bonus?'Bono':'Capitán')+' ×'+fmt(p.mult):'';
  const score=p.pending||(bonus&&value>0?'+':'')+fmt(value);
  return `<div class="dc-choice" data-choice="${escape(p.id)}" data-position="${p.position}">
    <span class="dd-kit">${portrait(p)}${p.captain?'<b class="dd-armband">C</b>':''}</span>
    <b>${name}</b>${role?'<small>'+role+'</small>':''}
    <strong class="${p.pending?'dc-unrated':value<0?'dc-negative':''}">${score}</strong>
  </div>`;
}
function radiograph(day,ids,helpers){
  const [a,b]=ids.map(k=>day.teams[k]),names=ids.map(k=>helpers.labels[k]);
  const {common,picks,mismatch}=splitDecisions(a,b);
  const count=Math.max(...picks.map(list=>list.length));
  const rated=common.filter(Number.isFinite).length;
  const shared=!common.length?'Sin jugadores en común':common.length+' en común';
  const sharedPts=common.length&&!mismatch?(rated?subtotal(common)+' por lado':'Sin notas en común'):'';
  const incomplete=day.reason||[a,b].some(t=>t.rated<11);
  const status=day.excluded?'Excluida':day.live?'Provisional':incomplete?'En revisión':'Final';
  const result=mismatch?'Notas comunes en revisión':status+' · '+verdict(a,b,...names);
  return `<section class="dc-xray" aria-label="Radiografía de las decisiones">
    <div class="dc-x-head">
      <b>Radiografía de las decisiones</b>
      <span>${shared}${sharedPts?' · '+sharedPts:''}</span>
      ${!mismatch&&rated<common.length?'<small>'+rated+' de '+common.length+' con nota</small>':''}
    </div>
    ${count?`<div class="dc-x-duo${count>2?' dc-x-compact':''}" ${count>2?'tabindex="0" role="group" aria-label="Elecciones distintas"':''}>
      ${picks.map((list,i)=>`<div class="dc-side-${i?'second':'first'}">
        <b>${names[i]}</b>
        ${list.map(p=>decisionPick(p,helpers)).join('')||'<small>Sin cambios</small>'}
      </div>`).join('')}
    </div>
    <div class="dc-x-sums">${picks.map(list=>'<strong>'+subtotal(list.map(p=>p.value))+'</strong>').join('')}</div>
    ${picks.some(list=>list.some(p=>p.bonus))?'<small>Si el capitán está en ambos onces, solo se compara su bono.</small>':''}`:
    '<div class="dc-x-equal">Coinciden todas las decisiones.</div>'}
    <div class="dc-x-result" role="status">${result}</div>
    <button type="button" data-decisions="close">Volver al campo</button>
  </section>`;
}

// Leave the actual lineups in place, including the original photo fallbacks.
// The animation only runs on a deliberate tap, never on a score refresh.
export function showDecisions(host,day,helpers,open,animate=false){
  const turf=host.querySelector('.dc-dual');
  if(!turf)return;
  const ids=[...host.querySelectorAll('.dc-side select')].map(s=>s.value);
  turf.classList.toggle('dc-scanning',open&&animate);
  turf.classList.toggle('dc-comparing',open);
  for(const element of turf.querySelectorAll('.dc-half,.dc-mid'))element.toggleAttribute('inert',open);
  turf.querySelector('.dc-xray')?.remove();
  if(!open)return;
  turf.insertAdjacentHTML('beforeend',radiograph(day,ids,helpers));
  const win=host.ownerDocument.defaultView;
  if(!animate||!turf.animate||win.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const moves=[];
  turf.querySelectorAll('.dc-x-duo>div').forEach((column,i)=>{
    const origin=turf.querySelectorAll('.dc-half')[i];
    const starters=[...origin.querySelectorAll('.dd-starter')];
    for(const pick of column.querySelectorAll('.dc-choice')){
      const source=starters.find(s=>s.dataset.focusPlayer===pick.dataset.choice);
      const face=pick.querySelector('.dd-kit');
      const from=source.querySelector('.dd-kit').getBoundingClientRect(),to=face.getBoundingClientRect();
      if(!from.width||!to.width)continue;
      const x=from.left-to.left+(from.width-to.width)/2,y=from.top-to.top+(from.height-to.height)/2;
      moves.push({face,transform:`translate(${x}px,${y}px) scale(${from.width/to.width})`});
    }
  });
  for(const {face,transform} of moves)face.animate([{transform},{transform:'none'}],
    {duration:510,delay:680,fill:'backwards',easing:'cubic-bezier(.25,.75,.24,1)'});
}

export function versus(teams,options,pair,helpers){
  const {labels,escape}=helpers;
  const left=options.includes(pair[0])?pair[0]:options[0];
  const right=options.includes(pair[1])&&pair[1]!==left?pair[1]:options.find(k=>k!==left);
  const a=teams[left],b=teams[right];
  const overlap=summary(a,b);
  // Put common players whose armband changed on the same line in both lists.
  const changes=(team,other)=>team.players.filter(p=>changed(p,player(other,p.id)))
    .sort((p,q)=>Number(!!player(other,q.id))-Number(!!player(other,p.id))||p.id.localeCompare(q.id));
  const diff=[changes(a,b),changes(b,a)];
  return `<div class="dc-versus">
    <div class="dc-board">
      ${sidePicker(teams,options,left,'first',labels)}
      <div class="dc-outcome"><span>VS</span><b aria-live="polite">${verdict(a,b,labels[left],labels[right])}</b></div>
      ${sidePicker(teams,options,right,'second',labels)}
    </div>
    <div class="dc-turf dc-dual">
      ${markings}${wide}
      <div class="dc-half dc-side-first" role="group" aria-label="${labels[left]} · ${a.formation}">
        ${caption(a,labels[left])}${rows(a,b,helpers,0)}
      </div>
      <div class="dc-mid"><span>${overlap}</span>
        <button type="button" data-decisions="open">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
            <path d="M2 7V4Q2 2 4 2H7M13 2H16Q18 2 18 4V7M18 13V16Q18 18 16 18H13M7 18H4Q2 18 2 16V13M1 10H19"/>
          </svg>Ver decisiones
        </button>
      </div>
      <div class="dc-half dc-side-second" role="group" aria-label="${labels[right]} · ${b.formation}">
        ${caption(b,labels[right])}${rows(b,a,helpers,1)}
      </div>
    </div>
    ${key}
    <small class="dc-hint">Toca un jugador para comparar sus puntos.</small>
    ${diff.some(list=>list.length)?`<div class="dc-picks">${diff.map((list,i)=>`<div class="dc-side-${i?'second':'first'}"><b>${labels[i?right:left]}</b>
      ${list.map(p=>`<div><span>${escape(p.person.displayName)}${p.captain?' (C)':''}</span><strong>${pointsText(p)}</strong></div>`).join('')||'<small>Sin cambios</small>'}</div>`).join('')}</div>`:''}
  </div>`;
}

// Match by ID, never by name or position. Update in place without moving focus.
export function spotlight(host,teams,id,labels){
  const turf=host.querySelector('.dc-turf');
  if(!turf)return;
  const ids=[...host.querySelectorAll('.dc-side select')].map(s=>s.value);
  if(!ids.length)ids.push(host.querySelector('[data-dc=team]').value);
  const picks=ids.map(k=>player(teams[k],id));
  const show=picks.some(Boolean);
  turf.classList.toggle('dc-looking',show);
  for(const node of turf.querySelectorAll('.dd-starter')){
    node.setAttribute('aria-pressed',String(show&&node.dataset.focusPlayer===id));
  }
  turf.querySelector('.dc-readout')?.remove();
  if(!show)return;
  const panel=host.ownerDocument.createElement('button');
  panel.type='button';panel.className='dc-readout';panel.dataset.focusPlayer=id;
  const name=host.ownerDocument.createElement('b');
  name.textContent=picks.find(Boolean).person.displayName;
  panel.append(name);
  for(const [i,p] of picks.entries()){
    const detail=host.ownerDocument.createElement('span');
    if(ids.length>1){
      const side=host.ownerDocument.createElement('b');
      side.textContent=labels[ids[i]];
      detail.append(side);
    }
    detail.append(description(p));
    panel.append(detail);
  }
  panel.setAttribute('aria-live','polite');
  panel.setAttribute('aria-label',[name.textContent,...picks.map((p,i)=>labels[ids[i]]+' '+description(p)),'Cerrar'].join(' · '));
  turf.append(panel);
}
