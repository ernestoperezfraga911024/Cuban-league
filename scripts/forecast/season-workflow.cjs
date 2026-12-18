'use strict';
const {compile,concreteBlock,EvidenceFailure} = require('./editorial-producer.cjs');
const {LayoutFailure} = require('./lineup-layout.cjs');
const {identityReference} = require('./identity-reference.cjs');
const {reviewPreflight} = require('./review-preflight.cjs');
const {isDeepStrictEqual:same} = require('node:util');
const {verifyPublication} = require('./season-gateway.cjs');
// The existing dispatcher opens the run. This runner never creates/reopens a run,
// modifies a schedule/mode, or treats an unfinished review as a terminal block.
async function runSeason({gateway,teams=null,makeCollector,reviewTeam,onEvent=()=>{}}) {
  const startMs=Date.now(),timing={sql_ms:0,read_ms:0,review_ms:0,sql_calls:0,review_corrections:0};
  const timed=async(key,fn)=>{const start=Date.now();try{return await fn();}finally{timing[key]+=Date.now()-start;}};
  gateway=new Proxy(gateway,{get(target,key){const value=Reflect.get(target,key);return typeof value==='function'?(...args)=>{timing.sql_calls++;return timed('sql_ms',()=>value.apply(target,args));}:value;}});
  let reader, collector, completedLoop=false,interrupted=null;
  const rows=[], started = await gateway.state();
  if (!started.run) throw Error('Open the authorized run through its existing dispatcher first');
  const expected = started.run.expected;
  if (!Array.isArray(expected) || expected.length > 20 || new Set(expected).size !== expected.length) throw Error('Invalid expected team set');
  if(teams!==null&&(!Array.isArray(teams)||!teams.length||new Set(teams).size!==teams.length||teams.some(t=>!expected.includes(t))))throw Error('Selected teams must be a nonempty subset of the authorized run');
  const selected=teams===null?expected:expected.filter(t=>teams.includes(t));
  const excluded=expected.filter(t=>!selected.includes(t));
  const scope={selected_teams:selected,excluded_teams:excluded};
  if ((started.recovery?.request_id || null) !== gateway.recoveryRequest) throw Error('Recovery context does not match run');
  const windowStart = started.recovery?.created_at || started.run.slot_at;
  const expiresAt = started.recovery?.expires_at || new Date(Date.parse(windowStart)+7200000).toISOString();
  const notBefore = started.observed_at;
  const terminalRun = started.run.finished_at || started.recovery?.closed_at;
  if (![notBefore,windowStart,expiresAt].every(v=>Number.isFinite(Date.parse(v))) || !terminalRun && (Date.parse(notBefore) < Date.parse(windowStart) || Date.parse(notBefore) >= Date.parse(expiresAt))) throw Error('Outside real database execution window');
  const event = value => onEvent({...value,metrics:{...timing,wall_ms:Date.now()-startMs}});
  try {
    for (const team of selected) {
      let fresh=false, projection, formationComparison, fairWeights;
      try {
        let state = await gateway.state(team), attempt = state.attempts.find(a => a.team === team);
        if (['published','ready','blocked'].includes(attempt?.outcome)) {
          if (attempt.outcome === 'published') {
            // A newer public/draft row may supersede this terminal attempt. Do not
            // claim that old publication is current when its exact projection is gone.
            projection = state.draft?.run_key === gateway.runKey+'-'+team ? state.draft.projection : null;
            verifyPublication(state,team,projection);
          }
          rows.push({team,outcome:attempt.outcome,new_publication:false});await event(rows.at(-1));continue;
        }
        if (terminalRun) { rows.push({team,outcome:attempt?.outcome || 'missing',reason:'Run already closed'}); continue; }
        if (attempt && attempt.outcome !== 'saved') throw Error('Unknown attempt state: '+attempt.outcome);
        if (!attempt) {
          const plan = await gateway.plan(team);
          if (plan.run_key !== gateway.runKey) throw Error('Plan no longer matches run');
          let item = plan.teams.find(t => t.team === team);
          if (!item || item.paused) throw Error('Club ausente o retirado del plan vigente');
          const discovering = !item.fixture;
          if (!collector) ({reader,collector} = await makeCollector({runKey:gateway.runKey,notBefore,expiresAt}));
          if (discovering) {
            const slotAt = started.recovery ? started.recovery.source_slot_at : started.run.slot_at;
            const fixture = await timed('read_ms',()=>collector.discover(item,{slotAt,observedAt:state.observed_at}));
            item = {...item,fixture};
          }
          const packet = await timed('read_ms',()=>collector.collect(item));
          if (discovering) packet.calendar_discovered = true;
          if (item.fixture.matchday>=22 && gateway.fairProfile) {
            fairWeights = await gateway.fairProfile(team,item.fixture.matchday);
            packet.fair_weights = fairWeights;
          }
          let roster = await gateway.roster(team);
          const identity_names = [...new Set([
            ...Object.values(packet.observations||{}).flat().map(p=>p.name),
            ...(packet.comuniate_alternatives?.players||[]).map(p=>p.name),
            ...Object.values(packet.layouts||{}).flatMap(layout=>(layout.points||[]).map(p=>p.name)),
            ...(packet.predictions||[]).filter(p=>p.status==='complete_unvalidated').flatMap(p=>(p.data?.participacion||[]).map(p=>p.nombre?.trim()))
          ].filter(Boolean))];
          let identity_reference = identityReference(team,roster,identity_names);
          let review,built,correction=null,followups=0;
          for (;;) {
            review = await timed('review_ms',()=>reviewTeam({packet,roster,window:{notBefore,expiresAt},correction,identity_names,identity_reference,
              review_requirements:[
                'Formación dinámica. Revisar los dibujos completos y todas sus parejas. Ejecutar inspect-review.cjs con paquete y revisión local antes de enviar. Comparar la selección propuesta con formation_review y revisar los titulares sin relevo en el dibujo ganador. Registrar formation_comparison en checks. No fijar la formación de la primera fuente.',
                'Regla de Ernesto: si falta un jugador, investigar y verificar identidad y club, buscar duplicados, añadir únicamente la ficha comprobada al catálogo y al roster y conservar evidencia. No bloquear por ausencia del catálogo sin investigar. No inventar IDs externos ni confundir homónimos. Tras el alta confirmada devolver catalog_updated:true e identities explícitas; el runner relee el roster sin cambiar fuentes, fechas ni porcentajes.',
                'En cada puesto queda el mayor porcentaje final calculado entre las opciones tácticamente compatibles. Revisar todas las opciones de las fuentes y declararlas en alternative_id o alternative_ids; el productor las ordena después del cálculo. Nunca conservar un titular por el orden inicial de una fuente. Si el ganador ya ocupa otro puesto, revisar la distribución compatible sin duplicar jugadores ni ocultar la alternativa. Empates conservan la selección revisada en el once base. Solo en la J17 de 2026-27, el productor desempata después a favor de la alternativa visible fuera del once a 0–5 puntos con más apoyos de titular. No alterar porcentajes ni parejas. Salud no interviene.',
                'Resolver todos los nombres observados y alternativas antes de enviar; no corregir solamente el primer nombre de un error.',
                'Un titular puede ser alternativa de otro jugador o dibujo. Conservar todas las alternativas capturadas; el compilador cuenta una sola señal titular por fuente. Solo ignorar la relación de un jugador como alternativa de sí mismo, conservando su titularidad y el cuerpo original.',
                'Revisar cada fila con coordenadas reales. Elegir otra fuente si la formación elegida mezcla posiciones horizontales iguales; nunca fabricar coordenadas.',
                'Para cada titular bajo 70 revisar todas las parejas tácticas en ambos sentidos y conservar alternative_ids. Solo si no hay ningún relevo válido, marcar no_supported_alternative:true en ese jugador de selection.players. Nunca usarlo para omitir una opción válida, un alias pendiente o una revisión incompleta.'
              ]}));
            if(review?.follow){
              if(followups++>=12)throw Error('Additional reading limit reached; review remains missing');
              await timed('read_ms',()=>collector.follow(packet,review.follow.from,review.follow.url));continue;
            }
            if(!review||review.deferred)throw Error(review?.reason||'Editorial review incomplete');
            state=await gateway.state(team);
            if(state.attempts.some(a=>a.team===team))throw Error('Concurrent attempt appeared during reading');
            if(review.catalog_updated===true){
              const refreshed=await gateway.roster(team);
              if(!Array.isArray(refreshed)||new Set(refreshed.map(p=>p.id)).size!==refreshed.length||
                refreshed.some(p=>p.team!==team)||roster.some(p=>!refreshed.some(q=>q.id===p.id&&q.name===p.name&&q.team===p.team)))
                throw Error('Catalog refresh must only add verified players; existing identities cannot change');
              roster=refreshed;identity_reference=identityReference(team,roster,identity_names);
            }
            if(review.failure){
              // A reviewer can otherwise bypass the compile correction by declaring
              // an identity failure, even when the catalog has a verified reference.
              if(review.failure.kind==='identity' && !correction){
                correction={attempt:1,reason:'Revisar identidad contra identity_reference y perfiles del mismo club antes de bloquear: '+review.failure.detail};
                timing.review_corrections++;continue;
              }
              break;
            }
            try{
              const issues=reviewPreflight(packet,review,roster);
              if(issues.length){
                const error=new EvidenceFailure(issues.map(i=>i.message).join('; '));
                error.issues=issues;throw error;
              }
              built=compile(packet,review,roster,{notBefore,expiresAt,observedAt:state.observed_at});break;
            }
            catch(error){
              if(!(error instanceof EvidenceFailure || error instanceof LayoutFailure)||correction)throw error;
              correction={attempt:1,reason:error.message,...(error.issues?{issues:error.issues}:{})};timing.review_corrections++;
              // One correction, same captured bodies/timestamps. A verified
              // catalog addition may refresh the roster explicitly above.
              // Every validator runs again; no inferred aliases or bypass.
            }
          }
          if (review.failure) {
            const failure=concreteBlock(packet,review.failure),before=state.public;
            await gateway.block(team,failure.reason,failure.checks);
            const after=await gateway.state(team),a=after.attempts.find(a=>a.team===team);
            if (a?.outcome!=='blocked' || !same(before?.payload,after.public?.payload) || before?.published_at!==after.public?.published_at) throw Error('Block preservation could not be verified');
            rows.push({team,outcome:'blocked',new_publication:false,reason:failure.reason});await event(rows.at(-1));continue;
          }
          const validation = await gateway.validate(team,built.fixture,built.payload,{discovering});
          projection = validation.projection;
          const proposal=built.payload.proposal;
          if((projection?.formation??projection?.proposal?.formation)!==proposal.formation ||
            !same(projection?.players?.map(p=>p.id),proposal.players.map(p=>p.id)))
            throw Error('El servidor no confirmó la formación y el orden del once');
          formationComparison={...built.layout.comparison,formation:proposal.formation,
            j17:built.layout.promotions.filter(p=>p.rule==='j17-support-v1')};
          const gaps=built.payload.proposal.players.filter(p=>p.unavailable_options).map(p=>p.id);
          if (!same(gaps,projection?.players?.filter(p=>p.alternative_status==='no_supported_option'&&p.alternative===null).map(p=>p.id)))
            throw Error('El servidor no confirmó las excepciones de alternativa');
          const all = [...built.payload.proposal.players,...built.payload.proposal.candidates];
          // assess_club_v1 returns the weighted input. build_team independently
          // verifies the deduction for both starters and displaced candidates.
          const before = new Map(built.layout.bench_adjustments.map(a=>[a.id,a.before]));
          const projected = [...projection.players,...projection.candidates];
          const scores = new Map(validation.scores.map(s=>[s.id,s.probability]));
          const finalScores = new Map(projected.map(s=>[s.id,s.probability]));
          if (validation.scores.length !== all.length || projected.length !== all.length || all.some(p =>
            scores.get(p.id) !== (before.get(p.id) ?? p.probability) || finalScores.get(p.id) !== p.probability
          )) throw Error('Server assessment differs from producer');
          await gateway.save(team,built.payload);
          state = await gateway.state(team);
          if (state.attempts.find(a => a.team === team)?.outcome !== 'saved' || state.draft?.run_key !== gateway.runKey+'-'+team ||
            !state.draft.payload) throw Error('Draft save not verified');
          // Structural comparison, independent of jsonb key order.
          if (!same(state.draft.payload,built.payload) || !same(state.draft.projection,projection)) throw Error('Saved draft differs from validated payload');
          fresh=true;
        } else {
          if (state.draft?.run_key !== gateway.runKey+'-'+team || !state.draft.projection) throw Error('Saved draft superseded');
          projection=state.draft.projection; // Preserve method, dates and payload unchanged.
        }
        await gateway.deliver(team);
        state = await gateway.state(team);
        attempt = state.attempts.find(a => a.team === team);
        if (!['published','ready','blocked'].includes(attempt?.outcome)) throw Error('Delivery did not finish');
        if (attempt.outcome==='ready' && (state.draft?.run_key!==gateway.runKey+'-'+team || !same(state.draft.projection,projection) || !['ready','withdrawn'].includes(state.public?.status))) throw Error('Private ready draft could not be verified');
        const published=verifyPublication(state,team,projection,{fresh,notBefore,fairWeights});
        const uncovered=fresh?projection.players.filter(p=>p.alternative_status==='no_supported_option').map(p=>p.id):[];
        rows.push({team,outcome:attempt.outcome,new_publication:published,reason:attempt.reason || null,
          ...(fresh?{formation_comparison:formationComparison}:{}),
          ...(uncovered.length?{no_supported_alternative:uncovered}:{})});
      } catch (error) {
        let state;
        // Only retry this read. Never blindly retry save/deliver after a lost reply.
        try{state=await gateway.state(team);}catch{
          try{state=await gateway.state(team);}catch(inspectError){interrupted=inspectError.message;}
        }
        const a=state?.attempts.find(a=>a.team===team);
        rows.push({team,outcome:state?(a?.outcome||'missing'):'unknown',verified:false,new_publication:false,reason:error.message});
      }
      await event(rows.at(-1));
      if(interrupted)break;
    }
    completedLoop=true;
  } finally { reader?.close(); }
  if(interrupted){
    const counts={published:0,ready:0,blocked:0,missing:0,saved:0,unknown:0};
    for(const team of expected){const row=rows.find(r=>r.team===team);counts[row?.outcome||'unknown']++;}
    return {run_key:gateway.runKey,expected:expected.length,...scope,counts,publication_complete:false,interrupted:true,
      reason:interrupted,verified_publications:rows.filter(r=>r.outcome==='published'&&r.verified!==false).length,
      teams:rows,metrics:{...reader?.stats(),...timing,wall_ms:Date.now()-startMs}};
  }
  // A scoped pass neither rewrites expected nor closes the full run. Excluded
  // attempts/drafts remain intact; absence is not a terminal sporting block.
  const finish = !terminalRun && completedLoop && !excluded.length ? await gateway.finish() : null;
  const finalState = await gateway.state();
  if (gateway.audit) {
    const audit=await gateway.audit();
    // jsonb_agg returns SQL NULL for an empty expected set. That is a valid
    // no-work run, never evidence that a lineup was published.
    if (expected.length===0 && audit.teams===null) audit.teams=[];
    if (!Array.isArray(audit.teams)) throw Error('Final audit did not return team results');
    if (audit.teams.length!==expected.length || new Set(audit.teams.map(a=>a.team)).size!==expected.length || audit.teams.some(a=>!expected.includes(a.team))) throw Error('Final audit does not cover the expected team set');
    for (const row of rows) {
      const a=audit.teams.find(a=>a.team===row.team);
      if (a.outcome!==row.outcome || row.outcome==='published' && !a.public_matches) {
        row.verified=false;row.new_publication=false;row.reason='Estado público o intento cambió antes de la verificación final';
      }
    }
    finalState.observed_at=audit.observed_at;
    finalState.attempts=audit.teams.filter(a=>a.outcome!=='missing');
  }
  const counts = {published:0,ready:0,blocked:0,missing:0,saved:0};
  for (const team of expected) {
    const a=finalState.attempts.find(a => a.team === team);
    if (a && Object.hasOwn(counts,a.outcome)) counts[a.outcome]++; else counts.missing++;
  }
  return {run_key:gateway.runKey,started_at:notBefore,finished_at:finalState.observed_at,expected:expected.length,...scope,
    counts,verified_publications:rows.filter(r => r.outcome === 'published' && r.verified !== false).length,
    no_eligible_teams:expected.length===0,
    publication_complete:expected.length>0 && !excluded.length && counts.published === expected.length && rows.every(r => r.verified !== false),finish,teams:rows,
    metrics:{...reader?.stats(),...timing,wall_ms:Date.now()-startMs}};
}
module.exports={runSeason};
