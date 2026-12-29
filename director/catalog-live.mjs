// Only confirmed changes are public. Keep the static catalog as a complete offline fallback.
export async function updates(config, timeout=3800) {
  const response=await fetch(config.url+'/rest/v1/rpc/market_catalog_updates',{
    method:'POST',headers:{apikey:config.publishableKey,'Content-Type':'application/json'},
    credentials:'omit',redirect:'error',signal:AbortSignal.timeout(timeout),cache:'no-store',body:'{}'
  });
  if(!response.ok)throw Error('catalog_unavailable');
  const rows=await response.json();
  if(!Array.isArray(rows)||rows.length>2000)throw Error('catalog_format');
  return rows;
}

export function mergeCatalog(base,changes){
  if(!changes.length)return base;
  const clubs=new Map(base.clubs.map(c=>[c.id,c]));
  const players=new Map(base.players.map(p=>[p.id,p]));
  const ids=new Map(base.players.filter(p=>p.mister_id).map(p=>[p.mister_id,p.id]));
  const seen=new Set();
  for(const x of changes){
    const p=players.get(x.id),club=clubs.get(x.club_id);
    if(!club||!/^([a-z0-9-]{1,100})$/.test(x.id)||seen.has(x.id)||!/^\d{1,15}$/.test(x.mister_id)
       ||(p?.mister_id&&p.mister_id!==x.mister_id)||(ids.has(x.mister_id)&&ids.get(x.mister_id)!==x.id)
       ||typeof x.active!=='boolean'||!['PT','DF','MC','DL'].includes(x.position)
       ||typeof x.display_name!=='string'||!x.display_name||/[<>]/.test(x.display_name)
       ||!/^[-a-z0-9]+$/.test(x.slug))throw Error('catalog_conflict');
    seen.add(x.id);ids.set(x.mister_id,x.id);
    const source={url:'https://mister.mundodeportivo.com/players/'+x.mister_id+'/'+x.slug,
      club_id:club.mister_id,visible_name:x.display_name,position:x.position,observed_at:x.at};
    players.set(x.id,{...p,id:x.id,display_name:p?.display_name||x.display_name,position:p?.position||x.position,
      mister_id:x.mister_id,club_id:club.id,club_name:club.name,active:x.active,
      photo:p?.photo||'https://cdn-mister.mundodeportivo.com/file/cdn-common/players/'+x.mister_id+'.png',
      mister_source:{...p?.mister_source,...source}});
  }
  const rows=[...players.values()];
  return {...base,players:rows,record_count:rows.filter(p=>p.active!==false).length};
}
export async function currentCatalog(base,config){
  try{return mergeCatalog(base,await updates(config))}catch{return base}
}
