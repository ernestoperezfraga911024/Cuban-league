import {euros,factor} from './core.mjs?v=318';

const fmt=n=>String(n/1e6).replace('.',',');
const mult=n=>'×'+String(factor(n)).replace('.',',');
const clean=s=>String(s).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();

// Only explicit, confirmed assumptions override the automated market outlook.
export function mountFuture(host,r,{escape,signal,onChange}){
  const first=r.round.day,last=Math.min(first+9,38);
  const returns=new Map(),thresholds=new Map();
  const all=[...r.players].sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const people=new Map(all.map(p=>[p.id,p]));
  const injured=all.filter(p=>p.status==='injured'||p.status==='doubt');
  const canReturn=first<last&&injured.length;
  const keys=key=>host.querySelector('[data-mf="'+key+'"]');
  const option=p=>'<option value="'+escape(p.id)+'">'+escape(p.name)+' · '+escape(p.club||p.position)+'</option>';
  const rounds=start=>Array.from({length:last-start+1},(_,i)=>
    '<option value="'+(start+i)+'">J'+(start+i)+'</option>').join('');
  host.innerHTML='<div class="mf-wrap">'+
    '<small>Prueba tus propios supuestos. Solo afectan a las jornadas que compares. Quita un ajuste para volver al cálculo automático.</small>'+
    (canReturn?'<section class="mf-form"><b>Regreso progresivo</b>'+
      '<small>Indica cuándo podría empezar a jugar. Recuperar minutos no garantiza salir de titular.</small>'+
      '<label>Lesionado o en duda<select data-mf="patient"><option value="">Elegir jugador</option>'+injured.map(option).join('')+'</select></label>'+
      '<div class="mf-pair"><label>Desde<select data-mf="returnDay">'+rounds(first+1)+'<option value="39">Sin regreso</option></select></label>'+
      '<button type="button" data-mf="applyReturn" disabled>Aplicar regreso</button></div>'+
      '<div data-mf="returns" aria-live="polite"></div></section>':'')+
    '<section class="mf-form"><b>Valor del capitán</b>'+
      '<small>El valor de mercado al inicio de cada jornada determina el multiplicador. Puedes fijar el de hoy o probar otro en millones.</small>'+
      '<label>Buscar jugador<input type="search" data-mf="query" placeholder="Nombre o club" autocomplete="off" spellcheck="false"></label>'+
      '<select data-mf="player" aria-label="Jugador para simular el valor"></select>'+
      '<div class="mf-pair"><label>Desde<select data-mf="valueDay">'+rounds(first)+'</select></label>'+
      '<label>Valor (M)<input data-mf="value" inputmode="decimal" autocomplete="off" placeholder="5" disabled></label></div>'+
      '<div class="mf-pair"><small role="status" data-mf="bonus"></small>'+
      '<button type="button" data-mf="applyValue" disabled>Fijar valor</button></div>'+
      '<div data-mf="values" aria-live="polite"></div></section></div>';

  function preview(){
    const p=people.get(keys('player').value),value=euros(keys('value').value);
    keys('applyValue').disabled=!p||!(value>0);
    keys('bonus').textContent=!p?'':value>0?'Hoy '+mult(p.value)+' · Simulado '+mult(value):'Introduce un valor positivo en millones.';
  }
  function choose(){
    const id=keys('player').value,p=people.get(id),prior=thresholds.get(id);
    keys('value').disabled=!p;
    keys('value').value=p?fmt(prior?.value??p.value):'';
    keys('valueDay').value=String(prior?.day??first);
    preview();
  }
  function search(){
    const s=clean(keys('query').value);
    const results=all.filter(p=>p.value>0&&(!s||clean(p.name+' '+p.club).includes(s)));
    keys('player').innerHTML='<option value="">'+(results.length?'Elegir jugador':'Sin coincidencias')+'</option>'+results.map(option).join('');
    if(s&&results.length===1)keys('player').value=results[0].id;
    choose();
  }
  function row(kind,id,what){
    const name=escape(people.get(id).name);
    return '<div class="mf-row"><div><b>'+name+'</b><small>'+what+'</small></div>'+
      '<button type="button" data-remove-'+kind+'="'+escape(id)+'" aria-label="Quitar '+(kind==='return'?'regreso':'valor')+' de '+name+'">Quitar</button></div>';
  }
  function render(){
    if(canReturn)keys('returns').innerHTML=[...returns].map(([id,day])=>row('return',id,day===39?'Sin regreso':'Regreso desde J'+day)).join('');
    keys('values').innerHTML=[...thresholds].map(([id,{day,value}])=>row('value',id,'J'+day+' en adelante · '+fmt(value)+' M · '+mult(value))).join('');
  }
  function clearReturn(){
    if(!canReturn)return;
    keys('patient').value='';keys('returnDay').selectedIndex=0;keys('applyReturn').disabled=true;
  }
  function reset(){
    returns.clear();thresholds.clear();clearReturn();keys('query').value='';search();render();
  }
  host.addEventListener('input',ev=>{
    ev.stopPropagation();
    if(ev.target.dataset.mf==='query')search();
    if(ev.target.dataset.mf==='value')preview();
  },{signal});
  host.addEventListener('change',ev=>{
    ev.stopPropagation();
    if(ev.target.dataset.mf==='player')choose();
    if(ev.target.dataset.mf==='patient'){
      const id=keys('patient').value;
      keys('returnDay').value=String(returns.get(id)??first+1);
      keys('applyReturn').disabled=!id;
    }
  },{signal});
  host.addEventListener('click',ev=>{
    const button=ev.target.closest('button');
    if(!button)return;
    ev.stopPropagation();
    const {mf,removeReturn,removeValue}=button.dataset;
    if(mf==='applyReturn'){
      const id=keys('patient').value,day=+keys('returnDay').value;
      if(!injured.some(p=>p.id===id)||!(day===39||(day>first&&day<=last)))return;
      returns.set(id,day);clearReturn();
    }else if(mf==='applyValue'){
      const id=keys('player').value,day=+keys('valueDay').value,value=euros(keys('value').value);
      if(!people.has(id)||!(value>0)||day<first||day>last)return;
      thresholds.set(id,{day,value});keys('query').value='';search();
    }else if(removeReturn&&returns.delete(removeReturn)){
      if(keys('patient').value===removeReturn)clearReturn();
    }else if(removeValue&&thresholds.delete(removeValue)){
      if(keys('player').value===removeValue)choose();
    }else return;
    render();onChange();
  },{signal});
  function restore(state){
    reset();
    for(const [id,day] of state?.returns||[]){
      if(injured.some(p=>p.id===id)&&(day===39||day>first&&day<=last))returns.set(id,day);
    }
    for(const [id,v] of state?.thresholds||[]){
      if(people.has(id)&&v.day>=first&&v.day<=last&&v.value>0)thresholds.set(id,{...v});
    }
    render();
  }
  reset();
  return {restore,read:()=>({returns:new Map(returns),thresholds:new Map([...thresholds].map(([id,v])=>[id,{...v}]))}),reset};
}
