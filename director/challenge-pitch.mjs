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
      <div class="dc-mid"><span>${overlap}</span></div>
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
