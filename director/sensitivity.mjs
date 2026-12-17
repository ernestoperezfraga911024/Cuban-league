import {bestXI,reprice} from './core.mjs?v=318';
import {strategy} from './strategy.mjs?v=319';

// Only retest the displayed plans. In a pair of XIs keep both the players
// and the sporting priors fixed, and change one assumption at a time.
export function sensitivity({priced,original,base,shapes,byId,horizon,day,cut}){
  const players=[...priced.values()],cache=new Map(),end=day+horizon;
  const mult=x=>'×'+String(x).replace('.',',');
  function variants(kind){
    if(cache.has(kind))return cache.get(kind);
    const all=players.map(p=>{
      if(!p.future)return p;
      const {back,price,watch}=p.future;
      if(kind==='late'&&back)return {...p,future:{...p.future,back:{...back,day:back.day+1}}};
      if(kind==='out'&&back)return {...p,future:{...p.future,back:null}};
      if(kind==='cross'&&watch)return reprice({...p,future:{...p.future,watch:null}},watch.target);
      if((kind==='hold'||kind==='next')&&price){
        const shifted=kind==='next'?{...price,day:price.day+1}:null;
        return reprice({...p,future:{...p.future,price:shifted}},p.value);
      }
      return p;
    });
    const next=strategy({players:all,shapes,byId,horizon,day,cut,method:'schedule'});
    const lookup=new Map(all.map(p=>[p.id,p]));
    const read=(p,i)=>i===0?lookup.get(p.id):next.estimates.get(p.id)?.games?.[i-1]?.normal;
    cache.set(kind,read);
    return read;
  }
  return (team,plan,initial)=>{
    const all=new Map([...original,...team].filter(p=>p.future).map(p=>[p.id,p]));
    if(!all.size)return;
    const notes=[],cases=[];
    const onField=p=>p&&[p.xi,...p.weeks].flatMap(x=>x?.lineup||[]);
    const used=new Set([...(onField(plan)||[]),...(onField(initial)||[]),...plan.adds].map(p=>p.id));
    function test(q,kind,label){
      const sample=variants(kind);
      function total(pool){
        let sum=0;
        for(let i=0;i<horizon;i++){
          const roster=pool.map(p=>p.id===q.id?sample(p,i):
            i===0?p:base.estimates.get(p.id)?.games?.[i-1]?.normal).filter(Boolean);
          const xi=bestXI(roster,shapes);
          if(!xi)return null;
          sum+=xi.total;
        }
        return sum;
      }
      const a=total(original),b=total(team);
      if(!used.has(q.id)&&a===initial?.sum&&b===plan.sum)return false;
      cases.push({label:q.name+' · '+label,base:a,sum:b});
      return true;
    }
    for(const p of all.values()){
      const {back,price,watch,pending}=p.future;
      const note={name:p.name};
      if(pending&&horizon>1)note.pending=true;
      if(back&&horizon>1&&(back.day<end||back.manual)){
        note.back=back;
        if(back.day<end){
          if(back.day+1<end)test(p,'late','vuelve en J'+(back.day+1));
          test(p,'out','sin regreso');
        }
      }
      if(price&&price.day<end){
        if(price.from!==price.to){
          const matters=test(p,'hold','mantiene el '+mult(price.from));
          if(matters&&price.day+1<end)test(p,'next',mult(price.to)+' desde J'+(price.day+1));
          if(matters||price.manual)note.price=price;
        }else if(price.manual)note.price=price;
      }else if(watch&&p.supported&&p.chance>0&&test(p,'cross','pasa a '+mult(watch.to)))note.watch=watch;
      if(note.price||note.back||note.watch||note.pending)notes.push(note);
    }
    return notes.length?{notes,cases}:undefined;
  };
}
