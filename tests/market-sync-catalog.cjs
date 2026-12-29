'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {compareCatalog,outsideRegistration}=require('../scripts/mister-market/catalog-sync.cjs');
const catalog=require('../catalog/players.json');
const sql=fs.readFileSync(require.resolve('../supabase/migrations/20261229045000_mister_market_catalog.sql'),'utf8');
const map=JSON.parse(sql.split('$clubs$')[1]);
const batch=JSON.parse(sql.split('$data$')[1]);
function fixture(){
 const clubs=catalog.clubs.map(c=>({id:c.mister_id,name:Object.keys(map).find(k=>map[k]===c.id)}));
 const absent=new Set(batch.pending.map(x=>x[1]));
 const players=catalog.players.filter(p=>p.mister_id&&p.active!==false&&!absent.has(p.mister_id)).map(p=>({
   playerId:p.mister_id,clubId:catalog.clubs.find(c=>c.id===p.club_id).mister_id,
   sourceUrl:p.mister_source?.url||'https://mister.mundodeportivo.com/players/'+p.mister_id+'/unknown',
   position:p.mister_source?.position||p.position,name:p.mister_source?.visible_name||p.display_name}));
 return {leagueId:'649733',season:'2026-27',completedAt:'2026-12-29T04:31:23Z',snapshotHash:'verified',catalogComplete:true,clubs,players};
}
const next=s=>({...structuredClone(s),completedAt:new Date(+new Date(s.completedAt)+3600000).toISOString()});
const fresh={playerId:'98765432',clubId:'15',name:'F. Prueba',position:'DF',sourceUrl:'https://mister.mundodeportivo.com/players/98765432/fabio-prueba'};
const noProof=async()=>null;

