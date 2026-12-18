'use strict';
// Generate one transactional, scoped refresh from an already reviewed focus.
// This CLI has no credentials and never runs SQL or downloads another page.
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {build,verify}=require('./director-focus.cjs');
const {literal}=require('./forecast/season-gateway.cjs');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
function refreshSQL(request,built,projection,notice,now=Date.now()){
  const {payload,fixture}=built;
  const {team,fixture_key,matchday}=payload;
  verify(built,projection);
  if(!/^[a-z0-9-]+$/.test(team)||payload.season!=='2026-27'||request.packet.team!==team||
     request.packet.expected_fixture.key!==fixture_key||fixture.key!==fixture_key||
     notice.team!==team||notice.fixture_key!==fixture_key||notice.verified!==true||
     !Number.isInteger(matchday)||projection.matchday!==matchday||
     !(Date.parse(request.published_at)<Date.parse(projection.evidence_at)&&
     Date.parse(projection.evidence_at)>=Date.parse(request.window.notBefore)&&
     Date.parse(projection.evidence_at)<=now&&now<Date.parse(request.window.expiresAt)&&
     now<Date.parse(fixture.kickoff_at)))throw Error('stale_or_unverified_focus');
  const {reason,url,absent}=notice;
  if(typeof reason!=='string'||reason.trim().length<12||reason.length>420||
     typeof url!=='string'||url.length>400||!/^https:\/\//.test(url)||
     new URL(url).username||new URL(url).password||!Array.isArray(absent)||
     absent.some(id=>!request.roster.some(p=>p.id===id&&p.team===team)||
       projection.players.some(p=>p.id===id)))throw Error('invalid_notice_or_absence');
  // The existing explicit single-club request records the previous projection.
  // The scheduled recovery path for missing teams remains independent.
  const data={id:randomUUID(),team,fixture,payload,previous:request.published_at,
    expires:request.window.expiresAt,reason:'Director J'+matchday+' · '+reason+' · '+url,
    players:projection.players,candidates:projection.candidates,formation:projection.formation};
  let tag='$club$';
  const value=literal(data);
  while(value.includes(tag))tag=tag.slice(0,-1)+'x$';
  return `do ${tag}
declare
  x jsonb:=${value}::jsonb;
  club text:=x->>'team'; f jsonb:=x->'fixture'; base_run text;
  run text; receipt jsonb; before_row public.forecast_season_public%rowtype;
begin
  perform 1 from forecast_season.control where mode='automatic' for update;
  if not found or now()>=(x->>'expires')::timestamptz or now()>=(f->>'kickoff_at')::timestamptz
    then raise exception 'closed_or_manual'; end if;
  select p.* into strict before_row from public.forecast_season_public p
    join forecast_season.drafts d using(team) join forecast_season.fixtures g on g.key=d.fixture_key
    where p.team=club and p.status='published' and not d.paused and d.outcome='published'
      and p.published_at=(x->>'previous')::timestamptz and p.payload->>'fixture_key'=f->>'key'
      and g.key=f->>'key' and g.matchday=(f->>'matchday')::int and g.kickoff_at=(f->>'kickoff_at')::timestamptz
      and g.home=f->>'home' and g.away=f->>'away';
  if before_row.payload->'players'=x->'players' and before_row.payload->'candidates'=x->'candidates'
     and before_row.payload->'formation'=x->'formation' then return; end if;
  select r.key into strict base_run from forecast_season.runs r
    join forecast_season.attempts a on a.run_key=r.key and a.team=club
    where r.key ~ '^season-[0-9]{8}-[0-9]{4}$' and r.slot_at between now()-interval '24 hours' and now()
      and r.expected ? club and a.outcome='published' and a.fixture_key=f->>'key'
    order by r.slot_at desc limit 1;
  receipt:=forecast_season.begin_recovery((x->>'id')::uuid,base_run,jsonb_build_array(club),x->>'reason',false);
  run:=receipt->>'run_key';
  if run is null or forecast_season.plan()->>'run_key' is distinct from run
     or (forecast_season.plan()#>>'{teams,0,fixture,key}') is distinct from f->>'key'
    then raise exception 'unexpected_refresh_scope'; end if;
  perform forecast_season.register_fixture(f);
  receipt:=forecast_season.save_draft(run,x->'payload');
  if receipt->>'outcome' is distinct from 'saved' then raise exception 'draft_not_saved'; end if;
  receipt:=forecast_season.deliver(receipt->>'key');
  if receipt->>'outcome' is distinct from 'published' or not exists(
    select from public.forecast_season_public p where p.team=club and p.status='published'
      and p.published_at>before_row.published_at and p.payload->>'fixture_key'=f->>'key'
      and p.payload->'formation'=x->'formation' and p.payload->'players'=x->'players'
      and p.payload->'candidates'=x->'candidates'
      and (p.payload->>'evidence_at')::timestamptz>(before_row.payload->>'evidence_at')::timestamptz)
    then raise exception 'publication_mismatch'; end if;
  receipt:=forecast_season.finish_run(run);
  if receipt->>'complete' is distinct from 'true' or receipt->>'published' is distinct from '1'
    then raise exception 'incomplete_refresh'; end if;
end;
${tag};
select p.team,p.status,p.published_at,p.payload->>'fixture_key' as fixture,
  p.payload->>'formation' as formation,d.run_key,
  (select jsonb_agg(jsonb_build_array(t->>'id',t->'probability') order by (t->>'slot')::int)
   from jsonb_array_elements(p.payload->'players') t) as xi
from public.forecast_season_public p join forecast_season.drafts d using(team)
where p.team=${literal(team)};`;
}
if(require.main===module){
  const prefix=process.argv[2];
  const req=read(prefix+'.json');
  const sql=refreshSQL(req,build(req,read(prefix+'.review.json')),read(prefix+'.projection.json'),read(prefix+'.notice.json'));
  fs.writeFileSync(prefix+'.refresh.sql',sql,{flag:'wx',mode:0o600});
}
module.exports={refreshSQL};
