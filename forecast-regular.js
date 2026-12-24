/* Independent, read-only bottom section of Clubes. No change to the forecast XI. */
(()=>{
 'use strict';
 const host=document.getElementById('forecastPublicBody');
 if(!host)return;
 const labels={
  regular:['●','Consolidado'],rising:['↗','Ganando protagonismo'],breakout:['🔥','Revelación'],
  rotation:['◐','Rotación'],falling:['↘','Perdiendo protagonismo'],dropped:['▼','Relegado'],
  recovering:['🩹','Recuperando ritmo'],temporary:['⏳','Titular provisional'],
  reserve:['○','Suplente habitual'],fringe:['◇','Residual'],review:['…','En evaluación']
 };
 const relation={cover:'Relevo provisional',direct:'Competencia directa',compatible:'Han compartido el once',tactical:'Cambio táctico',possible:'Posible alternativa'};
 const trust={low:'Baja',mid:'Media',high:'Alta'};
 function node(tag,text,cls){
   const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;
 }
 function button(cls,label,fn){
   const b=node('button',null,cls);b.type='button';b.setAttribute('aria-label',label);b.onclick=fn;return b;
 }
 function group(title){
   const d=node('details',null,'rx-group');d.append(node('summary',title));return d;
 }
 const marker=state=>node('span',labels[state][0],'rx-icon rx-'+state);
 const pair=(l,r)=>{const d=node('div',null,'rx-stat');d.append(node('span',l),node('strong',r));return d;};
 const health=p=>[p.health==='injured'?'Lesionado':p.health==='doubt'?'En duda':'',p.ban?'Sancionado':''].filter(Boolean).join(' · ');
 const availability=p=>[health(p),p.health?(p.eta?'Hasta '+p.eta:'Sin tiempo estimado de baja'):''].filter(Boolean).join(' · ');
 const flag=p=>p.ban?'▮':p.health==='injured'?'+':'?';
 const limited=a=>a.label==='possible'&&!a.matches&&!a.fills&&!a.swaps&&!a.slots;
 const signed=n=>(n>0?'+':'')+n;
 function render(box,row,catalog){
   const data=row?.payload, ps=data?.players;
   if(!ps||data.team!==row.team||!Array.isArray(data.xi)||new Set(data.xi).size!==11||
     data.xi.length!==11||!data.xi.every(id=>ps[id])||!Object.keys(ps).every(id=>Object.hasOwn(labels,ps[id].state))||
     !/^\d(-\d){2,3}$/.test(data.shape)||data.shape.split('-').reduce((s,n)=>s+Number(n),0)!==10)throw Error('invalid');
   const name=id=>catalog?.playersById?.get(id)?.displayName||id.replaceAll('-',' ');
   const portrait=id=>window.CubanForecastPitch.portrait({id,name:name(id)},catalog);
   // Keep the historical XI. For the small portrait prefer documented, available cover.
   const alternatives=p=>{
     const priority=a=>{
       const other=ps[a.id];
       const out=other.ban||other.health==='injured';
       return (a.label==='tactical'?20:0)+(out?8:other.health==='doubt'?3:0)+(a.label==='cover'?0:limited(a)?2:1);
     };
     return [...(p.alts||[])].sort((a,b)=>priority(a)-priority(b));
   };
   const tag=state=>{const e=node('span',null,'rx-tag rx-'+state);e.append(marker(state),labels[state][1]);return e;};
   const dialog=node('dialog',null,'rx-modal');dialog.setAttribute('aria-label','Jerarquía y alternativas');
   dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
   function playerLine(id,text){
     const p=ps[id],b=button('rx-link',['Ver ficha de '+name(id),availability(p)].filter(Boolean).join('. '),()=>open(id));
     const desc=node('span');desc.append(node('strong',name(id)),node('small',text||labels[p.state][1]));
     if(health(p))desc.append(node('small',availability(p),'rx-alert'));
     b.append(portrait(id),desc,marker(p.state),node('b',p.index??'—'),node('span','›'));return b;
   }
   function open(id){
     const p=ps[id],body=node('div',null,'rx-body');
     const close=button('rx-close','Cerrar ficha',()=>dialog.close());close.textContent='×';
     const head=node('div',null,'rx-head'),who=node('div');
     who.append(node('h3',name(id)),tag(p.state));head.append(portrait(id),who,close);body.append(head);
     if(health(p))body.append(node('p',availability(p),'rx-alert'));
     if(p.role){
       const titular=data.xi.includes(id);
       body.append(pair(titular?'Puesto en el once tipo':'Puesto habitual',p.role));
       if(p.usual&&p.usual!==p.role)body.append(pair('Puesto más frecuente',p.usual));
       if(p.located)body.append(pair('Titularidades en ese puesto',p.observed+' de '+p.located));
       if(p.otherRoles&&Object.keys(p.otherRoles).length){
         const other=Object.entries(p.otherRoles).sort((a,b)=>b[1]-a[1]).map(([role,n])=>role+' ('+n+')');
         body.append(node('p','Otras titularidades · '+other.join(' · ')));
       }
       if(!p.observed)body.append(node('p','Ubicación estimada por compatibilidad. Faltan titularidades confirmadas en este puesto.'));
     }
     body.append(pair('Jerarquía',p.index==null?'En evaluación':p.index+' / 100'),pair('Confianza',trust[p.confidence]),
       pair('Titularidades recientes',p.n10?p.starts+' de '+p.n10:'Sin muestra'),pair('Últimos partidos disponibles',p.recentN?p.last+' de '+p.recentN:'—'),
       pair('Tramo anterior',p.prevN?p.prev+' de '+p.prevN:'—'));
     if(p.delta!=null)body.append(pair('Cambio en titularidad',signed(p.delta)+' puntos porcentuales'));
     if(p.trend!=null)body.append(pair('Variación de minutos por partido',signed(p.trend)+' min'));
     if(p.vs)body.append(node('p','Con '+name(p.vs[0])+' también disponible, salió de inicio en '+p.vs[1]+' de '+p.vs[2]+' partidos.'));
     if(p.state==='recovering')body.append(node('p','Ha vuelto a participar después de una lesión. Se mantiene en observación durante los primeros partidos.'));
     if(p.confidence==='low')body.append(node('p','Muestra limitada. Las ausencias sin explicación no se cuentan como suplencias.'));
     if(p.parent)body.append(node('h4','En el once tipo'),playerLine(p.parent));
     const related=p.parent?[ps[p.parent].alts.find(a=>a.id===id)]:alternatives(p);
     for(const a of related){
       const main=p.parent||id, short=name(main),sub=name(a.id);
       body.append(node('h4',relation[a.label]));
       if(!p.parent)body.append(playerLine(a.id));
       if(a.label==='tactical')body.append(node('p','El cambio se produjo durante el partido. Puede implicar un ajuste del sistema.'));
       if(a.matches)body.append(pair('Titularidades de '+sub+' en esa función',a.matches));
       if(limited(a))body.append(node('p','Comparten línea de juego. Todavía faltan datos para confirmar que compitan por el mismo puesto.'));
       if(a.opps)body.append(node('p',short+' y '+sub+' coincidieron en el once en '+a.together+' de '+a.opps+' partidos con disponibilidad de ambos acreditada.'));
       if(a.absent)body.append(node('p','Cuando faltó '+short+' por una baja confirmada, '+sub+' fue titular en '+a.fills+' de '+a.absent+' partidos con participación o convocatoria acreditada.'));
       if(a.swaps)body.append(pair('Cambios directos registrados',a.swaps));
       if(a.label==='cover')body.append(node('p','El relevo es provisional. Las próximas decisiones con ambos disponibles pueden cambiar la jerarquía.'));
     }
     dialog.replaceChildren(body);
     if(!dialog.open)dialog.showModal();
     dialog.scrollTop=0;close.focus({preventScroll:true});
   }
   const cap=node('div',null,'rx-title');
   cap.append(node('h3','Once tipo'),node('strong',data.shape));
   const pitch=node('div',null,'rx-field');pitch.setAttribute('aria-label','Titulares habituales y alternativas');
   const mark=node('div',null,'rx-lines');mark.setAttribute('aria-hidden','true');mark.append(node('i'),node('i'),node('i'));pitch.append(mark);
   let cursor=0;
   for(const count of [1,...data.shape.split('-').map(Number)]){
     const line=node('div',null,'rx-row');
     for(const id of data.xi.slice(cursor,cursor+count)){
       const p=ps[id],candidate=alternatives(p).find(a=>a.label!=='tactical'),alt=candidate?.id,alternate=ps[alt];
       const label=['Ver ficha de '+name(id),labels[p.state][1],p.role,health(p),alt&&(limited(candidate)?'Posible alternativa ':'Alternativa ')+name(alt),alt&&health(alternate)];
       const b=button('rx-person',label.filter(Boolean).join('. '),()=>open(id));
       b.setAttribute('aria-haspopup','dialog');
       const head=node('span',null,'rx-faces');head.append(portrait(id),marker(p.state));
       if(health(p)){
         const note=node('span',flag(p),'rx-flag'+(p.health==='doubt'&&!p.ban?' rx-doubt':''));
         note.title=health(p);head.append(note);
         if(p.ban||p.health==='injured')head.classList.add('rx-out');
       }
       if(alt){const extra=node('span',null,'rx-alt');extra.append(portrait(alt));if(ps[alt].state==='temporary')extra.append(marker('temporary'));head.append(extra);}
       head.append(node('span',p.index??'—','rx-value'));
       const caption=node('small');
       if(alt){
         if(health(alternate)){
           const badge=node('span',flag(alternate),'rx-alt-flag'+(alternate.health==='doubt'&&!alternate.ban?' rx-doubt':''));
           badge.title=availability(alternate);caption.append(badge);
         }else caption.append('⇄ ');
         caption.append(name(alt));
       }
       b.append(head,node('strong',name(id)),caption);
       line.append(b);
     }
     cursor+=count;pitch.prepend(line);
   }
   const intro=node('p','Jerarquía de 0 a 100 · '+data.games+' partidos'+(data.newCoach?' con el nuevo técnico':'')+' · Hasta la J'+data.day,'rx-intro');
   if(data.estimated)intro.append(' · Ubicaciones estimadas');
   const hint=node('p','Toca una posición para ver las alternativas y los motivos.','rx-note');
   const legend=group('Estados y criterio de selección'),badges=node('div',null,'rx-grid');
   for(const s of Object.keys(labels))badges.append(tag(s));
   legend.append(badges,node('p','El índice resume las decisiones del técnico. Se valoran los partidos con el competidor disponible (40 %), el historial (20 %), los cinco recientes (20 %), los minutos (10 %) y la continuidad (10 %). El peso se reparte entre los datos conocidos.'),
     node('p','Se excluyen las bajas confirmadas. Los partidos se ordenan por fecha real. La forma del equipo se estima con las actas y posiciones disponibles. El índice no expresa una probabilidad de jugar.'));
   if(data.fields)legend.append(node('p','Se contrastaron '+data.fields+' dibujos confirmados de FutbolFantasy en este tramo. Cada puesto se asigna con las posiciones observadas, dando más peso a las recientes. El recuento de la ficha incluye las titularidades con posición verificada de toda la temporada en este club.'));
   const moves=group('Movimientos en la jerarquía · '+data.changed.length);
   for(const {id,from,was} of data.changed){
     const after=data.xi.includes(id),change=was===after?'':after?'Entra en el once tipo':'Sale del once tipo';
     const state=from===ps[id].state?'':labels[from][1]+' → '+labels[ps[id].state][1];
     moves.append(playerLine(id,[change,state].filter(Boolean).join(' · ')));
   }
   if(!data.changed.length)moves.append(node('p','Sin cambios desde el último partido.'));
   const other=Object.keys(ps).filter(id=>!data.xi.includes(id)).sort((a,b)=>ps[b].index-ps[a].index);
   const rest=group('Resto de la plantilla · '+other.length);
   rest.addEventListener('toggle',()=>{if(rest.open)for(const id of other)rest.append(playerLine(id));},{once:true});
   const stamp=node('p','Actualizado el '+new Intl.DateTimeFormat('es',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'America/New_York'}).format(new Date(row.updated_at))+' · Miami','rx-note');
   box.replaceChildren(cap,intro,pitch,hint,moves,rest,legend,stamp,dialog);
 }
 let context,request,observer;
 function stop(){observer?.disconnect();request?.abort();host.querySelector('.rx-section')?.remove();}
 function mount(team){
   stop();
   if(!context||!window.CubanForecastRoundCore?.config.teams.some(t=>t.id===team))return;
   const box=node('section',null,'rx-section');box.setAttribute('aria-label','Once tipo');host.append(box);
   const c=window.CUBAN_LEAGUE_SUPABASE,catalog=context.catalog;
   async function load(){
     observer?.disconnect();
     const controller=request=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
     box.replaceChildren(node('h3','Once tipo'),node('p','Consultando el histórico del club…'));
     try{
       const url=new URL(c.url+'/rest/v1/forecast_regular_xi');
       url.search=new URLSearchParams({select:'team,payload,updated_at',season:'eq.2026-27',team:'eq.'+team,limit:'1'});
       const response=await fetch(url,{headers:{apikey:c.publishableKey},cache:'no-store',signal:controller.signal});
       if(!response.ok)throw Error();
       const [row]=await response.json();
       if(!box.isConnected||controller!==request)return;
       if(row?.team!==team)throw Error();
       render(box,row,catalog);
     }catch{
       if(!box.isConnected||controller!==request)return;
       const retry=button('rx-retry','Actualizar el once tipo',load);retry.textContent='Reintentar';
       box.replaceChildren(node('h3','Once tipo'),node('p','Histórico del club no disponible.'),retry);
     }finally{clearTimeout(timer)}
   }
   if(!window.IntersectionObserver)return load();
   observer=new IntersectionObserver(entries=>{if(box.isConnected&&entries.some(e=>e.isIntersecting))load();},{rootMargin:'450px'});
   observer.observe(box);
 }
 document.addEventListener('forecast:loading',()=>{context=null;stop();});
 document.addEventListener('forecast:loaded',e=>{context=e.detail;mount(context.selected);});
 document.addEventListener('forecast:team-selected',e=>queueMicrotask(()=>{
   if(context&&document.body.dataset.section==='forecasts'&&document.body.dataset.forecastView!=='history')mount(e.detail.team);
 }));
})();
