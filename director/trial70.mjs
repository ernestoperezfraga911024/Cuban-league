// Private five-round experiment. Never recalculate selections after kickoff.
import {decode} from './projection.mjs?v=288';
import {timeline} from './fixtures.mjs?v=276';

const signed=n=>(n>0?'+':'')+n.toLocaleString('es-ES',{maximumFractionDigits:2});
const hour=3600000;
const counters=()=>({pairs:0,base:0,trial:0,wins:0,losses:0,ties:0,missed:0,avoided:0});
function add(stats,a,b){
  stats.pairs++;stats.base+=a.total;stats.trial+=b.total;
  stats[b.total>a.total?'wins':b.total<a.total?'losses':'ties']++;
  stats.missed+=a.missing;stats.avoided+=a.missing-b.missing;
}

export function compare({records,calendar,rows,scoring,model,past,now=Date.now()}){
  const games=timeline(past,calendar),cards=new Map(),total=counters(),rounds=[];
  const at=Math.min(now,Date.parse(scoring?.at));
  function grade(plan,squad,day){
    if(!Array.isArray(plan)||plan.length!==12)return null;
    const [captain,...ids]=plan;
    if(new Set(ids).size!==11||captain!==null&&!ids.includes(captain))return null;
    let total=0,missing=0;
    const players=[];
    for(const id of ids){
      const [,mult,club]=squad?.[id]||[];
      if(!club||![1.5,2,3].includes(mult))return null;
      const key=id+'/'+club;
      if(!cards.has(key))cards.set(key,decode(scoring.cards?.[id],club,games,at,0));
      const game=cards.get(key).find(g=>g.day===day);
      // Only a confirmed absence is a zero. An unknown card stays pending.
      if(!game||game.role==='u')return null;
      const points=game.role==='x'?0:game.base;
      const posted=model?.playersByMisterId?.get(id)?.matchdays.find(m=>m.matchday===day);
      if(!Number.isFinite(points)||posted&&(posted.provisional||!Number.isFinite(posted.points)||
        Math.abs(posted.points-points)>.006))return null;
      if(game.role==='x')missing++;
      total+=id===captain?Math.round(points*mult):points;
      players.push({id,points});
    }
    return {total,missing,players};
  }
  for(let day=17;day<=21;day++){
    const c=calendar.find(c=>c.day===day),kickoff=Date.parse(c?.kickoff);
    if(!(kickoff<=now))continue;
    const locks=records.filter(r=>r.day===day&&Date.parse(r.kickoff)===kickoff&&
      (r.from_daily===true||Date.parse(r.frozen_at)>=kickoff-hour)&&Date.parse(r.frozen_at)<kickoff&&
      Number.isInteger(r.participant_id)&&r.participant_id>=1&&r.participant_id<=19);
    const round={day,...counters(),locked:locks.length};
    rounds.push(round);
    const published=rows.filter(r=>r.matchday===day&&r.published!==false);
    if(!published.length||published.some(r=>r.has_postponed_matches)||scoring?.season!=='2026-27'||
      !Number.isFinite(at)||!c.games?.length||!c.games.every(g=>Date.parse(g[2])+2*hour<at))continue;
    for(const r of locks){
      if(!r.balanced||r.balanced[0]!==r.trial70?.[0]||
        locks.filter(x=>x.participant_id===r.participant_id).length!==1)continue;
      // The private slot named trial70 carries the previous formula. The
      // signed result is always the official 70% XI minus that prior XI.
      const a=grade(r.trial70,r.squad,day),b=grade(r.balanced,r.squad,day);
      if(!a||!b)continue;
      add(round,a,b);add(total,a,b);
      if(r.participant_id===1)round.own={a,b};
    }
  }
  return {rounds,total};
}

export function trialBoard(input){
  const heading='<h4>Titularidad · 70 % frente a la fórmula anterior</h4>';
  if(!Array.isArray(input.records))return '<section class="dc-box">'+heading+'<small>No se pudo leer la prueba. Pulsa Actualizar.</small></section>';
  const {rounds,total:s}=compare(input);
  const mine=rounds.filter(r=>r.own);
  const myNet=mine.reduce((n,{own:{a,b}})=>n+b.total-a.total,0);
  const complete=rounds.filter(r=>r.pairs&&r.pairs===r.locked).length;
  const names=new Map(input.catalog.players.map(p=>[p.misterId,p.displayName]));
  const delta=(a,b)=>a.players.filter(p=>!b.players.some(q=>p.id===q.id))
    .map(p=>input.escape(names.get(p.id)||'Jugador')+' ('+p.points+')').join(', ');
  const moves=mine.map(({day,own:{a,b}})=>{
    const out=delta(a,b);
    return '<p>J'+day+' · '+(out?'Anterior · '+out+'. Con el 70 % · '+delta(b,a)+'.':'Mismo once.')+'</p>';
  }).join('');
  return `<section class="dc-box">${heading}
    <small>J17 a J21 · ${complete} de 5 jornadas evaluadas</small>
    <small>El 70 % ya se aplica en toda la liga. Comparamos con la fórmula anterior usando el mismo capitán. Un saldo positivo favorece al 70 %.</small>
    ${s.pairs?`<div class="dc-row">Liga · ${s.pairs} comparaciones<b>${signed(s.trial-s.base)} pts</b></div>
      <div class="dc-row">Media por once<b>${signed((s.trial-s.base)/s.pairs)} pts</b></div>
      <div class="dc-row">70 % / anterior<b>${s.trial} / ${s.base}</b></div>
      <div class="dc-row">Mejor / igual / peor<b>${s.wins} / ${s.ties} / ${s.losses}</b></div>
      <div class="dc-row">Sin minutos · 70 % / anterior<b>${s.missed-s.avoided} / ${s.missed}</b></div>
      <div class="dc-row">Tu equipo<b>${mine.length?signed(myNet)+' pts':'Pendiente'}</b></div>`:
      '<p>Los resultados aparecerán después del cierre y la publicación de las notas de Mister.</p>'}
    ${rounds.length?`<table><thead><tr><th>J</th><th>Evaluados</th><th>Liga</th><th>Tú</th></tr></thead><tbody>
      ${rounds.map(r=>`<tr><th>${r.day}</th><td>${r.locked?r.pairs+' / '+r.locked:'Sin pareja'}</td>
      <td>${r.pairs?signed(r.trial-r.base):'—'}</td><td>${r.own?signed(r.own.b.total-r.own.a.total):'—'}</td></tr>`).join('')}
      </tbody></table><small>Onces evaluados sobre los guardados de hasta 19 plantillas. Una nota pendiente queda fuera del total.</small>`:''}
    ${moves?'<details><summary>Tus cambios y puntos reales</summary>'+moves+'</details>':''}
    <small>Solo tú ves esta comparación. El Desafío puntúa el once del 70 %.</small></section>`;
}
