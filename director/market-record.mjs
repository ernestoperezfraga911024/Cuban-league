import {decode} from './projection.mjs?v=293';
import {timeline} from './fixtures.mjs?v=276';

// A personal replay, not a signed prediction or a change to the league.
// Keep the club and captain's multiplier as they were at decision time.
function lineup(xi){
  return {
    players:xi.lineup.map(p=>[p.id,p.team]),
    captain:xi.captain?.id??null,
    mult:xi.captain?.mult??1,
    expected:Math.round(xi.total*100)/100
  };
}
export function recordFor(r,plan,initial,now=Date.now()){
  if(!(now<r.round.start))throw Error('closed');
  const baseline=initial?[initial.xi,...(initial.weeks||[])]:[];
  const days=[plan.xi,...(plan.weeks||[])].map((xi,i)=>({
    day:r.round.day+i,plan:lineup(xi),original:baseline[i]?lineup(baseline[i]):null
  }));
  return validate({version:1,season:'2026-27',participantId:r.participantId,at:now,days},r,now);
}

const fields=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).sort().join(',')===keys;
function validXI(x){
  if(!fields(x,'captain,expected,mult,players')||!Number.isFinite(x.expected)||Math.abs(x.expected)>1000||
    !Array.isArray(x.players)||x.players.length!==11||!x.players.every(p=>Array.isArray(p)&&p.length===2&&
      typeof p[0]==='string'&&/^[0-9]{1,15}$/.test(p[0])&&typeof p[1]==='string'&&/^[a-z0-9-]{1,48}$/.test(p[1])))return false;
  const ids=new Set(x.players.map(p=>p[0]));
  return ids.size===11&&(x.captain===null?x.mult===1:ids.has(x.captain)&&[1.5,2,3].includes(x.mult));
}
function validate(record,r,now){
  if(!fields(record,'at,days,participantId,season,version')||record.version!==1||record.season!=='2026-27'||
     !Number.isInteger(record.participantId)||record.participantId<1||record.participantId>19||
     !Number.isSafeInteger(record.at)||record.at<=0||record.at>now||
     !Array.isArray(record.days)||!record.days.length||record.days.length>10||
     !record.days.every((d,i)=>fields(d,'day,original,plan')&&Number.isInteger(d.day)&&d.day>=17&&d.day<=38&&
       d.day===record.days[0].day+i&&validXI(d.plan)&&(d.original===null||validXI(d.original))))throw Error('invalid');
  if(record.participantId!==r.participantId)throw Error('profile');
  return record;
}

export function reviewRecord(record,{r,rows,market,packet},now=Date.now()){
  validate(record,r,now);
  const {calendar=[],past=[],model,scoring}=packet||{};
  const games=timeline(past,calendar);
  const owner=market?.managers?.find(m=>m.participantId===r.participantId)?.name;
  const cutoff=Math.min(now,Date.parse(scoring?.at));
  const cards=new Map();
  function score(xi,day){
    if(!xi)return null;
    let total=0;
    for(const [id,team] of xi.players){
      const key=id+'/'+team;
      if(!cards.has(key)){
        const notes=scoring?.season===record.season&&Number.isFinite(cutoff)?
          decode(scoring.cards?.[id],team,games,cutoff,0):[];
        cards.set(key,new Map(notes.map(g=>[g.day,g.role==='x'?0:g.base])));
      }
      const published=model?.playersByMisterId?.get(id)?.matchdays?.find(d=>d.matchday===day);
      const value=cards.get(key).get(day);
      if(published&&(published.provisional||!Number.isFinite(published.points)||
        value!=null&&Math.abs(value-published.points)>.006))return null;
      const base=value??published?.points;
      if(!Number.isFinite(base))return null;
      total+=id===xi.captain?Math.round(base*xi.mult):base;
    }
    return total;
  }
  return record.days.map(({day,plan,original})=>{
    const published=(rows||[]).filter(row=>row.matchday===day&&row.published!==false);
    const kickoff=Date.parse(calendar.find(c=>c.day===day)?.kickoff);
    const pending={day,expected:plan.expected,total:null,baseline:null,delta:null};
    if(!owner||day>=r.round.day||published.filter(row=>row.participant_name===owner).length!==1||
      published.some(row=>row.has_postponed_matches!==false||
        ['playing','advanced','postponed','verifying'].includes(row.matchday_phase))||
      Number.isFinite(kickoff)&&(record.at>=kickoff||now<=kickoff))return pending;
    const total=score(plan,day),baseline=score(original,day);
    return {...pending,total,baseline,delta:total==null||baseline==null?null:total-baseline};
  });
}

