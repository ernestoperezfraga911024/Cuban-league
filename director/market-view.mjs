import {num} from './advice.mjs?v=285';
const clubs={
  alaves:'Alavés','real-sociedad':'Real Sociedad','athletic-club':'Athletic',villarreal:'Villarreal',
  'atletico-madrid':'Atlético','racing-santander':'Racing','deportivo-la-coruna':'Deportivo',
  'rayo-vallecano':'Rayo',elche:'Elche',getafe:'Getafe',espanyol:'Espanyol','real-betis':'Betis',
  osasuna:'Osasuna','fc-barcelona':'Barcelona','real-madrid':'Real Madrid',levante:'Levante',
  sevilla:'Sevilla','celta-vigo':'Celta',valencia:'Valencia',malaga:'Málaga'
};
export function outlook(p,entry,escape,weekly){
  if(!entry?.games?.length)return '';
  const {average,deviation}=entry.metrics;
  const rows=[{game:p.fixture&&{...p.fixture,day:entry.day},normal:p,factor:entry.currentFactor},...entry.games];
  const games=rows.map(({game,normal,factor})=>{
    if(!game||!Number.isInteger(game.day))return '';
    const label=game.played?'Ya jugado':!factor?.n?'Sin muestra':
      factor.rival>=.3?'Favorable':factor.rival<=-.3?'Difícil':'Medio';
    const pts=game.played||!normal?'—':num(normal.base);
    return '<div><b>J'+game.day+'</b><span>'+escape(clubs[game.opponent]||game.opponent)+' · '+(game.home?'Casa':'Fuera')+
      '</span><span data-difficulty="'+label+'">'+label+'</span><b>'+pts+'</b></div>';
  }).join('');
  if(!games)return '';
  return '<div class="dd-calendar"><b>Calendario · Puntos del jugador</b>'+games+
    '<small>Sin brazalete. El rival se valora por los puntos que concede a su posición.</small>'+
    '<small>Media de la temporada · '+num(average)+' pts. Sus notas se alejan en promedio '+num(deviation)+' pts de esa media.</small>'+
    (weekly?'<small>Mejora del once por jornada · '+weekly.map(n=>'+'+num(n)).join(' / ')+'</small>':'')+'</div>';
}
