// Same civil schedule as the shared task. Resolve each candidate date in
// Miami, including the weeks when UTC changes between Friday and Tuesday.
const zone='America/New_York';
const hour=3600000;
export const firstReview=Date.parse('2026-12-16T11:00:00-05:00');
const clock=new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'numeric',hourCycle:'h23'});
const stamp=new Intl.DateTimeFormat('es-US',{timeZone:zone,day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true});
const when=t=>stamp.format(t).replace(/[,]/g,' ·').replace(/[\u2009\u202f\u00a0]/g,' ');
export function slots(now){
  const date=new Date(Math.max(now,firstReview-86400000));
  date.setUTCHours(16,0,0,0);
  let previous=null,next=null;
  for(let offset=-7;offset<=7;offset++){
    const candidate=date.getTime()+offset*86400000;
    const day=new Date(candidate).getUTCDay();
    if(day<2||day>5)continue;
    const time=candidate+(11-Number(clock.format(candidate)))*hour;
    if(time<firstReview)continue;
    if(time>now){next=time;break;}
    previous=time;
  }
  return {previous,next};
}

function compareXI(original,applied){
  const before=original.xi||original.draft,after=applied.xi||applied.draft;
  const ids=new Set(before?.lineup.map(p=>p.id));
  return [after?.lineup.filter(p=>!ids.has(p.id)).length??0,before?.captain?.id!==after?.captain?.id];
}

export function changedXI(original,applied){
  return compareXI(original,applied).some(Boolean);
}

export function changesFor(original,review,receipt){
  if(!review)return '';
  if(review.adjusted)return review.label;
  const id=original.participantId;
  const saved=Date.parse(receipt?.saved_at)===review.at&&receipt?.day===original.round.day&&
    Date.parse(receipt.kickoff)===original.round.start?receipt.changes?.[id]:null;
  let count,captain;
  if(Array.isArray(saved)&&Number.isInteger(saved[0])&&saved[0]>=0&&saved[0]<=11&&typeof saved[1]==='boolean'){
    [count,captain]=saved;
  }else if(review.applied){
    [count,captain]=compareXI(original,review.applied);
  }else if(!review.entry.exclude?.length&&!review.entry.captain)return 'Sin cambios';
  else return 'Ver análisis';
  const starters=count?count+(count===1?' cambio en el once':' cambios en el once'):'';
  return [starters,captain?'Cambio de capitán':''].filter(Boolean).join(' · ')||'Sin cambios';
}

// A clock crossing is not evidence that an analysis has started or finished.
export function statusFor({now,original,review,receipt,dailyError,receiptError,loading=false,simulation=false}){
  const {previous,next}=slots(now);
  const checked=Date.parse(receipt?.checked_at),saved=Date.parse(receipt?.saved_at);
  const recent=previous!==null&&checked>=previous&&checked<=now+300000;
  const last=Math.max(review?.at||0,saved<=now+300000?saved:0);
  const same=original?.round.day===receipt?.day&&original?.round.start===Date.parse(receipt?.kickoff);
  const day=review&&last===review.at?original.round.day:receipt?.day;
  const active=review&&last===review.at&&review.at>=(previous??firstReview);
  const state=(tone,title,detail='',poll=false)=>({tone,title,detail,next,
    nextLabel:when(next),lastLabel:last?when(last)+(day&&day!==original?.round.day?' · J'+day:''):
      loading?'Consultando…':dailyError||receiptError?'Sin confirmar':'Sin publicar',
    refresh:poll&&previous!==null&&now-previous<2*hour?Math.min(next,now+60000):next});
  if(loading)return state('wait','Consultando la IA');
  if(dailyError)return state('error','IA sin verificar','No se pudo leer el informe. Pulsa Actualizar.',true);
  if(active){
    const summary=changesFor(original,review,receipt);
    return state('ok','IA actualizada · J'+original.round.day,
      summary+(!review.adjusted&&!review.applied&&!simulation?' · Datos actualizados, solo consulta':''));
  }
  if(recent&&receipt.state==='running'&&now-checked<2*hour)return state('wait','IA en curso','Revisando los 19 equipos',true);
  if(recent&&receipt.state==='failed')return state('error','Falló la revisión','No se publicó un nuevo análisis.');
  if(recent&&receipt.state==='blocked')return state('warn','Revisión incompleta','Faltan datos para publicar el análisis.');
  if(recent&&receipt.state==='idle'||!original)return state('wait','IA en espera','Sin jornada abierta para analizar.');
  if(recent&&receipt.state==='published'&&same&&last>=previous)
    return state('warn','Informe no disponible','Hay una publicación nueva. Pulsa Actualizar.',true);
  if(receiptError)return state('error','IA sin verificar','No se pudo comprobar el estado. Pulsa Actualizar.',true);
  if(previous!==null&&(!last||last<previous)){
    if(now-previous<2*hour)return state('wait','IA pendiente','A la espera del informe de las 11 a. m.',true);
    return state('warn','Revisión sin confirmar','No hay una publicación nueva para el último turno.');
  }
  return state('wait','IA programada · J'+original.round.day);
}
