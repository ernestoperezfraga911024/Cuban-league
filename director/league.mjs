import {entry} from './entry.mjs?v=336';

// No session, participant ID, price overrides or budget in this request.
export async function sports(config,signal){
  const url=new URL(config.url+'/rest/v1/director_league_sports');
  url.search=new URLSearchParams({select:'scoring,calendar,venues,venueAt:venue_at',season:'eq.2026-27',limit:'1'});
  const response=await fetch(url,{headers:{apikey:config.publishableKey},signal,credentials:'omit',cache:'no-store'});
  if(!response.ok)throw Error('sports_unavailable');
  const rows=await response.json();
  if(!Array.isArray(rows)||rows.length!==1||rows[0]?.scoring?.season!=='2026-27'||
    !Object.keys(rows[0].scoring.cards||{}).length||!Array.isArray(rows[0].calendar))throw Error('sports_missing');
  const {scoring,calendar,venues,venueAt}=rows[0];
  return {scoring,calendar,venues,venueAt};
}

export function mount({host,visit,participant,selected,market,points,catalog,config,initialTab}){
  const verify=()=>!visit.signal.aborted&&host.isConnected&&selected();
  if(!Number.isInteger(participant?.id)||participant.id<2||participant.id>19||
    !participant.name||participant.active===false||!verify())return visit.abort();
  const attachAlerts=(panel,signal)=>{
    import('./push-panel.mjs?v=336').then(m=>{
      if(verify()&&!signal.aborted)m.mountAlerts(panel,signal,null,config,participant);
    }).catch(()=>{});
  };
  entry({host,visit,participant,market,points,catalog,config,verify,initialTab,attachAlerts,readSports:signal=>sports(config,signal)});
}
