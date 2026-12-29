'use strict';
// execute is the existing connected execute_sql capability, NOT a DB credential.
// Every call is one transaction; recovery context never leaks across calls.
const {isDeepStrictEqual:same} = require('node:util');
const {createHash}=require('node:crypto');
const {errorCode}=require('./trace-journal.cjs');
const {clubWeights,WEIGHT_POLICY}=require('./source-weights.cjs');
const {SIGNAL_POLICY}=require('../../forecast-predicted11-method.js');
const DESTINATION = Object.freeze({link_id:'link_6aad67ea13208191b8315f9bb7f2cce7',project_id:'pyahosamoisqcbpvzwka'});
const literal = value => {
  const body = typeof value === 'string' ? value : JSON.stringify(value);
  let tag = '$forecast$';
  while (body.includes(tag)) tag = tag.slice(0,-1) + 'x$';
  return tag + body + tag;
};
class SeasonGateway {
  constructor({execute,runKey,recoveryRequest=null,trace=null}) {
    if (!/^season-[a-z0-9-]+$/.test(runKey) || recoveryRequest !== null && !/^[a-f0-9-]{36}$/.test(recoveryRequest)) throw Error('Invalid run context');
    this.execute = execute; this.runKey = runKey; this.recoveryRequest = recoveryRequest;this.trace=trace;
  }
  async query(sql,{phase='sql',team=null}={}) {
    const started=Date.now();
    this.trace?.record({phase,status:'started',team,body_sha256:createHash('sha256').update(sql).digest('hex')});
    const batch=this.trace?.pendingBatch();
    // Trace commits before the sporting transaction. A missing/broken trace sink
    // cannot block the sporting query; retained JSONL is replayed and verified at close.
    const prefix=batch?.events.length?`BEGIN; DO $trace$ BEGIN PERFORM automation_ops.record_trace(${literal(batch)}::jsonb); EXCEPTION WHEN OTHERS THEN NULL; END $trace$; COMMIT;\n`:'';
    const query = `${prefix}BEGIN;\nSELECT set_config('forecast_season.recovery_request',${literal(this.recoveryRequest || '')},true);\n${sql}\nCOMMIT;`;
    // Adapter returns the row named result; rejects transport or SQL errors.
    try {
      const result=await this.execute({...DESTINATION,query});
      if(batch?.events.length)this.trace.markSent(batch);
      this.trace?.record({phase,status:'completed',team,duration_ms:Date.now()-started,response_sha256:createHash('sha256').update(JSON.stringify(result)??'null').digest('hex')});
      return result;
    } catch(error) {this.trace?.record({phase,status:'error',team,duration_ms:Date.now()-started,error_code:errorCode(error)});throw error;}
  }
  async flushTrace() {
    if(!this.trace)return {accepted:false,events:0,error_code:'trace_disabled'};
    const snapshot=this.trace.events.slice(),target=snapshot.length;
    if(!target)return {accepted:true,events:0,unconfirmed:0};
    try {
      const identity=this.trace.identity;
      // Verify previously piggybacked events first. Only missing events are resent;
      // a long run does not retransmit its entire journal at close.
      const receipt=await this.execute({...DESTINATION,query:`WITH stored AS (
        SELECT seq,event->>'event_sha256' AS digest,run_key,code_sha FROM automation_ops.trace_events
        WHERE execution_key=${literal(identity.execution_key)} AND process_id=${literal(identity.process_id)}::uuid AND seq<=${target}
      ) SELECT jsonb_build_object('events',(SELECT count(*) FROM stored),
        'missing',(SELECT coalesce(jsonb_agg(s),'[]'::jsonb) FROM generate_series(1,${target}) s WHERE NOT EXISTS(SELECT 1 FROM stored WHERE seq=s)),
        'digest',(SELECT md5(coalesce(string_agg(digest,'' ORDER BY seq),'')) FROM stored),
        'identity_matches',NOT EXISTS(SELECT 1 FROM stored WHERE run_key<>${literal(identity.run_key)} OR code_sha<>${literal(identity.code_sha)})) AS result;`},{trace:false});
      if(!Array.isArray(receipt?.missing)||new Set(receipt.missing).size!==receipt.missing.length||receipt.missing.some(n=>!Number.isInteger(n)||n<1||n>target))throw Error('Trace receipt mismatch');
      const missing=new Set(receipt.missing),present=snapshot.filter(e=>!missing.has(e.seq));
      if(receipt.identity_matches!==true||receipt.events!==present.length||receipt.digest!==createHash('md5').update(present.map(e=>e.event_sha256).join('')).digest('hex'))throw Error('Trace receipt mismatch');
      const replay=snapshot.filter(e=>missing.has(e.seq));
      for(let from=0;from<replay.length;from+=64){
        const batch={...identity,events:replay.slice(from,from+64)};
        const result=await this.execute({...DESTINATION,query:`SELECT automation_ops.record_trace(${literal(batch)}::jsonb) AS result;`},{trace:false});
        if(result?.accepted!==true||result.events!==batch.events.length)throw Error('Trace acknowledgement mismatch');
      }
      this.trace.ack({...identity,events:snapshot});
      return {accepted:true,events:target,unconfirmed:this.trace.events.length-target};
    } catch(error){return {accepted:false,events:this.trace.confirmedThrough,error_code:errorCode(error),unconfirmed:this.trace.events.length-this.trace.confirmedThrough};}
  }
  async state(team=null) {
    return this.query(`SELECT jsonb_build_object('observed_at',clock_timestamp(),'run',(SELECT to_jsonb(r) FROM forecast_season.runs r WHERE key=${literal(this.runKey)}),
      'recovery',(SELECT to_jsonb(q) ${this.recoveryRequest ? "|| jsonb_build_object('source_slot_at',(SELECT src.slot_at FROM forecast_season.runs src WHERE src.key=q.source_run_key))" : ''} FROM forecast_season.recovery_requests q WHERE run_key=${literal(this.runKey)}),
      'attempts',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM forecast_season.attempts a WHERE run_key=${literal(this.runKey)}),'[]'::jsonb),
      'draft',(SELECT to_jsonb(d) FROM forecast_season.drafts d WHERE team=${literal(team)}),
      'public',(SELECT to_jsonb(p) FROM public.forecast_season_public p WHERE team=${literal(team)})) AS result;`,{phase:'state',team});
  }
  plan(team=null) { return this.query(`WITH plan AS MATERIALIZED (SELECT forecast_season.plan() p)
    SELECT p || jsonb_build_object('teams',coalesce((SELECT jsonb_agg(item ||
      jsonb_build_object('predicted11_locator',(SELECT jsonb_build_object('fixture_key',h.fixture_key,
        'team',h.team,'url',s->>'url','published_at',h.published_at)
        FROM forecast_history.snapshots h CROSS JOIN LATERAL jsonb_array_elements(h.projection->'sources') s
        WHERE ${team===null?'true':`item->>'team'=${literal(team)}`} AND h.fixture_key=item->'fixture'->>'key' AND h.team IN (item->'fixture'->>'home',item->'fixture'->>'away')
          AND s->>'id'='predicted11' AND s->>'status' IN ('read','pending')
          AND s->>'url' ~ '^https://www\\.predicted11\\.com/es/laliga/partido/[0-9]+-[a-z0-9-]+$'
        ORDER BY h.published_at DESC,h.id DESC LIMIT 1)) ORDER BY ord)
      FROM jsonb_array_elements(p->'teams') WITH ORDINALITY t(item,ord)),'[]'::jsonb)) AS result FROM plan;`,{phase:'plan'}); }
  fairProfile(team,day) {
    if(!Number.isInteger(day)||day<22||day>38)throw Error('Jornada de pesos inválida');
    return this.query(`SELECT forecast_fair.profile(${literal(team)},${day}) AS result;`,{phase:'plan',team});
  }
  roster(team) {
    // Same transaction and roster scope. Market data is an identity hint only.
    return this.query(`WITH changes AS MATERIALIZED (
      SELECT item FROM jsonb_array_elements(public.market_catalog_updates()) AS item
      WHERE item->>'club_id'=${literal(team)} AND item->'active'='true'::jsonb
    ) SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',r.id,'name',r.name,'team',r.team,'market_mister_id',
      (SELECT min(item->>'mister_id') FROM changes WHERE item->>'id'=r.id HAVING count(*)=1)
    )) ORDER BY r.id),'[]'::jsonb) AS result FROM forecast_league.roster r WHERE r.team=${literal(team)};`,{phase:'roster',team});
  }
  guard(team, allowed='missing') {
    if (!/^[a-z0-9-]+$/.test(team)) throw Error('Invalid team ID');
    const attempt = allowed === 'saved' ? `NOT EXISTS(SELECT 1 FROM forecast_season.attempts WHERE key=${literal(this.runKey+'-'+team)} AND outcome='saved')` : `EXISTS(SELECT 1 FROM forecast_season.attempts WHERE run_key=${literal(this.runKey)} AND team=${literal(team)})`;
    return `DO $guard$ BEGIN
      PERFORM 1 FROM forecast_season.control FOR UPDATE;
      PERFORM forecast_season.check_attempt(${literal(this.runKey)},${literal(team)});
      IF ${attempt} THEN RAISE EXCEPTION 'Attempt changed; reread before mutation' USING ERRCODE='40001'; END IF;
      IF EXISTS(SELECT 1 FROM forecast_season.recovery_requests q JOIN forecast_season.runs r ON r.key=q.run_key
        WHERE q.closed_at IS NULL AND q.expires_at>clock_timestamp() AND q.run_key<>${literal(this.runKey)} AND r.expected ? ${literal(team)})
        THEN RAISE EXCEPTION 'Overlapping active recovery' USING ERRCODE='40001'; END IF;
    END $guard$;`;
  }
  async validate(team, fixture, payload, {discovering=false}={}) {
    const assess = fixture.matchday>=22?`forecast_fair.assess(x->'assessment',${literal(team)},${literal(SIGNAL_POLICY)},${literal(payload.source_weights)}::jsonb)`:`forecast_publish.assess_club_v1(x->'assessment',${literal(team)},${literal(SIGNAL_POLICY)})`;
    const assessments = [...payload.proposal.players,...payload.proposal.candidates].map(p => ({id:p.id,assessment:p.assessment}));
    return this.query(`${this.guard(team)}
      ${discovering ? `DO $before$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(forecast_season.plan()->'teams') t
          WHERE t->>'team'=${literal(team)} AND t->>'paused'='false' AND (t->>'needs_fixture'='true' OR t->'fixture'->>'key'=${literal(fixture.key)}))
        THEN RAISE EXCEPTION 'Calendar plan changed before registration' USING ERRCODE='40001'; END IF;
      END $before$;` : ''}
      SELECT forecast_season.register_fixture(${literal(fixture)}::jsonb);
      ${discovering ? `DO $after$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(forecast_season.plan()->'teams') t
          WHERE t->>'team'=${literal(team)} AND t->'fixture'->>'key'=${literal(fixture.key)})
        THEN RAISE EXCEPTION 'Discovered fixture is not next in the server plan' USING ERRCODE='40001'; END IF;
      END $after$;` : ''}
      SELECT jsonb_build_object('scores',(SELECT jsonb_agg(jsonb_build_object('id',x->>'id','probability',${assess})) FROM jsonb_array_elements(${literal(assessments)}::jsonb) x),
      'projection',forecast_season.build_team(${literal(payload)}::jsonb,interval '2 hours')) AS result;`,{phase:'validate',team});
  }
  save(team,payload) { return this.query(`${this.guard(team)} SELECT forecast_season.save_draft(${literal(this.runKey)},${literal(payload)}::jsonb) AS result;`,{phase:'save',team}); }
  deliver(team) { return this.query(`${this.guard(team,'saved')} SELECT forecast_season.deliver(${literal(this.runKey+'-'+team)}) AS result;`,{phase:'deliver',team}); }
  block(team,reason,checks) { return this.query(`${this.guard(team)} SELECT forecast_season.block_team(${literal(this.runKey)},${literal(team)},${literal(reason)},${literal(checks)}::jsonb) AS result;`,{phase:'block',team}); }
  audit() { return this.query(`SELECT jsonb_build_object('observed_at',clock_timestamp(),'teams',(
    SELECT jsonb_agg(jsonb_build_object('team',e.team,'outcome',coalesce(a.outcome,'missing'),'public_matches',coalesce(
      a.outcome='published' AND p.status='published' AND p.payload=d.projection AND d.run_key=a.key
      AND p.published_at=a.published_at AND p.published_at>=r.started_at
      AND p.payload->>'fixture_key'=a.fixture_key AND p.payload->>'team'=e.team
      AND jsonb_array_length(p.payload->'players')=11
      AND (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(p.payload->'players') x)=11,false)) ORDER BY e.team)
    FROM forecast_season.runs r CROSS JOIN LATERAL jsonb_array_elements_text(r.expected) e(team)
    LEFT JOIN forecast_season.attempts a ON a.run_key=r.key AND a.team=e.team
    LEFT JOIN forecast_season.drafts d ON d.team=e.team LEFT JOIN public.forecast_season_public p ON p.team=e.team
    WHERE r.key=${literal(this.runKey)})) AS result;`,{phase:'audit'}); }
  finish() { return this.query(`SELECT forecast_season.finish_run(${literal(this.runKey)}) AS result;`,{phase:'finish'}); }
}
function verifyPublication(state,team,projection,{fresh=false,notBefore,fairWeights}={}) {
  const a = state.attempts.find(a => a.team === team), p = state.public;
  if (a?.outcome !== 'published') return false;
  if (!projection || p?.status !== 'published' || !same(p.payload,projection) ||
    p.payload.team !== team || p.payload.fixture_key !== a.fixture_key ||
    Date.parse(p.published_at) !== Date.parse(a.published_at) ||
    !Number.isFinite(Date.parse(p.published_at)) || Date.parse(p.published_at) < Date.parse(state.run.started_at) ||
    p.payload.players?.length !== 11 || new Set(p.payload.players.map(x => x.id)).size !== 11) throw Error(team + ': la fila pública no coincide con la entrega');
  if (fresh && (p.payload.method_version !== 'editorial-v6' || p.payload.weight_policy !== WEIGHT_POLICY || p.payload.signal_policy !== SIGNAL_POLICY ||
    !same(p.payload.source_weights,clubWeights(team,fairWeights)) || !Array.isArray(p.payload.candidates) ||
    new Set(p.payload.candidates.map(x => x.id)).size !== p.payload.candidates.length ||
    p.payload.candidates.some(x => p.payload.players.some(y => y.id === x.id)) ||
    !Number.isFinite(Date.parse(p.payload.evidence_at)) || Date.parse(p.payload.evidence_at) < Date.parse(notBefore))) throw Error(team + ': publicación nueva sin evidencia/candidatos válidos');
  return true;
}
module.exports = {SeasonGateway,verifyPublication,literal,DESTINATION};
