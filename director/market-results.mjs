import {guideView,bindGuide} from './market-guide.mjs?v=320';
import {impact} from './market-impact.mjs?v=319';
import {icon} from './views.mjs?v=293';

const known=Number.isFinite;
const fmt=(n,d=1)=>known(n)?n.toLocaleString('es-ES',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const money=n=>known(n)?n.toLocaleString('es-ES',{useGrouping:'always'})+' €':'—';
const short=n=>known(n)?Math.abs(n)<10000&&n!==0?money(n):fmt(n/1e6,2)+' M':'—';
const diff=(a,b)=>known(a)&&known(b)?a-b:null;
const gap=(n,unit='')=>!known(n)?'<span title="Sin comparación completa">—</span>':
  '<span class="mir-'+(Math.abs(n)<.005?'even':n>0?'up':'down')+'">'+
  (n>=.005?'+':'')+fmt(Math.abs(n)<.005?0:n,Math.abs(n)<.1&&n!==0?2:1)+unit+'</span>';
const line=(name,value)=>'<div class="mir-line"><span>'+name+'</span><b>'+value+'</b></div>';
const fold=(k,title,body)=>'<details class="mir-fold"><summary>'+icon(k)+title+'</summary>'+body+'</details>';
const full=p=>[p.xi,...(p.weeks||[])];
const names=(players,esc)=>players.map(q=>esc(q.name)).join(' + ');
const caption=(p,esc)=>names(p.adds,esc)||(p.sold?'Vender a '+esc(p.sold.name):'Sin nuevas compras');
const face=(q,ui)=>'<span class="dd-face" data-mir-pos="'+ui.escape(q.position)+'">'+ui.portrait(q)+'</span>';
const captain=(xi,esc)=>xi?.captain?esc(xi.captain.name)+(known(xi.captain.mult)?' ×'+fmt(xi.captain.mult,Number.isInteger(xi.captain.mult)?0:1):''):'Sin confirmar';
const risk=(p,esc)=>'<span class="mir-risk" data-level="'+esc(p.risk)+'">Riesgo '+esc(p.risk?.toLowerCase()||'sin datos')+'</span>';
const period=o=>o.horizon>1?'J'+o.day+'–J'+(o.day+o.horizon-1):'J'+o.day;

function explain(p,o){
  if(!known(p.sum))return 'Faltan datos para proyectar el periodo completo.';
  const best=Math.max(...o.plans.map(x=>x.sum??-Infinity));
  if(p===o.plans[0]&&best>p.sum+.005){
    const top=o.plans.find(x=>x.sum===best);
    const reason=top.risk!==p.risk?'reducir el riesgo':top.fragile?.length>p.fragile?.length?'cubrir mejor las bajas':
      top.sold&&!p.sold?'evitar otra venta':top.net>p.net?'ahorrar '+short(top.net-p.net):'mantener más alternativas';
    return 'Cedes '+fmt(best-p.sum,2)+' pts frente al máximo para '+reason+'.';
  }
  if(!p.adds.length&&!p.sold)return 'Con estos filtros conviene conservar el dinero.';
  const extra=diff(p.sum,o.actual?.sum);
  if(known(extra))return 'Frente a tu plantilla actual, este plan '+(Math.abs(extra)<.005?'iguala la proyección.':
    (extra>0?'suma ':'pierde ')+fmt(Math.abs(extra),2)+' pts en '+period(o)+'.');
  return o.actual?'Solo se comparan periodos con datos completos.':'Con este plan vuelves a tener un once completo.';
}

function baselines(p,o){
  const rows=[['Original',o.initial],['Tras las bajas',o.after],['Actual',o.actual],...(!o.samePool?[['Sin más compras',o.stay]]:[]),['Con este plan',p]];
  return '<div class="mir-scenarios"><div><span>Plantilla</span><span>J'+o.day+'</span>'+
    (o.horizon>1?'<span>'+period(o)+'</span>':'')+'<span>vs. original</span></div>'+
    rows.map(([label,a])=>'<div><span>'+label+'</span><b>'+fmt(a?.total)+'</b>'+
      (o.horizon>1?'<b>'+fmt(a?.sum)+'</b>':'')+'<b>'+gap(diff(a?.sum,o.initial?.sum))+'</b></div>').join('')+
    '</div><small>Se recalculan once y capitán en cada jornada. La última columna compara el periodo completo.'+
    (rows.some(([,a])=>!known(a?.sum))?' La raya indica un once incompleto o datos insuficientes.':'')+'</small>'+
    (o.horizon>1?'<div class="mir-scenarios mir-weekly"><div><span>Jornada</span><span>Original</span><span>Plan</span><span>Diferencia</span></div>'+
      full(p).map((week,i)=>{
        const base=o.initial&&full(o.initial)[i]?.total;
        return '<div><span>J'+(o.day+i)+'</span><b>'+fmt(base)+'</b><b>'+fmt(week?.total)+'</b><b>'+gap(diff(week?.total,base))+'</b></div>';
      }).join('')+'</div>':'');
}

function recovery(p,o,esc){
  if(!o.lostNames&&!o.gainedNames)return '';
  const origin=o.lostNames?'Con '+esc(o.lostNames):'Antes de fichar a '+esc(o.gainedNames);
  const loss=diff(o.initial?.sum,o.after?.sum);
  const net=diff(p.sum,o.initial?.sum);
  let text=origin+' · '+(known(net)?fmt(o.initial.sum)+' pts':'Sin once comparable');
  if(known(loss)&&loss>.05&&known(net)){
    const earned=p.sum-o.after.sum;
    text+='<small>'+(earned>=0?'Recuperas '+fmt(earned)+' pts frente al equipo tras las bajas. ':'El plan pierde '+fmt(-earned)+' pts más tras las bajas. ')+
      (Math.abs(net)<.05?'Igualas el original.':net>0?'Superas el original por '+fmt(net)+' pts.':'Te faltan '+fmt(-net)+' pts para igualar el original.')+'</small>';
  }
  return '<div class="mir-recovery">'+text+(o.rewind?'<small>Simulación alternativa sin la compra previa de '+esc(o.gainedNames)+'.</small>':'')+'</div>';
}

function outlook(p,o,esc){
  const {notes=[],cases=[]}=p.outlook||{};
  if(!notes.length)return '';
  const mult=n=>'×'+fmt(n,Number.isInteger(n)?0:1);
  const assumptions=[],details=[];
  const add=(name,summary,explanation,manual)=>{
    const who='<b>'+esc(name)+'</b>';
    assumptions.push('<div>'+who+' · '+summary+(manual?' (manual)':'')+'</div>');
    if(explanation)details.push('<small>'+who+' · '+explanation+'</small>');
  };
  for(const {name,back,price,watch,pending} of notes){
    if(pending)details.push('<small><b>'+esc(name)+'</b> · Sin regreso proyectado. Falta un plazo útil, una fecha de partido o historial suficiente. Puedes probar una jornada si hay historial.</small>');
    if(back){
      const day=back.day;
      const within=day<o.day+o.horizon&&day<=38;
      const text=within?'Posible regreso en J'+fmt(day,0):'Sin regreso en '+period(o);
      const weights=within&&known(back.opening)&&known(back.rate)?
        'Si reaparece, estimamos un '+fmt(back.opening*100,0)+' % de titularidad en ese partido'+
          (day+1<o.day+o.horizon?' y un '+fmt(back.rate*100,0)+' % después':'')+'.':'';
      const sample=within&&back.sample?.n>=20&&known(back.sample.starts)?
        'Tras dos o más ausencias, los titulares habituales salieron de inicio en '+fmt(back.sample.starts,0)+' de '+fmt(back.sample.n,0)+' regresos.':'';
      add(name,text,[!back.manual&&back.detail?esc(back.detail):'',weights,sample].filter(Boolean).join(' '),back.manual);
    }
    if(price){
      const change=price.from===price.to?mult(price.to):mult(price.from)+' → '+mult(price.to);
      const margin=!price.manual&&price.gap>0?' · A '+money(price.gap)+' del cambio':'';
      const value=price.manual?'Valor simulado de '+money(price.value)+'.':
        (known(price.delta)?'El cálculo usa una variación diaria de '+(price.delta>0?'+':'')+money(price.delta)+'. ':'')+
        'El multiplicador se fija al comenzar cada jornada.';
      add(name,change+' desde J'+fmt(price.day,0)+margin,value,price.manual);
    }else if(watch){
      add(name,'Mantiene '+mult(watch.from)+' · A '+money(watch.gap)+' del '+mult(watch.to),
        'Faltan datos para anticipar el cambio de valor.');
    }
  }
  const pending=notes.filter(q=>q.pending);
  if(pending.length)assumptions.push('<div>Sin fecha de vuelta calculable · '+pending.map(q=>esc(q.name)).join(', ')+'</div>');
  if(!assumptions.length)return '';
  const table=(style,label,fields,rows)=>'<div class="'+style+'" role="table" aria-label="'+label+'">'+
    '<div role="row">'+fields.map(f=>'<span role="columnheader">'+f+'</span>').join('')+'</div>'+
    rows.map(([title,...values])=>'<div role="row"><span role="rowheader">'+title+'</span>'+
      values.map(v=>'<b role="cell">'+v+'</b>').join('')+'</div>').join('')+'</div>';
  const scenarios=cases.length?'<small>Los mismos fichajes en '+period(o)+'. La diferencia se calcula frente al original de cada escenario.</small>'+
    table('mir-alternatives','Puntos previstos por escenario',['Escenario','Original','Plan','Dif.'],
      [{label:'Este cálculo',base:o.initial?.sum,sum:p.sum},...cases].map(({label,base,sum})=>
        [esc(label),fmt(base),fmt(sum),gap(diff(sum,base))])):'';
  const original=o.initial?full(o.initial):[];
  const captains=table('mir-captains','Capitanes previstos por jornada',['Capitán','Original','Plan'],
    full(p).map((xi,i)=>['J'+(o.day+i),captain(original[i],esc),captain(xi,esc)]));
  return '<section class="mir-outlook"><strong>Supuestos del plan</strong>'+assumptions.join('')+
    fold('chart',cases.length?'¿Y si cambia el pronóstico?':'Ver detalles y capitanes',
      scenarios+captains+details.join('')+'<small>Puedes probar otros valores en «Regresos y valor del capitán».</small>')+'</section>';
}

function lineup(p,o,index,ui){
  const {escape:esc}=ui,xi=full(p)[index],prev=o.actual&&full(o.actual)[index];
  if(!xi)return '<p>Sin once comparable en esta jornada.</p>';
  const changes=(a,b)=>a.lineup.filter(q=>!b.lineup.some(s=>s.id===q.id));
  const arrivals=prev?changes(xi,prev):[],departures=prev?changes(prev,xi):[];
  return '<div class="mir-line"><b>'+esc(xi.formation)+'</b><span>Capitán · '+captain(xi,esc)+'</span></div>'+
    (arrivals.length?'<p>En el nuevo once, '+names(arrivals,esc)+' '+(arrivals.length===1?'entra':'entran')+' por '+names(departures,esc)+'.</p>':'')+
    '<div class="mir-xi">'+xi.lineup.map(q=>{
      const cap=q.id===xi.captain?.id,extra=cap?xi.captain.extra:0;
      return '<div>'+face(q,ui)+'<span><small>'+esc(q.position)+(cap?' · Capitán':'')+'</small><b>'+esc(q.name)+'</b></span>'+
        '<strong>'+fmt(known(q.base)&&known(extra)?q.base+extra:null)+'</strong></div>';
    }).join('')+'</div>'+line('Total con capitán',fmt(xi.total,2)+' pts');
}

function breakdown(p,o,esc){
  return line('Disponible tras reservar',money(o.budget))+(p.sold?line('Venta de '+esc(p.sold.name),'+'+money(p.income)):'')+
    p.adds.map((q,i)=>{
      const limit=p.bidLimits?.find(b=>b.id===q.id);
      const starts=full(p).filter(x=>x?.lineup.some(u=>u.id===q.id)).length;
      return '<div class="mir-deal">'+line(esc(q.name),'−'+money(q.cost))+
        '<small>'+esc(q.club)+' · '+(q.replay?'Compra anterior':q.free?'Libre · puja estimada':'Cláusula de '+esc(q.owner||'otro equipo'))+
        (known(q.probability)?' · '+fmt(q.probability,0)+' % titular en J'+o.day:'')+'</small>'+
        '<small>En tu once previsto en '+starts+' de '+o.horizon+' jornadas.</small>'+
        (limit?line(limit.cashOnly?'Límite de saldo':'Tope de puja orientativo',money(limit.limit))+'<small>'+esc(limit.reason)+'</small>':'')+
        '<button type="button" data-mir-skip="'+i+'" aria-label="'+esc(q.name)+' no disponible. Buscar alternativa">No disponible · buscar otra opción</button></div>';
    }).join('')+line('Gasto neto',money(p.net))+line('Saldo libre final',money(p.remaining))+
    '<small>Confirma precios, protecciones, plazos y subastas en Mister antes de actuar.</small>';
}

function simulation(p,o,ui){
  const {escape:esc}=ui;
  const v=impact(ui.r,p,o.initial,{now:ui.now});
  return (known(v.win)?line('Supera al original en simulaciones',fmt(v.win*100,0)+' %')+
    '<small>'+fmt(v.trials,0)+' simulaciones · estimación sin calibrar</small>':'')+
    (v.reason?'<p>'+esc(v.reason)+'</p>':'')+
    (p.rotation?.length&&known(p.low)&&known(p.high)&&o.horizon>1?
      '<p>Si los fichajes con riesgo de rotación pasan de ausentes a titulares en las jornadas posteriores, el total pasa de '+fmt(p.low)+' a '+fmt(p.high)+' pts.</p>':'')+
    (v.rivals?.length?'<h4>Rivales sin reinvertir el cobro</h4>'+v.rivals.map(b=>line(esc(b.name),money(b.income))+
      '<small>'+b.players.map(esc).join(' + ')+' · '+(known(b.loss)?'Cambio en puntos del rival '+gap(-b.loss):'Sin once comparable')+'</small>').join(''):'');
}

function renderPlan(p,o,ui,guide){
  const {escape:esc}=ui;
  const metric=(label,value)=>'<div><small>'+label+'</small><b>'+value+'</b></div>';
  return '<div class="mir-heading"><b>'+icon(p===o.plans[0]?'star':'chart')+esc(p.title)+'</b>'+risk(p,esc)+'</div>'+
    '<small class="mir-reason">'+esc(p.riskReason)+'</small>'+
    (p.sold?'<p>Venta adicional de '+esc(p.sold.name)+' por '+short(p.income)+'.</p>':'')+
    (p.adds.length?p.adds.map(q=>'<div class="mir-sign">'+face(q,ui)+'<div><b>'+esc(q.name)+'</b><small>'+esc(q.position)+' · '+
      (q.replay?'Compra anterior':q.free?'Libre · puja':'Cláusula · '+esc(q.owner||q.club))+'</small>'+(q.oneAway?'<small>4 amarillas · Riesgo de sanción</small>':'')+'</div><strong>'+short(q.cost)+'</strong></div>').join(''):'<h4>Sin nuevas compras</h4>')+
    '<div class="mir-metrics">'+metric(period(o)+' · pts',fmt(p.sum))+metric('vs. original',gap(diff(p.sum,o.initial?.sum)))+
      metric('vs. actual',gap(diff(p.sum,o.actual?.sum)))+'</div>'+
    recovery(p,o,esc)+outlook(p,o,esc)+'<div class="mir-balance">'+line('Gasto neto',short(p.net))+line('Te queda',short(p.remaining))+'</div>'+
    '<p class="mir-why">'+explain(p,o)+'</p>'+
    '<div class="mir-actions"><button type="button" data-mir-edit>'+icon('sim')+'Editar plan</button>'+
    '<button type="button" data-mir-save title="Descargar archivo para revisar después">'+icon('report')+'Guardar plan</button></div>'+
    (guide?.html||'')+fold('chart','Antes y después',baselines(p,o))+
    fold('shirt','Ver once y capitán','<label>Jornada<select data-mir-week>'+full(p).map((xi,i)=>
      '<option value="'+i+'">J'+(o.day+i)+' · '+fmt(xi?.total)+' pts</option>').join('')+'</select></label><div data-mir-xi></div>')+
    fold('balance','Dinero y pujas',breakdown(p,o,esc))+
    fold('flag','Simulación y rivales','<div data-mir-impact></div>');
}

function comparison(a,b,o,esc){
  const row=(title,fn)=>'<div><span>'+title+'</span><b>'+fn(a)+'</b><b>'+fn(b)+'</b></div>';
  return '<div class="mir-table">'+row('Fichajes',p=>caption(p,esc))+
    (a.sold||b.sold?row('Otra venta',p=>esc(p.sold?.name||'—')):'')+
    row(period(o)+' · pts',p=>fmt(p.sum,2))+row('vs. original',p=>gap(diff(p.sum,o.initial?.sum)))+
    row('vs. actual',p=>gap(diff(p.sum,o.actual?.sum)))+row('Gasto neto',p=>short(p.net))+
    row('Te queda',p=>short(p.remaining))+row('Riesgo',p=>esc(p.risk))+
    row('Capitán J'+o.day,p=>captain(p.xi,esc))+row('Esquema',p=>esc(p.xi.formation))+
    (o.horizon>1?Array.from({length:o.horizon},(_,i)=>row('J'+(o.day+i),p=>fmt(full(p)[i]?.total))).join(''):'')+'</div>';
}

export function showResults(host,o,ui){
  const {plans,day}=o,{escape:esc}=ui;
  const guideFor=p=>guideView(p,o,{esc,short,money,fmt,gap,icon});
  const apply=ui.tryPlan||ui.edit;
  if(!plans.length){
    host.innerHTML='<p role="status">'+esc(o.message||'No hay un plan viable con estos filtros. Revisa el saldo, las bajas y los fichajes fijados.')+'</p>';
    const guide=guideFor(null);
    if(guide){
      host.insertAdjacentHTML('beforeend','<div class="mir-main">'+guide.html+'</div>');
      bindGuide(host,guide,apply);
    }
    return;
  }
  const options=plans.map((p,i)=>'<option value="'+i+'">'+esc(p.title)+'</option>').join('');
  host.innerHTML='<div class="mir-main"><div class="mir-feature" tabindex="-1"></div>'+
    (plans.length<2?'':'<div class="mir-options"><h4>Elige un plan · '+period(o)+'</h4>'+
    plans.map((p,i)=>'<button type="button" data-mir-plan="'+i+'"><span class="mir-faces">'+p.adds.map(q=>face(q,ui)).join('')+'</span>'+
      '<span><small>'+esc(p.title)+'</small><b>'+caption(p,esc)+'</b></span><span class="mir-tally">'+fmt(p.sum)+' pts<small>'+short(p.net)+'</small></span>'+
      '<span class="mir-option-risk">'+risk(p,esc)+'<small>'+esc(p.riskReason)+'</small></span></button>').join('')+
    fold('swap','Comparar dos planes','<div class="mir-pair"><label>Plan A<select>'+options+'</select></label><label>Plan B<select>'+options+'</select></label></div><div data-mir-compare></div>')+'</div>')+
    '</div><small class="mir-foot">'+(o.count===1?'1 plan evaluado':fmt(o.count,0)+' planes evaluados')+' · '+(o.approximate?'Búsqueda acotada. ':'')+
    (o.locked?'Plazo de cláusulas cerrado. ':'')+'Proyecciones con capitán desde J'+day+'.</small>';
  const main=host.querySelector('.mir-main'),feature=main.querySelector('.mir-feature');
  main.addEventListener('error',e=>{
    const el=e.target.closest?.('[data-mir-pos]');
    if(el)el.textContent=el.dataset.mirPos;
  },true);
  const buttons=[...main.querySelectorAll('[data-mir-plan]')];
  const selects=[...main.querySelectorAll('.mir-pair select')];
  function compare(i,index){
    const j=1-i;
    if(+selects[j].value===index)selects[j].value=String((index+1)%plans.length);
    selects[i].value=String(index);
    main.querySelector('[data-mir-compare]').innerHTML=comparison(...selects.map(s=>plans[+s.value]),o,esc);
  }
  function pick(index){
    const p=plans[index];
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
    const guide=guideFor(p);
    feature.innerHTML=renderPlan(p,o,ui,guide);
    bindGuide(feature,guide,apply);
    feature.querySelector('[data-mir-save]').onclick=()=>ui.save(p,o.initial);
    feature.querySelector('[data-mir-edit]').onclick=()=>ui.edit(p);
    feature.querySelectorAll('[data-mir-skip]').forEach(button=>{
      button.onclick=()=>ui.exclude(p.adds[+button.dataset.mirSkip].id);
    });
    const week=feature.querySelector('[data-mir-week]'),xi=feature.querySelector('[data-mir-xi]');
    week.onchange=()=>{xi.innerHTML=lineup(p,o,+week.value,ui);};
    xi.parentElement.ontoggle=()=>{if(!xi.hasChildNodes())week.onchange();};
    const sim=feature.querySelector('[data-mir-impact]');
    sim.parentElement.ontoggle=()=>{if(!sim.hasChildNodes()&&sim.parentElement.open)sim.innerHTML=simulation(p,o,ui);};
    if(selects.length)compare(0,index);
  }
  buttons.forEach((button,i)=>{
    button.onclick=()=>{
      pick(i);
      feature.focus({preventScroll:true});
      feature.scrollIntoView?.({block:'nearest'});
    };
  });
  selects.forEach((select,i)=>{select.onchange=()=>compare(i,+select.value);});
  pick(0);
}
