/* Shared renderer: public page and admin preview use exactly the same component. */
(() => {
  'use strict';
  const core=window.CubanForecastPublishCore;
  let sheetSequence=0;
  function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
  function date(value){return value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('es',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(value))+' · Madrid':'No consta';}
  function portrait(player,catalog){
    const frame=el('span',null,'fp-portrait');frame.setAttribute('aria-hidden','true');
    const fallback=el('span',player.name.split(/\s+/).slice(0,2).map(s=>s[0]).join(''),'fp-initials');frame.append(fallback);
    // Identity-based lookup only: never use a URL from a publication payload.
    const photo=catalog?.playersById?.get(player.id)?.photo;
    if(photo && (/^catalog\/faces\/[a-z0-9-]+\.webp$/.test(photo)||/^https:\/\/cdn-mister\.mundodeportivo\.com\/file\/cdn-common\/players\/\d+\.png(?:\?version=\d+)?$/.test(photo))){
      const img=el('img');img.alt='';img.width=96;img.height=96;img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
      img.addEventListener('load',()=>{fallback.hidden=true;});img.addEventListener('error',()=>{img.remove();fallback.hidden=false;},{once:true});img.src=photo;frame.append(img);
    }
    return frame;
  }
  const positions={PT:'Portero',DF:'Defensa',MC:'Centrocampista',DL:'Delantero'};
  const symbols={
    pitch:'M4 3h16v18H4zM4 12h16 M12 9a3 3 0 1 0 .01 0M9 3v2.5h6V3M9 21v-2.5h6V21',
    swap:'M3 8h17l-4-4 M21 16H4l4 4',
    discipline:'M5 3h10v15H5zM18 6h2v15H9v-1',
    pieces:'M5 21V3l14 4-14 4M3 21h6M17 14a3.5 3.5 0 1 0 .01 0',
    squad:'M9 4a3.6 3.6 0 1 0 .01 0 M2.5 20v-1.3c0-3 2.5-4.4 6.5-4.4s6.5 1.4 6.5 4.4V20M16 4c4.2.3 4.4 6.8.1 7.1M18 14q4 1.2 3.6 6',
    next:'M9 5l7 7-7 7',
    info:'M12 2a10 10 0 1 0 .01 0M12 11v5M12 7.5v.2',
    clock:'M12 2a10 10 0 1 0 .01 0M12 6v6l4 2'
  };
  function icon(key){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','fp-icon');svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',symbols[key]);svg.append(path);return svg;
  }
  // Share the club strip, including keyboard scrolling and deep-linked club visibility.
  function clubRail(nav,list){
    function scrollControl(direction,label){
     const b=document.createElement('button');b.type='button';b.className='fp-scroll-clubs';
     b.setAttribute('aria-label',label);b.dataset.direction=direction;
     b.addEventListener('click',()=>list.scrollBy({left:direction*list.clientWidth*.8}));
     return b;
    }
    const prev=scrollControl(-1,'Clubes anteriores'),next=scrollControl(1,'Clubes siguientes');
    function arrows(){
     const end=list.scrollWidth-list.clientWidth;
     prev.disabled=list.scrollLeft<=1;next.disabled=list.scrollLeft>=end-1;
    }
    function reveal(){
      const b=list.querySelector('[aria-pressed=true]');
      if(!b||!list.clientWidth)return;
      // Reveal a deep-linked club without scrolling the page or moving a visible selection.
      const left=b.offsetLeft-list.scrollLeft;
      if(left<0||left+b.offsetWidth>list.clientWidth)list.scrollLeft=b.offsetLeft-(list.clientWidth-b.offsetWidth)/2;
      arrows();
    }
    nav.replaceChildren(prev,list,next);arrows();
    list.addEventListener('scroll',arrows,{passive:true});
    if(window.ResizeObserver)new ResizeObserver(reveal).observe(list);
    return reveal;
  }
  function matchHeader(p,clubs,preview){
    const header=el('header',null,'fp-match');
    if(preview)header.append(el('span','VISTA PREVIA · SIN PUBLICAR','fp-eyebrow'));
    const title=el('h2',null,'fp-match-title'),date=new Date(p.kickoff_at);
    const madrid=options=>new Intl.DateTimeFormat('es-ES',{...options,timeZone:'Europe/Madrid'}).format(date);
    for(const club of clubs){
      if(title.children.length){
        const center=el('span',null,'fp-fixture'),kickoff=el('time',madrid({day:'numeric',month:'short'})+' · '+madrid({hour:'2-digit',minute:'2-digit'}),'fp-kickoff');
        kickoff.dateTime=p.kickoff_at;
        center.append(el('span','LaLiga · Jornada '+(p.matchday||13),'fp-meta'),kickoff,el('span','Hora de Madrid'));
        title.append(center);
      }
      const team=el('span',null,'fp-match-team'),image=el('img');
      image.src=club.crest;image.alt='';image.width=64;image.height=64;image.decoding='async';
      image.addEventListener('error',()=>image.style.visibility='hidden',{once:true});
      if(club.id===(p.team||'real-madrid'))team.classList.add('fp-selected-club');
      team.append(image,el('span',club.name));title.append(team);
    }
    title.setAttribute('aria-label',clubs[0].name+' vs '+clubs[1].name+', Jornada '+(p.matchday||13)+', '+madrid({day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' Madrid');
    header.append(title);return header;
  }

  function pitchFrame(team,formation,label){
    const pitch=el('div',null,'fp-pitch'),field=el('div',null,'fp-field');
    const heading=el('div',null,'fp-pitch-heading');
    heading.append(el('h3',team),el('span',formation,'fp-formation'));
    field.setAttribute('aria-label',label);
    const markings=el('span',null,'fp-markings');markings.setAttribute('aria-hidden','true');field.append(markings);
    for(const end of ['top','bottom']){const area=el('span',null,'fp-penalty fp-penalty-'+end);area.append(el('span',null,'fp-goal-area'),el('span',null,'fp-penalty-arc'));markings.append(area);}
    pitch.append(heading,field);
    return {pitch,field};
  }

  // A split view is based on the space actually available, including in admin previews.
  function arrange(layout,panels,key){
    if(panels.length===1){layout.append(panels[0].node);return;}
    const nav=el('div',null,'fp-views');
    nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Detalle de la alineación');
    let active=0,split=false;
    function select(i,focus=false){
      active=i;
      const selected=split&&i===0?1:i;
      panels.forEach(({button,node,name},index)=>{
        const pinned=split&&index===0,chosen=index===selected;
        button.hidden=pinned;button.tabIndex=chosen?0:-1;button.setAttribute('aria-selected',String(chosen));
        node.hidden=!(pinned||chosen);
        if(chosen&&name==='pieces'){
          const reference=node.querySelector('.sp-panel');
          if(reference)reference.open=true;
        }
        node.setAttribute('role',pinned?'region':'tabpanel');
        node.setAttribute('aria-labelledby',button.id);
      });
      if(focus)panels[selected].button.focus({preventScroll:true});
    }
    panels.forEach((panel,i)=>{
      const {name,label,node}=panel,button=el('button');
      button.id='fp-tab-'+key+'-'+name;node.id='fp-panel-'+key+'-'+name;
      button.type='button';button.setAttribute('role','tab');button.setAttribute('aria-controls',node.id);
      button.append(icon(name),el('span',label));button.addEventListener('click',()=>select(i));
      button.addEventListener('keydown',event=>{
        const first=split?1:0,last=panels.length-1;
        const to={ArrowRight:i===last?first:i+1,ArrowLeft:i===first?last:i-1,Home:first,End:last}[event.key];
        if(Number.isInteger(to)){event.preventDefault();select(to,true);}
      });
      panel.button=button;nav.append(button);
    });
    layout.append(nav,...panels.map(panel=>panel.node));select(0);
    if(window.ResizeObserver){
      const observer=new ResizeObserver(([entry])=>{
        const width=entry.contentRect.width;
        if(!width||split===(width>=880))return;
        split=width>=880;layout.classList.toggle('fp-split',split);
        const onTab=nav.contains(document.activeElement);
        if(!split&&panels[0].node.contains(document.activeElement))active=0;
        select(active,onTab);
      });
      // The compact layout itself is capped at 610px. Measure the uncapped card.
      observer.observe(layout.parentElement);
    }
  }

  // Individual estimates are not necessarily complements. Never normalize or invent a score.
  function comparison(first,second,catalog,bind){
    const block=el('div',null,'fp-comparison'),pair=el('div',null,'fp-alternative-pair');
    for(const person of [first,second]){
      const side=el(bind?'button':'div',null,'fp-alternative-player'),copy=el('span',null,'fp-alternative-copy');
      copy.append(el('b',person.name));
      if(Number.isInteger(person.probability))copy.append(el('strong',person.probability+'%'));
      else copy.append(el('small','Sin estimación'));
      if(pair.children.length)pair.append(icon('swap'));
      side.append(portrait(person,catalog),copy);
      if(bind)bind(side,person,first.id);
      pair.append(side);
    }
    block.append(pair);
    const left=first.probability,right=second.probability;
    if(Number.isInteger(left)&&Number.isInteger(right)){
      const bar=el('div',null,'fp-meter');bar.setAttribute('aria-hidden','true');
      const shared=left+right===100;
      if(shared)bar.style.gridTemplateColumns=left+'fr '+right+'fr';
      for(const value of [left,right]){
        const track=el('span'),fill=el('i');fill.style.width=(shared?100:value)+'%';track.append(fill);bar.append(track);
      }
      block.append(bar);
    }
    if(second.slot)block.append(el('small',second.name+' también figura en el once en otro puesto.','fp-meta'));
    return block;
  }

  function clubWeightLabel(p) {
    const labels={futbolfantasy:'FutbolFantasy',comuniate:'Comuniate',jornadaperfecta:'Jornada Perfecta',predicted11:'Predicted11'};
    const ballot=p.sources.some(s=>s.id==='predicted11' && s.ballots===1);
    const entries=Object.entries(labels).filter(([id])=>id!=='predicted11'||ballot);
    const total=entries.reduce((sum,[id])=>sum+p.source_weights[id],0);
    const format=new Intl.NumberFormat('es-ES',{maximumFractionDigits:2});
    return entries.map(([id,label])=>label+' '+format.format(p.source_weights[id]*100/total)+'%').join(' · ')+
      (ballot?'.':'. El líder de Predicted11 no aportó un once completo.');
  }
  function sourceSummary(player,sources){
    if(!Array.isArray(player.source_summary)||player.source_summary.length>4||new Set(player.source_summary.map(s=>s?.id)).size!==player.source_summary.length)return null;
    const names={futbolfantasy:'FutbolFantasy',comuniate:'Comuniate',jornadaperfecta:'Jornada Perfecta',predicted11:'Predicted11'};
    const list=el('ul',null,'fp-source-list');
    for(const id of Object.keys(names)){
      const s=player.source_summary.find(s=>s?.id===id),source=sources.find(s=>s.id===id);if(!s||!source)continue;
      let message,value,hint;
      if(id==='predicted11'){
        if(s.probability!==null||s.ballots!==source.ballots||!Number.isInteger(s.ballots)||s.ballots<0||s.ballots>14)continue;
        if(s.ballots===0&&s.prediction==='not_available'&&s.votes===null){message='Sin onces completos disponibles en esta lectura.';value='Sin onces';hint='No aporta al cálculo';}
        else if(s.ballots>0&&s.prediction==='consensus'&&Number.isInteger(s.votes)&&s.votes>=0&&s.votes<=s.ballots){message='Aparece en '+s.votes+' de '+s.ballots+' onces completos.';value=s.votes+' de '+s.ballots;hint='onces completos';}
        else continue;
      }else{
        if(!['starter','alternative','not_listed'].includes(s.prediction)||(s.probability!==null&&(!Number.isInteger(s.probability)||s.probability<0||s.probability>100)))continue;
        const signal={starter:'Lo incluye en el once',alternative:'Lo propone como alternativa',not_listed:'No figura en su propuesta'}[s.prediction];
        message=s.probability===null?signal+'.':s.probability+'% de titularidad. '+signal+'.';
        const short={starter:'En el once',alternative:'Alternativa',not_listed:'No figura'}[s.prediction];
        value=s.probability===null?short:s.probability+'%';
        hint=s.probability===null?(s.prediction==='not_listed'?'En esta propuesta':'Sin porcentaje publicado'):short;
      }
      const item=el('li'),mark=el('span',({futbolfantasy:'FF',comuniate:'C',jornadaperfecta:'JP',predicted11:'P11'})[id],'fp-source-mark');
      item.dataset.signal=s.prediction;item.setAttribute('aria-label',names[id]+': '+message);mark.setAttribute('aria-hidden','true');
      const reading=el('span',null,'fp-source-reading');reading.append(el('b',value),el('small',hint));
      item.append(mark,el('strong',names[id]),reading);list.append(item);
    }
    if(!list.children.length)return null;
    const block=el('section',null,'fp-source-summary');block.append(el('h4','Qué dicen las fuentes'),list);return block;
  }
  function render(host,payload,catalog,{preview=false,publishedAt=null,playerContext=null}={}){
    const round=window.CubanForecastRoundCore,extended=[2,3,4].includes(payload?.schema_version);
    const validated=extended?round.validate(payload):core.validate(payload);
    const p=window.CubanForecastLayoutRepair?.apply(validated,{publishedAt}) || validated;host.replaceChildren();
    const estimates=new Map([...(p.method_version==='editorial-v6'?p.players:[]),...(p.candidates||[])].map(c=>[c.id,c]));
    const teamInfo=id=>round.config.teams.find(t=>t.id===id);
    const slotLabel=slot=>extended?round.label(p.formation,slot):core.SLOTS[slot-1];
    const roster=playerContext?.roster||catalog?.players?.filter(x=>x.active&&x.clubId===p.team).map(x=>({id:x.id,name:x.displayName,position:x.position}))||[];
    const rosterById=new Map(roster.map(player=>[player.id,player]));
    const withPosition=player=>({...rosterById.get(player.id),...player});
    const rival=player=>withPosition(estimates.get(player.alternative.id)||player.alternative);
    const shell=el('article',null,'fp-card fp-live');
    const clubs=extended?[teamInfo(p.home),teamInfo(p.away)]:[
      {name:'Real Madrid',id:'real-madrid',crest:'catalog/crests/real-madrid.webp'},
      {name:'Celta',id:'celta-vigo',crest:'catalog/crests/celta-vigo.webp'}
    ];
    shell.append(matchHeader(p,clubs,preview));
    const layout=el('div',null,'fp-layout'),once=el('div',null,'fp-once');
    const teamName=extended?teamInfo(p.team).name:'Real Madrid';
    const {pitch,field}=pitchFrame(teamName,p.formation,'Once propuesto de '+teamName+', '+p.formation);
    // A native modal stays inside the host so lazy player context retains its lifecycle.
    // The browser owns focus isolation and releases it even if a refresh removes the host.
    const detail=el('dialog',null,'fp-detail');detail.hidden=true;detail.tabIndex=-1;
    const titleId='fp-player-title-'+(++sheetSequence);detail.setAttribute('aria-labelledby',titleId);
    let selectedButton=null,returnScroll=null;
    function close(){
      if(!selectedButton)return;
      const button=selectedButton;if(button)button.setAttribute('aria-pressed','false');
      selectedButton=null;if(detail.open&&typeof detail.close==='function')detail.close();
      detail.removeAttribute('open');detail.hidden=true;detail.replaceChildren();detail.style.removeProperty('--fp-drag-y');layout.classList.remove('has-selection');
      if(button?.isConnected){
        button.focus({preventScroll:true});
        if(returnScroll&&(window.scrollX!==returnScroll.x||window.scrollY!==returnScroll.y))window.scrollTo({left:returnScroll.x,top:returnScroll.y,behavior:'instant'});
      }
      returnScroll=null;
    }
    detail.addEventListener('cancel',event=>{event.preventDefault();close();});
    detail.addEventListener('close',()=>{if(!detail.open)close();});
    detail.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();close();}
      if(event.key==='Tab'){
        const controls=[...detail.querySelectorAll('button:not([disabled]),a[href],summary,[tabindex="0"]')].filter(node=>{
          const folded=node.closest('details:not([open])');return !folded||folded.querySelector('summary')===node;
        });
        const first=controls[0],last=controls[controls.length-1];
        if(event.shiftKey&&(document.activeElement===first||document.activeElement===detail)){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    });
    let backdropDown=false;
    const outside=event=>{const r=detail.getBoundingClientRect();return event.target===detail&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom);};
    detail.addEventListener('pointerdown',event=>{backdropDown=outside(event);});
    detail.addEventListener('click',event=>{if(backdropDown&&outside(event))close();backdropDown=false;});
    function show(player,button){
      if(selectedButton===button){close();return;}
      if(!selectedButton)returnScroll={x:window.scrollX,y:window.scrollY};
      if(selectedButton)selectedButton.setAttribute('aria-pressed','false');selectedButton=button;button.setAttribute('aria-pressed','true');
      detail.hidden=false;layout.classList.add('has-selection');
      const toolbar=el('div',null,'fp-sheet-toolbar'),grip=el('button',null,'fp-sheet-grip'),dismiss=el('button','×','fp-sheet-close');
      grip.type=dismiss.type='button';grip.setAttribute('aria-label','Cerrar ficha del jugador');dismiss.setAttribute('aria-label','Cerrar ficha');
      grip.append(el('span'));grip.addEventListener('click',close);dismiss.addEventListener('click',close);
      let drag=null;
      grip.addEventListener('pointerdown',event=>{if(event.button!==0)return;drag={x:event.clientX,y:event.clientY};grip.setPointerCapture?.(event.pointerId);});
      grip.addEventListener('pointermove',event=>{if(drag)detail.style.setProperty('--fp-drag-y',Math.min(140,Math.max(0,event.clientY-drag.y))+'px');});
      grip.addEventListener('pointerup',event=>{if(drag&&event.clientY-drag.y>60&&Math.abs(event.clientX-drag.x)<80)close();drag=null;detail.style.removeProperty('--fp-drag-y');});
      grip.addEventListener('pointercancel',()=>{drag=null;detail.style.removeProperty('--fp-drag-y');});
      toolbar.append(grip,dismiss);
      const hero=el('header',null,'fp-detail-hero'),identity=el('div',null,'fp-detail-identity'),name=el('h3',player.name);
      name.id=titleId;
      if(player.name.split(/\s+/).some(word=>word.length>10))name.classList.add('fc-long-name');
      identity.append(name,el('p',player.slot?slotLabel(player.slot):(positions[player.position]||''),'fp-detail-position'));
      const club=extended?teamInfo(p.team):{name:'Real Madrid',crest:'catalog/crests/real-madrid.webp'},clubLine=el('p',null,'fp-detail-club'),crest=el('img');
      crest.src=club.crest;crest.alt='';crest.width=18;crest.height=22;crest.addEventListener('error',()=>crest.remove(),{once:true});clubLine.append(crest,el('span',club.name));identity.prepend(clubLine);
      if(Number.isInteger(player.probability)){
        const metric=el('div',null,'fp-detail-prob');metric.append(el('b',player.probability+'%'),el('span',' de titularidad estimada'));identity.append(metric);
      }
      if(playerContext?.state){
        const slot=el('div',null,'fc-player-period');slot.dataset.fcStatus=player.id;
        const line=window.CubanForecastContext?.healthLine(playerContext.state(player.id));
        if(line)slot.append(line);
        identity.append(slot);
      }
      hero.append(identity,portrait(player,catalog));detail.replaceChildren(toolbar,hero);
      if(player.alternative){
        const section=el('section',null,'fp-alternative');
        section.append(el('h4','Alternativa'),comparison(player,rival(player),catalog));
        detail.append(section);
      }
      if(Number.isInteger(player.probability)){
        const summary=sourceSummary(player,p.sources);
        if(summary)detail.append(summary);
        if(!summary||!['Estimación de titularidad según las fuentes y votos observados.','Cálculo de titularidad según las fuentes y votos observados.'].includes(player.reason))detail.append(el('p',player.reason,'fp-detail-reason'));
      }
      const situation=playerContext?.detail(player);
      if(situation)detail.append(situation);
      if(Number.isInteger(player.probability)){
        const method=el('details',null,'fp-detail-method'),summary=el('summary');
        summary.append(icon('info'),'Cómo se calcula',icon('next'));method.append(summary);
        method.append(el('p','Peso en el cálculo: '+(p.weight_policy==='club-weights-v1'?clubWeightLabel(p):['editorial-v3','editorial-v4','editorial-v5','editorial-v6'].includes(player.method)?(p.sources.find(s=>s.id==='predicted11')?.ballots>0?'Predicted11 30% · FutbolFantasy 30% · Jornada Perfecta 20% · Comuniate 20%.':'Sin onces completos de Predicted11: FutbolFantasy 42,86% · Jornada Perfecta 28,57% · Comuniate 28,57%.'):player.method==='editorial-v2'?'Fuentes 80% · Rol 20% · Ajustes por contexto.':player.method==='editorial-v1'?'Método editorial v1.':'Revisión editorial manual.'),'fp-meta'));
        if(player.method==='editorial-v6')method.append(el('p','Calculado solo con las fuentes. El estado físico de FutbolFantasy se muestra como aviso y no modifica el porcentaje ni el once.','fp-meta'));
        method.append(el('p','Lectura más antigua: '+date(p.evidence_at),'fp-meta'));detail.append(method,el('small','Estimación editorial provisional.','fp-detail-note'));
      }
      const footer=el('div',null,'fp-sheet-footer'),back=el('button',null,'fp-link');
      const fromDuel=button.closest('.fp-duels');
      back.append(icon(fromDuel?'swap':player.slot?'pitch':'squad'),fromDuel?'Volver a alternativas':player.slot?'Volver al campo':'Volver a suplentes');
      back.type='button';back.addEventListener('click',close);footer.append(back);detail.append(footer);
      if(!detail.open){if(typeof detail.showModal==='function')detail.showModal();else{detail.setAttribute('open','');detail.setAttribute('role','dialog');detail.setAttribute('aria-modal','true');}}
      detail.scrollTop=0;detail.focus({preventScroll:true});
    }
    const lines=extended?round.lines(p.formation).reverse():[[11],[8,9,10],[6,7],[2,3,4,5],[1]];
    const ordered=lines.map(slots=>slots.map(slot=>p.players.find(x=>x.slot===slot)));
    const disputes=ordered.flat().filter(x=>x.alternative);
    const paired=new Set(disputes.map(x=>x.alternative.id));
    const candidates=(p.candidates||[]).filter(x=>!paired.has(x.id)).sort((a,b)=>b.probability-a.probability);
    function bind(button,player,lead){
      button.type='button';button.dataset.playerId=player.id;button.setAttribute('aria-pressed','false');button.setAttribute('aria-haspopup','dialog');
      const role=player.slot?slotLabel(player.slot):positions[player.position];
      let label=[player.name,role,Number.isInteger(player.probability)?player.probability+' por ciento de titularidad':''].filter(Boolean).join(', ');
      if(player.alternative)label+='. Alternativa: '+player.alternative.name;
      const badge=playerContext?.badge(player);
      if(badge){button.append(badge);label+='. '+badge.getAttribute('aria-label');}
      button.setAttribute('aria-label',label+'. Ver ficha.');
      button.addEventListener('click',()=>{
        const sheet=()=>show(player,button);
        if(!preview && playerContext && window.CubanForecastMatchup?.open(p.team,player.id,button,sheet,playerContext.state,lead))return;
        sheet();
      });
    }
    for(const line of ordered){
      const row=el('div',null,'fp-line');row.dataset.size=line.length;
      for(const player of line){
        const button=el('button',null,'fp-player'+(player.alternative?' fp-contested':''));
        button.append(portrait(player,catalog),el('b',player.probability+'%','fp-prob'),el('span',player.name,'fp-name'));
        if(player.alternative){
          const alt=el('small',null,'fp-alt-name');alt.append(icon('swap'),el('span',player.alternative.name));button.append(alt);
        }
        bind(button,player);row.append(button);
      }
      field.append(row);
    }
    once.append(pitch);
    const caption=el('div',null,'fp-caption');
    if(publishedAt&&Number.isFinite(Date.parse(publishedAt))){
      const time=el('time');time.dateTime=publishedAt;
      time.append(icon('clock'),'Publicado el '+new Intl.DateTimeFormat('es-ES',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'America/New_York'}).format(new Date(publishedAt))+' Miami');
      caption.append(time);
    }
    if(disputes.length){const hint=el('span');hint.append(icon('swap'),'Alternativa');caption.append(hint);}
    if(caption.children.length)pitch.append(caption);

    const panels=[{name:'pitch',label:'Once',node:once}];
    function listPlayer(player,other=false){
      const button=el('button',null,other?'fp-other':'fp-reserve'),name=el('span',player.name,'fp-name');
      if(other&&positions[player.position])name.append(el('small',positions[player.position]));
      button.append(portrait(player,catalog),name);
      if(Number.isInteger(player.probability))button.append(el('b',player.probability+'%','fp-prob'));
      button.append(icon('next'));bind(button,player);return button;
    }
    if(playerContext||estimates.size||disputes.length){
      const duels=el('section',null,'fp-duels');
      duels.append(el('h3','Puestos en disputa'));
      if(disputes.length){
        const legend=el('p',null,'fp-legend');legend.append(el('span','En el once'),el('span','Alternativa'));duels.append(legend);
        for(const player of disputes){
          duels.append(el('h4',slotLabel(player.slot)),comparison(player,rival(player),catalog,bind));
        }
      }else duels.append(el('p','No hay alternativas asignadas a un puesto en este once.','fp-meta'));
      if(candidates.length){
        duels.append(el('h3','Otros candidatos','fp-candidates-title'));
        for(const person of candidates)duels.append(listPlayer(withPosition(person),true));
      }
      const info=el('p',null,'fp-disclaimer');info.append(icon('info'),'Los porcentajes estiman la titularidad de cada jugador.');duels.append(info);
      panels.push({name:'swap',label:'Alternativas',node:duels});
    }
    if(playerContext||estimates.size){
      const squad=el('section',null,'fp-squad'),title=el('h3','Suplentes');
      squad.append(title);
      const others=roster.filter(x=>!p.players.some(y=>y.id===x.id)).map(x=>({...x,...estimates.get(x.id)}));
      if(!(playerContext?playerContext.rosterAvailable:Array.isArray(catalog?.players)))squad.append(el('p','No se pudo cargar la plantilla. Pulsa Actualizar.'));
      else if(!others.length)squad.append(el('p','No hay más jugadores en la plantilla.'));
      else title.append(el('small',others.length+(others.length===1?' jugador':' jugadores')));
      for(const [position,label] of [['PT','Porteros'],['DF','Defensas'],['MC','Centrocampistas'],['DL','Delanteros']]){
        const group=others.filter(x=>x.position===position);if(!group.length)continue;
        group.sort((a,b)=>(b.probability||0)-(a.probability||0)||a.name.localeCompare(b.name,'es'));
        const disclosure=el('details'),summary=el('summary',label),line=el('div',null,'fp-reserves');
        summary.append(el('span',String(group.length)),icon('next'));
        for(const player of group)line.append(listPlayer(player));
        disclosure.open=true;disclosure.append(summary,line);squad.append(disclosure);
      }
      once.append(squad);
    }
    if(!preview&&window.CubanSetPieces?.mount){
      panels.push({name:'pieces',label:'Balón parado',node:el('section',null,'fp-set-pieces')});
    }
    if(!preview&&p.matchday>=17&&window.CubanDiscipline){
      const cards=el('section',null,'cl-discipline');
      panels.push({name:'discipline',label:'Disciplina',node:cards});
      window.CubanDiscipline.mount(cards,layout,p,catalog);
    }
    shell.append(layout);arrange(layout,panels,sheetSequence);layout.append(detail);
    const footer=el('div',null,'fp-evidence');const context=el('details',null,'fp-context');context.append(el('summary','Criterio y contexto del once'),el('p',p.note));footer.append(context);
    context.append(el('p',core.freshness(p),'fp-meta'));
    context.append(el('p','Porcentajes editoriales provisionales, aún no calibrados. Se refieren a salir de titular.','fp-meta'));
    context.append(el('p','Lectura más antigua: '+date(p.evidence_at)+(publishedAt?' · Publicado: '+date(publishedAt):''),'fp-meta'));
    const sources=el('details');sources.append(el('summary','Fuentes y fechas de consulta'));
    for(const s of p.sources){const block=el('p'),a=el('a',s.id);a.href=extended?round.sourceUrl(s):core.sourceUrl(s);a.target='_blank';a.rel='noopener noreferrer';block.append(a,el('span',' · Consultada: '+date(s.fetched_at)+' · Actualización de la fuente: '+date(s.source_updated_at)));if(s.id==='predicted11')block.append(el('span',s.ballots>0?' · '+s.ballots+' onces completos de autores únicos':' · Sin pronósticos utilizables; no aporta al cálculo'));sources.append(block);}
    sources.append(el('p','Consultar una fuente no confirma cuándo fue actualizada. Las posiciones representan esta propuesta táctica.','fp-meta'));footer.append(sources);shell.append(footer);host.append(shell);
  }
  window.CubanForecastPitch={render,date,clubRail,matchHeader,pitchFrame,portrait};
})();
