// Money in whole Mister euros. The current market quote is always the observed
// value, never the forecast used for the captain multiplier.
const valid=n=>Number.isSafeInteger(n)&&n>0;
const amountAt=(base,level)=>Math.round(base*(3+level)/2);

export function stepsFromPurchase(player,purchase){
  const {value,clause}=player;
  if(!valid(value)||!valid(purchase)||!valid(clause)||clause<=1e6)return null;
  const base=Math.max(value,purchase);
  if(!valid(base*8))return null;
  const level=Math.round(2*clause/base)-3;
  if(level<0||level>5||amountAt(base,level)!==clause)return null;
  const options=[];
  for(let next=level+1;next<=5;next++){
    const count=next-level;
    options.push({clause:amountAt(base,next),cost:Math.round(base*count/5),credits:40*count});
  }
  return {base,level,max:base*4,options};
}

export function observedSteps(player,market){
  const {id,ownerId,clause,value}=player;
  if(!id||!ownerId||!valid(value)||!valid(clause)||clause<=1e6)return null;
  // History contains clause transfers only. A player may have moved again,
  // so validate the latest price against the current owner AND observed level.
  const events=(market.history?.events??[]).filter(e=>e.playerId===id);
  const dated=events.filter(e=>/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&Number.isFinite(Date.parse(e.date)))
    .sort((a,b)=>b.date.localeCompare(a.date));
  const latest=dated[0];
  if(latest&&events.length===dated.length&&latest.to===ownerId&&latest.date!==dated[1]?.date){
    const steps=stepsFromPurchase(player,latest.amount);
    if(steps)return steps;
  }
  // Without a confirmed purchase, only accept a unique base compatible with
  // the current quote. Dividing every clause by 1.5 would overstate the cap.
  const possible=[];
  for(let level=0;level<=5;level++){
    const base=Math.round(2*clause/(3+level));
    if(base<value||amountAt(base,level)!==clause)continue;
    possible.push(base);
  }
  return possible.length===1?stepsFromPurchase(player,possible[0]):null;
}
