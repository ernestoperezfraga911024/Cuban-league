import {num,mult} from './advice.mjs?v=285';
import {simulate} from './simulate.mjs?v=276';

const label={season:'Temporada',recent:'Últimas 5',venue:'Mismo campo',opponent:'Rival por posición',
  typical:'Mediana',starter:'Titularidad',startRole:'Titular',reserveRole:'No titular'};
export const percent=x=>x>0&&x<.005?'&lt;1 %':x<1&&x>.995?'&gt;99 %':Math.round(100*x)+' %';
// Allocate the last percentage points to the largest fractions. These are
// mutually exclusive states, so the three displayed shares must add to 100.
function roleShares({start,sub,unused}){
  const exact=[start,sub,unused].map(x=>x*100);
  const ints=exact.map(Math.floor);
  const order=[0,1,2].sort((a,b)=>(exact[b]-ints[b])-(exact[a]-ints[a]));
  const missing=100-ints.reduce((sum,n)=>sum+n,0);
  for(const i of order.slice(0,missing))ints[i]++;
  return ints.map(n=>n+' %');
}
export function equation(p){
  if(!p?.parts)return '';
  return `<div class="dd-math">
    <span><small>Sin brazalete</small><b>${num(p.base)}</b></span>
    <span><small>Ganas</small><b>${p.extra>=0?'+':''}${num(p.extra)}</b></span>
    <span><small>Capitán ${mult(p)}</small><b>${num(p.base+p.extra)}</b></span>
  </div>`;
}
export function historyBars(history,height=35){
  const peak=Math.max(1,...history.map(g=>Math.abs(g.base)));
  return history.map(g=>`<span class="${g.base==null?'empty':g.base<0?'minus':''}">
    <b>${g.base??'–'}</b><i style="height:${Math.max(2,Math.round(Math.abs(g.base)*height/peak))}px"></i>J${g.day}</span>`).join('');
}

export function breakdown(p){
  if(!p?.parts)return '';
  const total=p.scores.reduce((sum,x)=>sum+x,0);
  const bars=historyBars(p.history);
  const shares=p.byRole&&roleShares(p.scenarios);
  const fields=p.parts.map(part=>`<div><span>${part.key==='venue'?(p.fixture.home?'En casa':'Fuera de casa'):label[part.key]}</span>
    <span>${part.weight.toLocaleString('es-ES',{maximumFractionDigits:2})} %</span><span>${num(part.value,2)}</span><b>${num(part.value*part.weight/100,2)}</b></div>`).join('');
  return `<details class="dd-break"><summary>De dónde salen los ${num(p.base)} puntos</summary>
    <b>${total} puntos ÷ ${p.scores.length} ${p.scores.length===1?'partido':'partidos'} = ${num(p.average,2)} de media</b>
    <div class="dd-bars" aria-label="Puntos de Mister por fecha de partido">${bars}</div>
    <small>Por fecha de partido. El guion indica una jornada sin nota. El cero y los negativos cuentan.</small>
    <div class="dd-sum"><div><span>Factor</span><span>Peso</span><span>Estim.</span><span>Aporta</span></div>${fields}
    <div><b>Proyección</b><span>100 %</span><span></span><b>${num(p.base,2)}</b></div></div>
    <small>Cada aporte es la estimación por su peso. Redondeamos al mostrar. Las muestras pequeñas se acercan a la media de su posición o a su temporada.</small>
    ${shares?`<div class="dd-chances"><span>Titular <b>${shares[0]}</b></span><span>Entra <b>${shares[1]}</b></span><span>Sin jugar <b>${shares[2]}</b></span></div>
    <p>Con menos del 70 % de opciones de ser titular, calculamos cuánto suele sumar de inicio y desde el banquillo. Si se queda sin jugar, suma cero. Su media de Mister se conserva.</p>`:
    `<p>Para la temporada usamos sus ${p.scores.length} notas y tres de referencia de su posición. Hay ${p.parts[2].n} ${p.parts[2].n===1?'partido':'partidos'} ${p.fixture.home?'en casa':'fuera'} y ${p.parts[3].n} notas de jugadores de su posición contra el rival.</p>`}
    </details>`;
}
export function comparison(result,escape){
  const stats=simulate(result);
  if(!stats.length)return '';
  const shortest=[...stats].sort((a,b)=>a.low-b.low)[0];
  const highest=[...stats].sort((a,b)=>b.high-a.high)[0];
  const best=(result.xi||result.draft)?.captain;
  const shares=best?.scenarios&&roleShares(best.scenarios);
  const rows=[...stats].sort((a,b)=>b.win-a.win).map(({p,win,high,low})=>`<div class="${best===p?'chosen':''}">
    <span><b>${escape(p.name)}</b> ${mult(p)}<i style="--share:${100*win}%"></i></span>
    <strong>${percent(win)}</strong><span>${percent(high)}</span><span>${percent(low)}</span></div>`).join('');
  return `<section class="dd-odds" aria-label="Simulaciones del brazalete">
    <h4>Riesgo · 10.000 simulaciones</h4>
    ${best?.scenarios?`<p>Escenarios para ${escape(best.name)}</p>
    <div class="dd-chances"><span>Titular <b>${shares[0]}</b></span><span>Entra <b>${shares[1]}</b></span><span>Sin jugar <b>${shares[2]}</b></span></div>
    <small>${best.probability===null?'Estimación provisional según sus últimas titularidades.':'Con el pronóstico de titularidad vigente.'} Aquí simulamos si juega y cómo puntúa en cada caso. La simulación no aplica un segundo descuento al once.</small>`:''}
    <div class="dd-grid"><div><span>Candidato</span><span>Mejor<br>extra</span><span>Más de<br>15 pts</span><span>0 pts<br>o menos</span></div>${rows}</div>
    <p>Menor riesgo de cero o menos · <b>${escape(shortest.p.name)}</b></p>
    ${highest.high?'<p>Más opciones de superar 15 · <b>'+escape(highest.p.name)+'</b></p>':''}
    <small>Comparamos el extra entre los candidatos del once y repartimos los empates. Las otras dos columnas miden el total como capitán. Son estimaciones independientes basadas en las notas disponibles.</small>
  </section>`;
}