test('20 clubes, identidad única, ausencia, alta repetida, homónimo, traslado, regreso y lectura parcial',async()=>{
 const old=fixture(),current=next(old);assert.equal(old.players.length,542);
 const read=(prev,now)=>compareCatalog(catalog,prev,now,noProof);
 const stable=await read(old,current);
 assert.equal(stable.changes.length,0);assert.equal(stable.pending.length,9);
 current.players.push(fresh);
 assert.equal((await read(old,current)).pending[0][0],'confirm');
 const confirmed=next(current),change=await read(current,confirmed);
 assert.equal(change.changes[0].kind,'add');
 const {mergeCatalog}=await import('../director/catalog-live.mjs');
 const live=mergeCatalog(catalog,change.changes);
 assert.equal(live.players.length,catalog.players.length+1);
 assert.deepEqual(mergeCatalog(live,change.changes),live);
 assert.equal((await compareCatalog(live,current,confirmed,noProof)).changes.length,0);
 assert.throws(()=>mergeCatalog(catalog,[{...change.changes[0],id:'j-morante'}]));
 const ambiguous=next(current);ambiguous.players.at(-1).name='C. Romero';
 assert.equal((await read(ambiguous,next(ambiguous))).pending[0][0],'identity');
 const moved=next(old);moved.players.find(p=>p.playerId==='12944').clubId='15';
 assert.equal((await read(old,moved)).changes.length,0);
 assert.equal((await read(moved,next(moved))).changes[0].kind,'move');
 const back=next(old);back.players.push({...fresh,playerId:'70929',clubId:'1490',name:'J. Carlos Arana',position:'DL',sourceUrl:'https://mister.mundodeportivo.com/players/70929/juan-carlos-arana'});
 assert.equal((await read(back,next(back))).changes[0].kind,'return');
 const partial=next(old);partial.clubs.pop();await assert.rejects(read(old,partial),/coverage/);
});
test('ninguna ausencia, filial o coincidencia de apellido certifica una salida',async()=>{
 const s=fixture(),p=s.players.find(x=>x.playerId==='12944'),t=next(s);
 t.players=t.players.filter(x=>x!==p&&x.playerId!==p.playerId);
 const check=async slug=>slug==='sergio-akieme'?{destination:'Real Oviedo',url:'https://www.laliga.com/jugador/sergio-akieme'}:null;
 assert.equal((await compareCatalog(catalog,s,t,check)).changes.length,0);
 assert.equal((await compareCatalog(catalog,t,next(t),check)).changes[0].kind,'exit');
 const doc='<title>Nombre Apellido LALIGA HYPERMOTION | LALIGA</title><h2>Real Oviedo SAD</h2><h1>NOMBRE APELLIDO</h1>';
 assert.equal(outsideRegistration(doc,'nombre-apellido'),'Real Oviedo SAD');
 assert.equal(outsideRegistration(doc.replace('Real Oviedo','Real Sociedad de Fútbol'),'nombre-apellido'),null);
 assert.equal(outsideRegistration(doc,'otro-apellido'),null);
 assert.equal(outsideRegistration(doc.replace('HYPERMOTION','EA SPORTS'),'nombre-apellido'),null);
});
test('migración completa, control de acceso, disparador, fallo aislado y conservación del histórico',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const q=async (s,p=[])=>(await db.query(s,p)).rows[0];
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema private; create schema forecast_league;create schema cl_monitor;create schema mister_market;
 create table forecast_league.roster(id text primary key,team text,name text);
 create table public.mister_market_public(league_id text, season text, visible bool, revision text,captured_at timestamptz,payload jsonb);
 create table mister_market.worker_runs(mode text,status text,metrics jsonb,revision text);
 create function cl_monitor.overview_v4() returns jsonb language sql as $$select '{"preserved":true}'::jsonb$$;
 create function cl_monitor.regular_summary() returns jsonb language sql as $$select '{}'::jsonb$$;
 `);
 const snapshot=fixture(),publicRows=s=>s.players.map(p=>({id:p.playerId,position:p.position,name:p.name,club:s.clubs.find(c=>c.id===p.clubId).name}));
 const roster=catalog.players.filter(p=>p.id==='sergio-akieme'||!batch.changes.some(x=>x.kind==='add'&&x.id===p.id));
 await q("insert into forecast_league.roster select x->>'id',x->>'club_id',x->>'display_name' from jsonb_array_elements($1) x",[JSON.stringify(roster)]);
 await q("insert into public.mister_market_public values('649733','2026-27',true,'initial',now(),$1)",[JSON.stringify({players:publicRows(snapshot),snapshotHash:'verified'})]);
 await db.exec(sql);
 const count=async()=>Number((await q('select count(*) n from forecast_league.roster')).n);
 assert.equal(await count(),catalog.players.length);
 const overview=(await q('select public.cuban_panel_overview() d')).d;
 assert.equal(overview.preserved,true);assert.equal(overview.catalog.pending.length,9);
 assert.equal(overview.catalog.events.length,27);
 await db.exec('set role anon');
 await assert.rejects(q('select * from private.catalog_ledger'));
 const updates=(await q('select public.market_catalog_updates() d')).d;
 assert.equal(updates.length,27);assert.ok(!JSON.stringify(updates).includes('proof'));
 await db.exec('reset role');
 const s=next(snapshot);s.players.push(fresh);
 const sync=await compareCatalog(catalog,s,next(s),noProof);
 const update=async(rev,data,mode='sync')=>{
  await q("update public.mister_market_public set revision=$1,captured_at=clock_timestamp(),payload=$2",[rev,JSON.stringify({players:publicRows(s),snapshotHash:'verified'})]);
  await q("insert into mister_market.worker_runs values($1,'reading',$2,$3)",[mode,JSON.stringify({catalog:data}),rev]);
  await q("update mister_market.worker_runs set status='published' where revision=$1",[rev]);
 };
 await update('test',sync,'test');assert.equal(await count(),catalog.players.length);
 await update('next',sync);assert.equal(await count(),catalog.players.length+1);
 await update('conflict',{...sync,changes:[{...sync.changes[0],id:'other'}]});
 assert.equal((await q("select status from private.catalog_checks where revision='conflict'")).status,'failed');
 assert.equal((await q("select status from mister_market.worker_runs where revision='conflict'")).status,'published');
 assert.equal(await count(),catalog.players.length+1);
 assert.equal((await q("select name from forecast_league.roster where id='j-carlos-arana'")).name,'J. Carlos Arana');
});

test('Pitarch conserva su ID en Racing y solo un traslado confirmado habilita la referencia en otro club',async t=>{
 const {SeasonGateway}=require('../scripts/forecast/season-gateway.cjs');
 const {identityReference}=require('../scripts/forecast/identity-reference.cjs');
 const {inspectReview}=require('../scripts/forecast/inspect-review.cjs');
 const [pitarch]=catalog.players.filter(p=>p.mister_id==='65188');
 assert.equal(pitarch.id,'t-pitarch');
 assert.equal(pitarch.club_id,'racing-santander');
 assert.equal(pitarch.mister_source.club_id,'1490');
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create schema forecast_league;
 create table forecast_league.roster(id text primary key,team text,name text);
 insert into forecast_league.roster values ('t-pitarch','racing-santander','T. Pitarch');
 create table changes(item jsonb);
 create function public.market_catalog_updates() returns jsonb language sql as $$
 select coalesce(jsonb_agg(item),'[]'::jsonb) from changes $$;`);
 const gateway=new SeasonGateway({runKey:'season-test',execute:async({query})=>(await db.exec(query))[2].rows[0].result});
 const names=['Thiago','Thiago Pitarch','T. Pitarch'],team=pitarch.club_id;
 const roster=await gateway.roster(team);
 const refs=identityReference(team,roster,names);
 assert.equal(refs.requires_review,true);
 assert.deepEqual(refs.candidates.map(x=>x.observed_name),names);
 assert.ok(refs.candidates.every(x=>x.id===pitarch.id && x.verified_alias.team===team));
 assert.deepEqual(await gateway.roster('real-madrid'),[]);
 // Simulate a later transfer while the local copy still lists Racing.
 await db.exec("update forecast_league.roster set team='real-madrid'");
 const reference=async()=>{
   const team='real-madrid',roster=await gateway.roster(team);
   const out=identityReference(team,roster,names);
   assert.equal(out.candidates.some(x=>x.verified_alias),false);
   const report=inspectReview({packet:{team,docs:{}},roster,identity_names:names});
   assert.equal(report.roster[0].profile_url,out.players[0].profile_url);
   return out.players[0].profile_url;
 };
 assert.equal(await reference(),null);
 const change={club_id:'real-madrid',id:pitarch.id,mister_id:'65188',active:true};
 for(const patch of [{active:false},{mister_id:'65189'},{club_id:team},{id:'other'},{}]){
   await db.exec('delete from changes');
   await db.query('insert into changes values ($1)',[JSON.stringify({...change,...patch})]);
   assert.equal(await reference(),Object.keys(patch).length?null:pitarch.mister_source.url);
 }
});
