/* The unmodified directory and published rows remain the market ledger. */
(function(root){
  'use strict';
  const withdrawal=Object.freeze({season:'2026/27',leagueId:'649733',participantId:20,
    name:'Esteban Dominguez',misterId:'15362531',lastMatchday:14,cupExit:11});
  // Mister IDs verified against the published market before the withdrawal.
  const remaining=new Set('13314107 5014980 14549454 5003988 10341686 4987333 4776132 5004779 7070583 14549388 15362521 13316533 12110474 8622640 8622570 12110346 4776436 10309333 7070670'.split(' '));
  function isRemaining(managers){
    return managers.length===remaining.size && new Set(managers.map(m=>m.id)).size===remaining.size
      && managers.every(m=>remaining.has(m.id));
  }
  function project(data){
    const w=withdrawal;
    if(data.currentSeason!==w.season || !data.participants.some(p=>p.id===w.participantId&&p.name===w.name))return data;
    const keep=p=>p.name!==w.name;
    return {...data,withdrawal:w,marketParticipants:data.participants,
      participants:data.participants.filter(keep),general:data.general?.filter(keep),
      champions:{...data.champions,groups:data.champions.groups.map(g=>({...g,teams:g.teams.filter(n=>n!==w.name)}))},
      historicalTables:{...data.historicalTables,seasonArchive:data.historicalTables?.seasonArchive?.map(s=>({...s,results:s.results.filter(keep)}))},
      misterStandings:data.misterStandings?.map(s=>({...s,rows:s.rows.map((p,i)=>({...p,sourceRank:i+1})).filter(keep)}))
    };
  }
  function activeCapture(managers,season){
    if(season!==withdrawal.season||!Array.isArray(managers))return managers;
    const active=managers.filter(m=>String(m.misterManagerId??m.id)!==withdrawal.misterId);
    if(active.length!==19||managers.length>20)throw new Error('Se necesitan los 19 participantes activos de Primera.');
    return active;
  }
  const api={project,withdrawal,isRemaining,activeCapture};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.CubanRoster=api;
})(globalThis);
