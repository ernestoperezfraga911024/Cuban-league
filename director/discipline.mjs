// Annotation only. Eligibility stays in prepare(), including the precedence of suspensions.
export function disciplineFor(base,feed,health=[]){
  const {day}=base.round;
  const index=rows=>new Map((rows||[]).filter(x=>x.matchday===day&&x.season==='2026-27').map(x=>[x.team+'/'+x.player_id,x]));
  const bans=index(feed?.rows),warnings=index(feed?.warnings),medical=index(health);
  for(const p of base.players){
    const key=p.team+'/'+p.person?.id;
    p.oneAway=warnings.has(key);
    p.banReason=bans.get(key)?.reason;
    p.injury=medical.get(key)?.status==='injured';
  }
}
export function cardLabel(p){
  return [p.status==='suspended'?'Sancionado'+(p.banReason?' · '+p.banReason:''):'',
    p.injury||p.status==='injured'?'Lesionado':'',p.status==='doubt'&&p.oneAway?'Duda':'',
    p.oneAway?'4 amarillas · A una de la suspensión':''].filter(Boolean).join(' · ');
}
export function statusIcons(p){
  const icons=[];
  if(p.status==='suspended'){
    const byCards=p.banReason==='Acumulación de tarjetas';
    icons.push(byCards?'<i class="cl-card cl-five">5</i>':'<i class="cl-card cl-red"></i>');
  }
  if(p.oneAway)icons.push('<i class="cl-card cl-four">4</i>');
  if(p.injury||p.status==='injured')icons.push('<i class="cl-cross"></i>');
  if(!icons.length)return '';
  const label=cardLabel(p).replace(/[<>"'&]/g,'');
  return '<span class="cl-marks" role="img" aria-label="'+label+'" title="'+label+'">'+icons.join('')+'</span>';
}
export function disciplineAdvice(result,feed,escape){
  if(!feed?.warnings)return '<p class="dd-note">Apercibidos pendientes de verificar.</p>';
  const own=result.own.filter(p=>p.oneAway);
  const incomplete=feed.warningsUnmatched?.length;
  const warning=feed.warningsPending?'<p class="dd-note">Revisión pendiente · se mantiene la última lectura de esta jornada.</p>':incomplete?'<p class="dd-note">Lista parcial de apercibidos · Quedan identidades por comprobar.</p>':'';
  if(!own.length&&incomplete)return warning;
  if(!own.length)return warning+'<p class="dd-note">Tu plantilla no tiene apercibidos en la J'+feed.day+'.</p>';
  const lineup=(result.xi||result.draft)?.lineup||[];
  const rows=own.map(p=>{
    // A replacement is a possible option in the present squad, never a predicted XI for the next fixture.
    const cover=result.own.filter(q=>q.id!==p.id&&p.position===q.position&&q.supported&&q.chance>0&&!q.oneAway&&
      !result.withdrawn?.includes(q.id)&&!lineup.some(s=>s.id===q.id)).sort((a,b)=>b.base-a.base)[0];
    const competitor=result.players.filter(q=>q.id!==p.id&&q.team===p.team&&q.position===p.position&&q.chance>0&&
      q.probability!==null&&q.probability<50).sort((a,b)=>b.probability-a.probability)[0];
    const option=lineup.some(q=>q.id===p.id)?cover?'Posible cobertura en tu banco · '+cover.name:'Sin relevo disponible de la misma posición en tu banco.':'';
    return '<p><b>'+escape(p.name)+'</b> · 4/5 amarillas'+(option?'<br>'+escape(option):'')+
      (competitor?'<br>Podría ganar minutos en su club · '+escape(competitor.name):'')+'</p>';
  }).join('');
  return warning+'<details class="cl-coverage"><summary>A una amarilla de la suspensión · '+own.length+'</summary>'+rows+
    '<small>Opciones orientativas según la posición y disponibilidad actual. La cuarta amarilla permite jugar.</small></details>';
}
