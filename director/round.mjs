// Published season fixtures take over as they arrive. These two verified slates
// cover the pilot between rounds, including the winter break.
// https://www.laliga.com/laliga-easports/resultados/2026-27/jornada-17
// https://www.laliga.com/laliga-easports/resultados/2026-27/jornada-18
const initial=[
  [17,'2026-12-19T13:00Z',[
    ['sevilla','racing-santander'],['valencia','espanyol'],['osasuna','villarreal'],
    ['fc-barcelona','real-sociedad'],['rayo-vallecano','malaga'],['celta-vigo','atletico-madrid'],
    ['alaves','elche'],['getafe','levante'],['deportivo-la-coruna','real-madrid'],['athletic-club','real-betis']
  ]],
  [18,'2027-01-02T13:00Z',[
    ['rayo-vallecano','atletico-madrid'],['levante','valencia'],['real-sociedad','osasuna'],
    ['espanyol','fc-barcelona'],['villarreal','sevilla'],['real-madrid','getafe'],
    ['malaga','elche'],['racing-santander','athletic-club'],['deportivo-la-coruna','celta-vigo'],['real-betis','alaves']
  ]]
];
export function upcoming(forecasts,now,calendar=[]){
  const slates=new Map(initial.map(([day,start,fixtures])=>[day,{day,start:Date.parse(start),fixtures,rows:[]}]));
  for(const row of forecasts){
    const {matchday:day,team,home,away,kickoff_at}=row;
    if(row.season!=='2026-27'||row.status!=='published'||!Number.isInteger(day)||day<1||day>38||
      !home||!away||home===away||![home,away].includes(team)||!Number.isFinite(Date.parse(kickoff_at)))continue;
    if(!slates.has(day))slates.set(day,{day,rows:[]});
    slates.get(day).rows.push(row);
  }
  for(const item of Array.isArray(calendar)?calendar:[]){
    const {day,games,kickoff}=item;
    if(!Number.isInteger(day)||day<17||day>38||!Array.isArray(games)||games.length!==10||
       games.some(g=>!Array.isArray(g)||g.length!==3||!g[0]||!g[1]||!Number.isFinite(Date.parse(g[2])))||
       new Set(games.flatMap(g=>g.slice(0,2))).size!==20)continue;
    const start=Math.min(...games.map(g=>Date.parse(g[2])));
    if(start!==Date.parse(kickoff))continue;
    slates.set(day,{day,confirmed:true,start,fixtures:games,rows:slates.get(day)?.rows??[]});
  }
  const next=[];
  for(const slate of slates.values()){
    const {rows}=slate;
    const pairs=new Map(rows.map(r=>[r.home,[r.home,r.away]]));
    // Do not infer a 24 h cutoff from the first available club, or a split round.
    if(!slate.confirmed&&rows.length===20&&new Set(rows.map(r=>r.team)).size===20&&pairs.size===10&&
      rows.every(r=>rows.some(s=>s.team!==r.team&&s.home===r.home&&s.away===r.away&&
        Date.parse(s.kickoff_at)===Date.parse(r.kickoff_at)))){
      slate.fixtures=[...pairs.values()];
      slate.start=Math.min(...rows.map(r=>Date.parse(r.kickoff_at)));
    }
    if(!slate.fixtures||slate.start<=now)continue;
    const clubs=new Map();
    for(const [home,away,date] of slate.fixtures){
      for(const team of [home,away]){
        const row=rows.find(r=>r.team===team&&r.home===home&&r.away===away&&Date.parse(r.kickoff_at)>now&&
          (!date||Date.parse(r.kickoff_at)===Date.parse(date)));
        const odds=new Map();
        if(Array.isArray(row?.players)&&row.players.length===11){
          for(const p of [...row.players,...(Array.isArray(row.candidates)?row.candidates:[])]){
            if(p?.id&&Number.isFinite(p.probability)&&p.probability>=0&&p.probability<=100)
              odds.set(p.id,p.probability);
          }
        }
        clubs.set(team,{home:home===team,opponent:team===home?away:home,odds});
      }
    }
    next.push({day:slate.day,start:slate.start,cutoff:slate.start-86400000,clubs});
  }
  return next.sort((a,b)=>a.start-b.start)[0]??null;
}
