// Deterministic explanations of the same XI and extra used by core.mjs.
// Historical goal rates are context, never an extra bonus on top of the model.
export const hour=3600000;
export const num=(n,digits=1)=>n.toLocaleString('es-ES',{maximumFractionDigits:digits,minimumFractionDigits:digits});
export const euro=n=>n.toLocaleString('es-ES',{useGrouping:'always'})+' €';
export const mult=p=>'×'+String(p.mult).replace('.',',');
const fresh=(date,now,maxAge)=>Number.isFinite(date)&&date<=now+300000&&date+maxAge>now;

export function balanceReading(data,capturedAt,now){
  const rounded=data?.status==='rounded'&&data.balance===null;
  const value=rounded?data.estimate:data?.balance,margin=rounded?data.unit:0;
  if(rounded&&(![1,10,100,1000,10000,100000,1000000].includes(margin)||value%margin!==0))return null;
  if((!rounded&&data?.status!=='ok')||!Number.isSafeInteger(value)||Math.abs(value)>9999999999||
     Date.parse(data.marketAt)!==capturedAt)return null;
  const at=Date.parse(data.observedAt);
  if(!fresh(at,now,12*hour)||at<capturedAt-300000||at>capturedAt+30*60000)return null;
  return {value,at,margin};
}

export function venueContext(data,now){
  const at=Date.parse(data?.venueAt);
  if(!fresh(at,now,7*24*hour)||!data?.venues||Object.keys(data.venues).length!==20)return null;
  const totals={home:[0,0,0],away:[0,0,0]};
  for(const team of Object.values(data.venues)){
    for(const side of ['home','away']){
      const values=team?.[side];
      if(!Array.isArray(values)||values.length!==3||values[0]>19||!values.every(x=>Number.isInteger(x)&&x>=0&&x<=200)||
         (!values[0]&&(values[1]||values[2])))return null;
      values.forEach((n,i)=>totals[side][i]+=n);
    }
  }
  const {home,away}=totals;
  if(home[0]!==away[0]||!home[0]||home[1]!==away[2]||home[2]!==away[1])return null;
  return {at,teams:data.venues,totals};
}

const goals=n=>n+' '+(n===1?'gol':'goles');
const games=n=>n+' '+(n===1?'partido':'partidos');
export function matchup(p,context){
  if(!p.rival||!p.fixture||!context)return '';
  const home=p.fixture.home,side=home?'away':'home';
  const rival=context.teams[p.fixture.opponent]?.[side];
  const own=context.teams[p.team]?.[home?'home':'away'];
  if(!rival?.[0]||!own?.[0])return '';
  const defending=p.position==='DF'||p.position==='PT';
  const idx=defending?1:2;
  const rate=rival[idx]/rival[0],mean=context.totals[side][idx]/context.totals[side][0];
  const positive=defending?rate<mean:rate>mean;
  const trend=rival[0]<4?'La muestra aún es pequeña.':
    num(rate)===num(mean)?'Está en la media de la liga.':
    (positive?'Te favorece':'Es un riesgo')+' para '+(defending?'mantener la portería a cero':'crear peligro')+
      ' ('+num(rate)+' por partido frente a '+num(mean)+' de media).';
  const caution=positive&&defending&&own[2]/own[0]>rate?'Aun así, ':'';
  return p.rival+' ha '+(defending?'marcado ':'encajado ')+goals(rival[idx])+' en '+games(rival[0])+
    (home?' fuera de casa. ':' en casa. ')+trend+' '+caution+p.club+' ha '+(defending?'encajado ':'marcado ')+
    goals(own[3-idx])+' en '+games(own[0])+(home?' en casa.':' fuera de casa.');
}

