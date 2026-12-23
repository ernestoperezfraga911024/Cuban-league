// Read-only projections of already published numbers. Never select a new club XI.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CubanForecastSquadCore = api;
})(globalThis, function () {
  'use strict';
  const names = {futbolfantasy:'FútbolFantasy', jornadaperfecta:'Jornada Perfecta', comuniate:'Comuniate', predicted11:'Predicted11'};
  const roles = {starter:'Titular', alternative:'Alternativa', not_listed:'No figura'};
  const signals = {starter:90, alternative:40, not_listed:25};
  const fmt = new Intl.NumberFormat('es-ES', {maximumFractionDigits:2});
  const positions = ['PT','DF','MC','DL'];
  // Mister shapes observed in settled league XIs. This only lays out the pitch.
  const shapes = ['442','433','352','343','451','532','541','361','334','424','460','550'];
  const order = (a,b) => (b.probability ?? -1) - (a.probability ?? -1) || a.name.localeCompare(b.name,'es');
  const source = (p,id) => p?.source_summary?.find(s => s.id === id);
  const all = p => [...p.players,...(p.candidates || [])];
  const key = (team,id) => team+'/'+id;

  function models(rows, validate) {
    const clubs = new Map(), players = new Map(), duels = [];
    for (const row of rows) {
      const p = row.payload;
      if (row.status !== 'published' || !p || p.team !== row.team || !row.published_at ||
          p.fixture_key !== row.attempted_fixture_key) continue;
      try { validate(p); } catch { continue; }
      clubs.set(p.team,row);
      for (const x of all(p)) players.set(key(p.team,x.id),x);
      for (const a of p.players) {
        const b = a.alternative && players.get(key(p.team,a.alternative.id));
        if (b) duels.push({id:key(p.team,a.id),team:p.team,p,a,b});
      }
    }
    return {clubs,players,duels};
  }

  function squad(market, manager, catalog, model) {
    const members = market.players.filter(x => x.ownerId === manager.id).map(x => {
      const info = catalog.resolve({misterPlayerId:x.id});
      const team = info?.clubId, id = info?.id;
      const p = model.players.get(key(team,id));
      return {id:id || 'mister-'+x.id, marketId:x.id, name:x.name, position:x.position, team,
        club:x.club, photo:info?.photo || x.photo, probability:p?.probability ?? null, starter:!!p?.slot,
        duel:model.duels.find(d => d.team === team && d.a.id === id) || model.duels.find(d => d.team === team && d.b.id === id)};
    }).sort(order);
    const starters = members.filter(x => x.starter);
    const lines = positions.map(pos => starters.filter(x => x.position === pos));
    // Fill exclusively with published starters. Keep vacant slots and overflow explicit.
    let best;
    for (const shape of shapes) {
      const pitch = [1,...shape.split('').map(Number)].map((n,i) => Array.from({length:n},(_,j) => lines[i][j] || null));
      const onField = pitch.flat().filter(Boolean);
      const sum = onField.reduce((total,x) => total + x.probability,0);
      if (!best || onField.length > best.onField.length || (onField.length === best.onField.length && sum > best.sum))
        best = {onField, pitch, sum, shape:shape.split('').join('-')};
    }
    return {...best,members,starters,others:members.filter(x => !best.onField.includes(x)),
      doubts:starters.filter(x => x.probability < 70).sort((a,b) => order(b,a))};
  }

  // Explain source contributions only when the publication declares this policy.
  // The two headline percentages ALWAYS come straight from the public feed.
  function explain({p,a,b}) {
    const supported = p.signal_policy === 'base-signals-90-40-25' && p.weight_policy === 'club-weights-v1';
    const ids = Object.keys(names);
    const weights = ids.map(id => id === 'predicted11' && !p.sources.find(s=>s.id===id)?.ballots ? 0 : p.source_weights?.[id]);
    const total = weights.reduce((n,x) => n+x,0);
    const lines = ids.map((id,i) => {
      const weight = supported && total ? weights[i]/total : null;
      const cells = [a,b].map(person => {
        const s = source(person,id);
        if (!s) return {label:'Sin datos',note:'',value:null};
        if (id === 'predicted11') return s.ballots && Number.isInteger(s.votes)
          ? {label:s.votes+' de '+s.ballots,note:'votos',value:100*s.votes/s.ballots}
          : {label:'Sin datos',note:'Sin votos',value:null};
        const inferred = s.probability === null && supported;
        const value = inferred ? signals[s.prediction] : s.probability;
        return {label:Number.isInteger(value)?value+'%'+(inferred?'*':''):'—',note:roles[s.prediction] || '',inferred,value};
      });
      const points = cells.map(x => Number.isFinite(x.value) && weight !== null ? x.value*weight : null);
      return {id,name:names[id],weight:weight===null?'—':fmt.format(weight*100)+'%',cells,points,
        margin:points.includes(null)?0:points[0]-points[1]};
    });
    const cause = [...lines].sort((x,y)=>y.margin-x.margin)[0];
    let title='Elección del once publicado', detail='La formación y las alternativas corresponden a la previsión del club.';
    if (b.slot) {
      title='Ambos figuran en el once';
      detail=b.name+' también ocupa otro puesto en la formación publicada.';
    } else if (a.probability===b.probability) {
      title='Empate en el porcentaje publicado';
      detail='El once sitúa a '+a.name+' en este puesto y a '+b.name+' como alternativa.';
    } else if (cause.margin>0 && a.probability>b.probability) {
      title='La clave está en '+cause.name;
      const [first,second]=cause.cells;
      const context=first.note==='Titular' && second.note==='No figura'?'Incluye a '+a.name+' en su once y omite a '+b.name+'. ':'';
      detail=context+'Con un peso del '+cause.weight+', aporta '+fmt.format(cause.points[0])+' puntos a '+a.name+' y '+fmt.format(cause.points[1])+' a '+b.name+'.';
    }
    return {lines,title,detail};
  }

  function snapshot(model) {
    return [...model.clubs.values()].map(({team,payload:p,published_at})=>({
      team,fixture_key:p.fixture_key,previous_at:published_at,
      players:all(p).map(x=>({id:x.id,name:x.name,probability:x.probability,starter:!!x.slot,
        alternative:x.alternative?.id || null,source_summary:x.source_summary}))
    }));
  }
  function sourceChange(id,label,from,to) {
    if (!from || !to) return from?label+' deja de aportar datos.':to?label+' vuelve a aportar datos.':'';
    if (id==='predicted11') {
      const votes=s=>s.ballots?s.votes+' de '+s.ballots:'sin votos';
      return votes(from)===votes(to)?'':label+' cambia su votación ('+votes(from)+' → '+votes(to)+').';
    }
    const role=s=>(roles[s.prediction] || '').toLowerCase();
    if (from.prediction!==to.prediction) {
      if (to.prediction==='not_listed') return label+' dejó de incluirlo como '+role(from)+'.';
      const extra=Number.isInteger(to.probability)?' con un '+to.probability+'%':'';
      return label+' ahora lo incluye como '+role(to)+extra+'.';
    }
    if (from.probability===to.probability) return '';
    if (Number.isInteger(to.probability)) {
      const was=Number.isInteger(from.probability)?' del '+from.probability+'% al ':' al ';
      return label+' '+(to.probability>from.probability && from.probability!=null?'sube':from.probability!=null?'baja':'actualiza')+was+to.probability+'%.';
    }
    return label+' lo mantiene como '+role(to)+' y retira el '+from.probability+'%.';
  }
  function reason(before,now,oldPlayers,newPlayers) {
    if (!before) return 'Entra en '+(now.slot?'el once probable.':'las estimaciones publicadas.');
    if (!now) return 'Deja de figurar en la previsión. Sin porcentaje nuevo.';
    const changes=[];
    if (before.starter!==!!now.slot) changes.push(now.slot?'Entra en el once.':'Sale del once.');
    for (const [id,label] of Object.entries(names)) {
      const description=sourceChange(id,label,source(before,id),source(now,id));
      if (description) changes.push(description);
    }
    const was=oldPlayers.find(x=>x.alternative===before.id);
    const next=newPlayers.find(x=>x.alternative?.id===now.id);
    if (was && !next && !now.slot) changes.push('Ya no figura como relevo de '+was.name+'.');
    if (next && was?.id!==next.id) changes.push('Ahora es la alternativa de '+next.name+'.');
    if (before.alternative!==(now.alternative?.id || null)) changes.push(now.alternative?'Nueva alternativa, '+now.alternative.name+'.':'Ya no figura una alternativa para este puesto.');
    return changes.join(' ') || 'La publicación actualiza el porcentaje sin cambios visibles en las fuentes.';
  }
  function compare(model, previous) {
    const changes=[], comparisons=[];
    for (const {team,payload:p,published_at} of model.clubs.values()) {
      const old=previous.find(x=>x?.team===team && x.fixture_key===p.fixture_key &&
        (!x.current_at || Date.parse(x.current_at)===Date.parse(published_at)) &&
        Date.parse(x.previous_at)<Date.parse(published_at));
      if (!old || !Array.isArray(old.players)) continue;
      comparisons.push({team,from:old.previous_at,to:published_at});
      const before=new Map(old.players.map(x=>[x.id,x])), after=new Map(all(p).map(x=>[x.id,x]));
      for (const id of new Set([...before.keys(),...after.keys()])) {
        const a=before.get(id), b=after.get(id);
        if (a && b && a.probability===b.probability && a.starter===!!b.slot && a.alternative===(b.alternative?.id || null)) continue;
        changes.push({team,id,name:b?.name || a.name,from:old.previous_at,to:published_at,
          prev:a?.probability ?? null,probability:b?.probability ?? null,delta:a&&b?b.probability-a.probability:null,
          reason:reason(a,b,old.players,p.players)});
      }
    }
    return {changes,comparisons};
  }
  return {models,squad,explain,snapshot,compare,key};
});
