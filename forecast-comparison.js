/* Official XIs are validated on the server. Only Predicted11 is optional. */
((root)=>{
 'use strict';
 const names={cuban:'Cuban League',futbolfantasy:'FútbolFantasy',comuniate:'Comuniate',jornadaperfecta:'Jornada Perfecta',predicted11:'Predicted11'};
 const required=Object.keys(names).filter(key=>key!=='predicted11');
 function rank(rows,mode,day,team){
  const matches=new Map();
  for(const [kind,j,id,source,hits,at] of rows){
   if(mode!==kind||(day&&day!==j)||(team&&team!==id))continue;
   if(!Object.hasOwn(names,source)||!Number.isInteger(hits)||hits<0||hits>11||!Number.isFinite(Date.parse(at)))throw Error('Datos de eficacia inválidos');
   const key=j+'/'+id;
   if(!matches.has(key))matches.set(key,new Map());
   const m=matches.get(key);
   if(m.has(source))throw Error('Pronóstico repetido');
   m.set(source,{hits,at});
  }
  const common=[...matches.values()].filter(m=>required.every(key=>m.has(key)));
  const list=Object.entries(names).map(([key,name])=>{
   const sample=common.filter(m=>m.has(key));
   const hits=sample.reduce((sum,m)=>sum+m.get(key).hits,0);
   return {key,name,hits,coverage:sample.length,at:sample.length===1?sample[0].get(key).at:null};
  });
  // Compare rates across different sample sizes. Prefer more coverage on ties.
  list.sort((a,b)=>b.hits*a.coverage-a.hits*b.coverage||b.coverage-a.coverage);
  return {list,common:common.length,total:matches.size};
 }
 if(typeof module!=='undefined'&&module.exports){module.exports={rank};return}
 const el=(tag,cls,label)=>{const n=document.createElement(tag);n.className=cls;if(label!=null)n.textContent=label;return n};
 const date=v=>new Date(v).toLocaleString('es-US',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'America/New_York'});
 let pending=null,mode='round',allDays=false,oneClub=false,expanded=true,last,waiting,revision=0;
 async function show(host,day,team,title,seq,signal){
  if(!host)return;
  const current=++revision;
  if(!day){last=null;host.replaceChildren();return}
  if(last!==seq){
   last=seq;
   host.replaceChildren(el('p','fcmp-note','Consultando la eficacia de las fuentes…'));
   const config=root.CUBAN_LEAGUE_SUPABASE;
   waiting=fetch(config.url+'/rest/v1/rpc/forecast_comparison',{headers:{apikey:config.publishableKey},cache:'no-store',
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])}).then(r=>{if(!r.ok)throw Error();return r.json()});
  }
  try{
   const data=await waiting;
   if(!data.rounds?.some(r=>r[0]===day)){
    const config=root.CUBAN_LEAGUE_SUPABASE;
    pending=await fetch(config.url+'/rest/v1/rpc/forecast_comparison_status',{headers:{apikey:config.publishableKey},cache:'no-store',
     signal:AbortSignal.any([signal,AbortSignal.timeout(5200)])}).then(r=>r.ok?r.json():[]).then(rows=>rows.find(x=>x.day===day)).catch(()=>null);
   }
   if(current!==revision||signal.aborted)return;
   function draw(){
    const {list,common,total}=rank(data.scores,mode,allDays?null:day,oneClub?team:null);
    const round=data.rounds?.find(x=>x[0]===day),label=allDays?'Acumulado':'J'+day;
    const card=el('details','fcmp'),summary=el('summary','fcmp-head');
    card.open=expanded;card.addEventListener('toggle',()=>{if(card.isConnected)expanded=card.open});
    summary.append(el('strong','','Eficacia por fuente'),el('span','',label+' · '+(mode==='round'?'Mister':'Por partido')));
    card.append(summary);
    const part=el('div','fcmp-panel');
    function options(labels,selected,change){
     const group=el('div','fcmp-tabs');
     labels.forEach((t,i)=>{
      const b=el('button','',t);b.type='button';b.setAttribute('aria-pressed',String(i===selected));
      b.addEventListener('click',()=>{change(i);draw()});group.append(b);
     });part.append(group);
    }
    options(['Cierre de Mister','Por partido'],mode==='round'?0:1,i=>mode=i?'game':'round');
    const filters=el('div','fcmp-filters');
    for(const [active,label,flip] of [[allDays,'Acumulado',()=>allDays=!allDays],[oneClub,'Solo '+title,()=>oneClub=!oneClub]]){
     const btn=el('button','',label);btn.type='button';btn.setAttribute('aria-pressed',String(active));btn.addEventListener('click',()=>{flip();draw()});filters.append(btn);
    }
    part.append(filters);
    if(!allDays&&mode==='round'&&round)part.append(el('p','fcmp-note','Primer partido · '+date(round[1])+' Miami'+(round[2]?' · Reconstrucción histórica':'')));
    if(!allDays&&mode==='round'&&!round&&pending?.day===day&&Number.isFinite(Date.parse(pending.deadline))){
     part.append(el('p','fcmp-note','Cierre '+(pending.sealed?'registrado':'previsto')+' · '+date(pending.deadline)+' Miami'));
    }
    const table=el('table','fcmp-table'),tr=table.createTHead().insertRow();
    for(const h of ['Fuente','Aciertos','Eficacia'])tr.append(el('th','',h));
    const body=table.createTBody();
    for(const x of list){
     const row=body.insertRow(),name=el('th','',x.name);
     name.scope='row';if(x.key==='cuban')row.className='fcmp-ours';
     if(x.at)name.append(el('small','',date(x.at)));
     if(x.coverage<common)name.append(el('small','',x.coverage+' de '+common+' disponibles'));
     const possible=11*x.coverage;
     row.append(name,el('td','',possible?x.hits+'/'+possible:'—'),
      el('td','',possible?(x.hits*100/possible).toFixed(2).replace('.',',')+' %':'—'));
    }
    part.append(table,el('p','fcmp-note',total?'Onces incluidos · '+common+' de '+total:'Pendiente de onces oficiales definitivos.'));
    const why=el('details','fcmp-why');
    why.append(el('summary','','Cómo se compara'),el('p','',mode==='round'?
     'Último once publicado por Cuban League y última lectura válida de cada fuente antes del primer partido. Las lecturas directas se cierran dos horas antes del encuentro de cada club para evitar onces oficiales. El historial anterior a la activación se reconstruye con las capturas guardadas.':
     'Última publicación válida de cada club antes del cierre preventivo de su partido, con las fuentes que acompañaban a esa publicación.'),
     el('p','','Se incluyen los onces con pronósticos de Cuban League, FútbolFantasy, Comuniate y Jornada Perfecta. Predicted11 solo puntúa cuando también hay un pronóstico válido del líder del club. Cada porcentaje se calcula sobre los onces evaluados para esa fuente. Las horas son de Miami.'));
    part.append(why);card.append(part);host.replaceChildren(card);
   }
   draw();
  }catch{if(current===revision&&!signal.aborted)host.replaceChildren(el('p','fcmp-note','Comparativa sin verificar. Pulsa Actualizar para reintentar.'))}
 }
 root.CubanComparison={show};
})(globalThis);