export function availability(p){
  if(p.status==='injured')return 'Figura como lesionado. Lo descartaría por ahora.';
  if(p.status==='suspended')return 'Está sancionado. Lo dejaría fuera.';
  const excluded=p.history?.some(g=>g.forced);
  const record=p.games?(p.games===1?(p.starts?'Fue titular':'No fue titular')+' en el último partido':
    'Fue titular en '+p.starts+' de los últimos '+p.games+' partidos')+
    (excluded?' en que pudo jugar. Se excluyen las bajas por lesión o sanción.':'.'):'';
  if(p.unlistedBy)return (p.status==='doubt'?'Es duda. ':'')+'Ninguna de las '+p.unlistedBy+
    ' fuentes con once lo incluye como titular ni como alternativa. Riesgo alto de suplencia. '+
    'El Director estima un '+num(p.chance*100,0)+' % de titularidad.'+
    (record?' '+record:'');
  if(p.status==='doubt')return 'Es duda. Evitaría darle el brazalete.';
  if(p.probability!==null)return 'Tiene un '+p.probability+' % de probabilidad de ser titular.'+
    (p.probability<60?' El riesgo de suplencia es alto.':'');
  if(!p.games)return 'Falta confirmar si será titular.';
  if(excluded&&Number.isFinite(p.chance))return record+' Sin pronóstico publicado, el Director estima un '+num(p.chance*100)+' % de titularidad.';
  return record+' Falta un pronóstico completo para valorar su titularidad.';
}

export function priceWatch(p,alt){
  let price='';
  if(alt?.mult===2&&alt.price-5e6<=350000&&alt.premiums[3]>p.extra)
    price=' Si '+alt.name+' baja de 5 M, pasaría a ×3 y sería mi primera opción con los datos de hoy.';
  else if(alt&&p.mult===3&&5e6-p.price<=350000&&p.premiums[2]<alt.extra)
    price=' Si '+p.name+' llega a 5 M, bajaría a ×2 y preferiría a '+alt.name+'.';
  return price;
}

export function captainAdvice(p,alt,context){
  const side=p.fixture?.home?'en casa':'fuera';
  const values=p.history?.filter(g=>g.base!==null&&g.home===p.fixture.home)??[];
  const trend=values.length?' Promedia '+num(values.reduce((sum,g)=>sum+g.base,0)/values.length)+' '+side+' en '+games(values.length)+'.':'';
  const edge=alt?p.extra-alt.extra:0;
  const reason=p.parts?'Elegiría a '+p.name+'.'+trend+(alt?' Con el '+mult(p)+' te daría '+
    (edge<.05?'prácticamente el mismo extra que ':num(edge)+' puntos más de brazalete que ')+alt.name+' ('+mult(alt)+').':' El brazalete te daría '+num(p.extra)+' puntos adicionales.'):
    'Elegiría a '+p.name+' porque el '+mult(p)+' le añade '+num(p.extra)+' puntos a una base estimada de '+num(p.base)+'. Serían '+num(p.base+p.extra)+
    ' en total. '+(alt?(alt.base>p.base?alt.name+' parte de una base mayor ('+num(alt.base)+'), pero su ': 'El ')+
      mult(alt)+(alt.base>p.base?'':' de '+alt.name)+' suma '+num(alt.extra)+' extra frente a los '+num(p.extra)+' de '+p.name+'.':
      'El brazalete aporta '+num(p.extra)+' puntos extra.');
  const plan=alt?'Si '+p.name+' apunta al banquillo, mi alternativa es '+alt.name+' siempre que salga de inicio.':
    'Si apunta al banquillo, revisa el once antes del cierre.';
  const price=priceWatch(p,alt);
  return [['Por qué',reason.trim()],['El partido',matchup(p,context)],['Qué vigilar',availability(p)+' '+plan+price]];
}

export function purchaseAdvice(p,funds,context){
  const later=p.cost>funds.balance-funds.reserve;
  const condition=later?'Esperaría a cobrar. ':'';
  const entry=p.replaced?'Entraría por '+p.replaced.name+(p.asCaptain?' y llevaría el brazalete':'')+'. ':'';
  const impact=entry+'Esta jornada el once ganaría '+num(p.gain)+' puntos estimados. ';
  const cost=(p.free?'A su valor de referencia de ':'Tras pagar ')+euro(p.cost)+', quedarían '+
    (funds.margin?'al menos ':'')+euro(funds.net-p.cost)+' en tu cuenta'+(funds.reserve?' ('+euro(funds.available-p.cost)+' sin tocar la reserva)':'')+'.';
  return [['Mi decisión',condition+impact+cost],['El partido',matchup(p,context)],['Qué vigilar',availability(p)+
    (p.free?' Comprueba que esté en subasta.':' Comprueba que su cláusula esté disponible.')]];
}
