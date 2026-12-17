// The worker returns compact comparisons. Only one panel is visible at a time.
const positions={PT:'Portería',DF:'Defensa',MC:'Mediocampo',DL:'Delantera'};
export function guideView(p,o,{esc,short,money,fmt,gap,icon}){
  const {steps=[],notes=[]}=p?.guide||{};
  const radar=o.scout;
  if(!steps.length&&!radar)return '';
  const actions=[];
  const tryIt=(adds,label,sold=p?.sold,income=p?.income)=>{
    if(!adds.length)return '';
    const index=actions.push({adds,sold,income})-1;
    return '<button type="button" data-mg-try="'+index+'">'+esc(label)+'</button>';
  };
  const row=(a,b)=>'<div class="mg-row"><b>'+a+'</b><strong>'+b+'</strong></div>';
  const small=s=>'<small>'+s+'</small>';
  const item=html=>'<div class="mg-item">'+html+'</div>';
  const trial=(s,x)=>[...p.adds.filter(q=>q.id!==s.id),...(x?[x]:[])];
  const savings=(s,x)=>s.cost===x.cost?'mismo precio':
    (s.cost>x.cost?'ahorras ':'cuesta ')+short(Math.abs(s.cost-x.cost))+(s.cost<x.cost?' más':'');
  const order=steps.find(s=>!s.replay&&!s.omit);
  const warning=steps.filter(s=>s.omit).sort((a,b)=>b.cost-a.cost)[0];
  const better=steps.filter(s=>s.better).sort((a,b)=>a.loss-b.loss)[0];
  const title=warning?'Revisa '+esc(warning.name):better?'Alternativa a '+esc(better.name):
    order?'Primero, '+esc(order.name):'Posiciones y capitanes';
  const tabs=[];
  if(steps.length){
    const values=steps.map(s=>{
      const status=s.gain===null?'Completa el once':gap(s.gain,' pts');
      let info=s.without===null?'Sin él falta un once completo para comparar.':
        'Sin él, '+fmt(s.without)+' pts.'+(s.protects?' Protege la cobertura de la plantilla.':'');
      if(s.omit)info+=' Puedes ahorrar '+short(s.cost)+' con una pérdida máxima de un punto y sin empeorar la cobertura.';
      let price='';
      if(s.cap>0){
        price=small('Tope orientativo '+money(s.cap)+' · '+esc(s.reference.name)+' da '+fmt(s.reference.sum)+
          ' pts por ese precio'+(s.reference.free?' si ganas la puja':'')+'.'+(s.cost>s.cap?' La cláusula supera el tope.':''));
      }else if(s.cap===null&&!s.free&&!s.replay)price=small('Sin sustituto comparable para estimar un tope.');
      return item(row(esc(s.name),status)+small(info)+price+
        (s.omit?tryIt(trial(s),'Probar sin '+s.name):''));
    }).join('');
    tabs.push(['Aporte',small('Quitamos un fichaje cada vez y volvemos a elegir once y capitán. Los aportes no se suman.')+
      values+notes.map(n=>small(esc(n))).join('')+
      small('El tope de cláusula usa el sustituto más barato que pierde como máximo un punto y conserva riesgo y cobertura. Los importes de libres son estimaciones.')]);
    const option=(s,x,text)=>small(text+' · '+esc(x.name)+' · '+short(x.cost)+(x.free?' en puja':'')+
      ' · '+gap(x.sum-p.sum,' pts')+' · '+savings(s,x)+'. Riesgo '+esc(x.risk.toLowerCase())+
      (x.warning?' · '+esc(x.warning):'')+'.')+tryIt(trial(s,x),'Probar a '+x.name+' por '+s.name);
    const route=steps.map((s,i)=>{
      const count=s.alternatives;
      const substitutes=!count?'Sin relevo equivalente':count===1?'1 relevo equivalente':count+' relevos equivalentes';
      return item(row((i+1)+'. '+esc(s.name),short(s.cost))+
        small((s.replay?'Compra anterior simulada':s.free?'Confirma el plazo de la puja':'Cláusula')+' · '+substitutes+
          (s.reserve?' · Guarda '+short(s.reserve)+' para el resto.':'.'))+
        (s.backup?option(s,s.backup,'Plan B'):small('No hay un relevo viable con las demás compras.'))+
        (s.upside?option(s,s.upside,'Más puntos'):''));
    }).join('');
    tabs.push(['Orden y plan B',small((p.sold?'Primero confirma la venta de '+esc(p.sold.name)+' por '+money(p.income)+'. ':'')+
      'Confirma los cobros y los plazos en Mister. Priorizamos las compras con menos relevos y dejamos las opcionales al final.')+
      route+small('Un relevo equivalente mantiene el riesgo y la cobertura y pierde como máximo un punto. Cada cambio se calcula por separado. Si pruebas dos, vuelve a comparar.')]);
  }
  if(radar){
    const {positions:rows,captains,missing}=radar;
    const solo=x=>tryIt([x],'Probar solo a '+x.name,null,0);
    const lead=missing.length?'Puedes completar el once con un fichaje en '+missing.map(pos=>positions[pos]).join(' o ').toLowerCase()+'.':
      !Number.isFinite(o.stay?.sum)?'Una sola compra no basta para completar el periodo con este saldo.':
      !rows.length?'Ninguna alta individual asequible suma puntos con estos filtros.':'Mayor mejora por puesto';
    tabs.push(['Explorar',small('Comparamos una compra a la vez, sin incluir las compras fijas ni la venta opcional.')+
      '<b class="mg-heading">'+lead+'</b>'+
      rows.map(q=>item(row(positions[q.position]+' · '+esc(q.name),gap(q.gain,' pts'))+
        small(short(q.cost))+solo(q))).join('')+
      (captains.length?'<b class="mg-heading">Futuros capitanes</b>'+
        small('Solo el bonus extra respecto al capitán de cada jornada. Ya está incluido en la mejora del once.')+
        captains.map(q=>item(row(esc(q.name),gap(q.bonusGain,' pts'))+small(short(q.cost)+' · Capitán en '+q.weeks+
          ' de '+o.horizon+' · '+esc(q.trend))+small(esc(q.reason))+solo(q))).join(''):'')]);
  }
  const selected=better&&!warning?1:0;
  const html='<details class="mir-fold mi-guide"><summary>'+icon('chart')+'<span>Claves del plan<small>'+title+'</small></span></summary>'+
    (tabs.length>1?'<div class="mg-tabs" role="group" aria-label="Claves del plan">'+tabs.map(([name],i)=>
      '<button type="button" data-mg-tab="'+i+'" aria-pressed="'+(i===selected)+'">'+name+'</button>').join('')+'</div>':'')+
    tabs.map(([,body],i)=>'<section data-mg-page="'+i+'"'+(i===selected?'':' hidden')+'>'+body+'</section>').join('')+'</details>';
  return {html,actions};
}
export function bindGuide(host,guide,edit){
  if(!guide)return;
  const tabs=host.querySelectorAll('[data-mg-tab]');
  tabs.forEach(b=>b.onclick=()=>{
    tabs.forEach(t=>t.setAttribute('aria-pressed',String(b===t)));
    host.querySelectorAll('[data-mg-page]').forEach(x=>x.hidden=x.dataset.mgPage!==b.dataset.mgTab);
  });
  host.querySelectorAll('[data-mg-try]').forEach(b=>b.onclick=()=>edit(guide.actions[+b.dataset.mgTry]));
}