const fmt=n=>n.toLocaleString('es-ES',{maximumFractionDigits:2});
const signed=n=>(n>0?'+':'')+fmt(n);
function summary(days,record,options){
  const names=new Map((options.r.players||[]).map(p=>[p.id,p.name]));
  function lineupText(xi){
    if(!xi||!options.escape)return '';
    return xi.players.map(([id])=>options.escape(names.get(id)||'#'+id)+
      (id===xi.captain?' (C ×'+fmt(xi.mult)+')':'')).join(' · ');
  }
  const complete=days.filter(d=>d.delta!=null);
  const scores=days.map((d,i)=>{
    const {plan,original}=record.days[i];
    const row='<span>J'+d.day+' · previsto '+fmt(d.expected)+'</span><b>'+
      (d.total==null?'Pendiente':fmt(d.total)+' pts'+(d.delta==null?' · sin referencia':' · '+signed(d.delta)))+'</b>';
    return '<details><summary class="mi-row">'+row+'</summary>'+
      '<p class="mi-note"><b>Plan</b> '+lineupText(plan)+'</p>'+
      (original?'<p class="mi-note"><b>Original'+(d.baseline==null?'':' · '+fmt(d.baseline)+' pts')+
        '</b> '+lineupText(original)+'</p>':'')+'</details>';
  }).join('');
  const net=complete.reduce((sum,d)=>sum+d.delta,0);
  return scores+(complete.length?'<p><b>'+signed(net)+' pts</b> frente al equipo original en '+complete.length+
    ' de '+days.length+' jornadas.</p>':'')+
    '<p class="mi-note">Se aplican las notas publicadas al once y al capitán guardados. Solo se comparan jornadas cerradas con ambas puntuaciones completas.</p>';
}

export function mountRecord(host,options){
  const {r,signal}=options;
  host.innerHTML='<details class="mi-fold"><summary>Revisar un plan guardado</summary>'+
    '<p class="mi-note">Guarda un plan en tu dispositivo y ábrelo aquí tras cada jornada. El archivo solo se lee en este navegador y no incluye importes.</p>'+
    '<button type="button" class="mi-btn">Abrir archivo de plan</button>'+
    '<input type="file" hidden accept=".json,application/json" aria-label="Archivo de plan">'+
    '<div role="status"></div></details>';
  const input=host.querySelector('input'),output=host.querySelector('[role="status"]');
  let request=0;
  host.querySelector('button').addEventListener('click',()=>input.click(),{signal});
  input.addEventListener('change',async()=>{
    const file=input.files?.[0];
    if(!file)return;
    const token=++request;
    input.value='';
    output.textContent='Leyendo plan…';
    try{
      if(file.size>65536)throw Error('size');
      const data=await file.text();
      if(signal?.aborted||token!==request)return;
      const record=JSON.parse(data);
      output.innerHTML=summary(reviewRecord(record,options),record,options);
    }catch(e){
      if(!signal?.aborted&&token===request)output.textContent=e.message==='profile'?
        'Abre este plan en el perfil donde lo guardaste.':'No se pudo validar el archivo. Abre un plan JSON de Mercado Inteligente.';
    }
  },{signal});
  return function save(plan,initial){
    if(signal?.aborted)return false;
    try{
      const record=recordFor(r,plan,initial);
      const link=host.ownerDocument.createElement('a');
      link.download='Cuban-League-Plan-J'+r.round.day+'-'+record.at+'.json';
      const url=URL.createObjectURL(new Blob([JSON.stringify(record)],{type:'application/json'}));
      try{link.href=url;host.append(link);link.click();}
      finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
      return true;
    }catch{
      host.querySelector('details').open=true;
      output.textContent='No se pudo guardar el plan. Comprueba que la jornada esté abierta y los onces completos.';
      return false;
    }
  };
}
