-- Immutable, season-scoped forecast comparison. Never replace the sporting history.
set local lock_timeout='5s';
create schema forecast_fair;
revoke all on schema forecast_fair from public,anon,authenticated,service_role;
alter default privileges in schema forecast_fair revoke execute on functions from public;
create table forecast_fair.rounds(
  j int primary key check(j between 13 and 38),deadline timestamptz not null,
  sealed_at timestamptz not null default clock_timestamp(),reconstructed boolean not null
);
create table forecast_fair.picks(
  j int not null references forecast_fair.rounds,fixture text not null,team text not null,
  source text not null,observed timestamptz not null,ids jsonb not null check(jsonb_array_length(ids)=11),
  origin text not null,primary key(j,team,source)
);
create table forecast_fair.readings(
  fixture text not null,team text not null,source text not null,observed timestamptz not null,
  kickoff timestamptz not null,ids jsonb not null,received timestamptz not null default clock_timestamp(),
  primary key(fixture,team,source,observed)
);
create table forecast_fair.jobs(
  fixture text primary key,deadline timestamptz not null,kickoff timestamptz not null,
  attempt integer not null default 0,ticket uuid unique,issued timestamptz,claimed boolean default false,
  finished timestamptz,accepted int,probe boolean not null default false
);
create function forecast_fair.immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'La captura original es inmutable'; end $$;
create trigger preserve_round before update or delete on forecast_fair.rounds for each row execute function forecast_fair.immutable();
create trigger preserve_picks before update or delete on forecast_fair.picks for each row execute function forecast_fair.immutable();
create trigger preserve_readings before update or delete on forecast_fair.readings for each row execute function forecast_fair.immutable();

create view forecast_fair.calendar as
 select f.matchday j,least(min(f.kickoff_at),(select min((day->>'kickoff')::timestamptz)
  from public.director_league_sports s cross join lateral jsonb_array_elements(s.calendar) day
  where s.season='2026-27' and day->>'day'=f.matchday::text)) deadline,count(*) games
 from forecast_season.fixtures f where f.season='2026-27' and f.matchday between 13 and 38 group by 1;
create function forecast_fair.complete(ids jsonb) returns boolean language sql immutable set search_path='' as $$
 select case when jsonb_typeof(ids)='array' then jsonb_array_length(ids)=11 and
  (select count(distinct v)=11 from jsonb_array_elements_text(ids) v where v ~ '^[a-z0-9-]+$') else false end
$$;

-- The leader of the club is the only comparable P11 forecast, including for older formats.
create function forecast_fair.ballots(sources jsonb)
returns table(source text,observed timestamptz,ids jsonb) language sql stable set search_path='' as $$
 with src as (select a from jsonb_array_elements(sources) a where a->>'status'='read')
 select a->>'id',(a->>'fetched_at')::timestamptz,a->'starter_ids' from src
 where a->>'id' in ('futbolfantasy','comuniate','jornadaperfecta')
 union all
 select 'predicted11',greatest((a->>'fetched_at')::timestamptz,(r->>'fetched_at')::timestamptz,
   (p->>'fetched_at')::timestamptz),p->'starter_ids'
 from src cross join lateral jsonb_array_elements(nullif(a->'rankings','null')) r
 cross join lateral jsonb_array_elements(r->'authors') u cross join lateral jsonb_array_elements(nullif(a->'predictions','null')) p
 where a->>'id'='predicted11' and r->>'kind'='club' and u->>'rank'='1'
 and u->>'id'=p->>'author_id' and p->>'status'='read' and u->>'url' not ilike '%/usuario/futbolfantasy?%'
 and p->>'fetched_at' is not null and r->>'fetched_at' is not null and a->>'fetched_at' is not null
$$;
create function forecast_fair.seal(n int) returns void language plpgsql set search_path='' as $$
declare t timestamptz;
begin
 select deadline into t from forecast_fair.calendar where j=n;
 if t is null or t>clock_timestamp() then return; end if;
 insert into forecast_fair.rounds(j,deadline,reconstructed) values(n,t,t<'2026-12-18 00:00Z') on conflict do nothing;
 if not found then return; end if;
 with snaps as materialized (
  select s.*,f.kickoff_at from forecast_history.snapshots s join forecast_season.fixtures f on s.fixture_key=f.key
  where f.season='2026-27' and f.matchday=n and (s.projection->>'kickoff_at')::timestamptz=f.kickoff_at
 ), options as (
  select fixture_key,team,'cuban' source,published_at observed,
   (select jsonb_agg(p->>'id') from jsonb_array_elements(projection->'players') p) ids,id origin,published_at
  from snaps where published_at<t and not exists(select 1 from jsonb_array_elements(projection->'sources') s
      where s->>'fetched_at' is null or (s->>'fetched_at')::timestamptz>=t)
  union all
  select fixture_key,team,b.source,b.observed,b.ids,s.id,s.published_at
   from snaps s cross join lateral forecast_fair.ballots(s.source_starters) b
   where b.observed<t and (s.published_at<t or t<'2026-12-18 00:00Z')
  union all
  select r.fixture,r.team,r.source,r.observed,r.ids,'final',r.received from forecast_fair.readings r
    join forecast_season.fixtures f on f.key=r.fixture and f.kickoff_at=r.kickoff
    where f.matchday=n and r.observed<t and r.received<t
 )
 insert into forecast_fair.picks(j,fixture,team,source,observed,ids,origin)
 select distinct on(team,source) n,fixture_key,team,source,observed,ids,origin from options
 where forecast_fair.complete(ids) order by team,source,observed desc,published_at desc,origin desc;
end $$;
-- Only the final, visible official XI is scored. A withdrawal immediately removes the sample.
create view forecast_fair.scores as
 with official as materialized (
  select r.matchday j,r.fixture_key fixture,r.team,r.official_starters xi,r.hits,r.prediction_published_at as pub,
    r.prediction,r.cutoff_at cutoff from public.forecast_history_public r where r.visible
    and r.season='2026-27' and r.status='evaluated' and r.verification_stage='final' and jsonb_array_length(r.official_starters)=11
 ), measured as (
 select 'round' mode,p.j,p.team,p.source,p.observed,p.ids,o.xi from forecast_fair.picks p
   join official o using(j,fixture,team)
 union all
 select 'game',o.j,o.team,b.source,b.observed,b.ids,o.xi from official o join forecast_history.snapshots s
   on s.fixture_key=o.fixture and s.team=o.team and s.published_at=o.pub and s.projection=o.prediction
   cross join lateral forecast_fair.ballots(s.source_starters) b
   where b.observed<=o.cutoff and forecast_fair.complete(b.ids)
 )
 select mode,j,team,source,observed,(select count(*)::int from jsonb_array_elements(xi) x where ids ? (x->>'id')) hits
 from measured
 union all select 'game',j,team,'cuban',pub,hits from official;

create function public.forecast_comparison() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('rounds',(select jsonb_agg(jsonb_build_array(j,deadline,reconstructed) order by j) from forecast_fair.rounds),
 'scores',(select coalesce(jsonb_agg(jsonb_build_array(mode,j,team,source,hits,observed)),'[]') from forecast_fair.scores))
$$;
revoke all on function public.forecast_comparison() from public,anon,authenticated;
grant execute on function public.forecast_comparison() to anon,authenticated;

-- A one-use capability scoped to one match. No public client can submit lineups.
create function public.forecast_final_worker(op text,cap uuid,body jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job forecast_fair.jobs%rowtype; f forecast_season.fixtures%rowtype;
        n_ok int:=0; x jsonb; at_read timestamptz; stop_at timestamptz;
begin
 select * into job from forecast_fair.jobs where ticket=cap and issued>clock_timestamp()-interval '100 seconds' for update;
 if not found then return null;end if;
 select * into f from forecast_season.fixtures where key=job.fixture and kickoff_at=job.kickoff;
 if not found or not exists(select 1 from forecast_fair.calendar where j=f.matchday and deadline=job.deadline)
  or exists(select 1 from forecast_fair.rounds where j=f.matchday) then return null;end if;
 stop_at:=least(job.deadline,job.kickoff-interval '2 hours');
 if clock_timestamp()>=stop_at then return null;end if;
 if op='claim' and not job.claimed then
   update forecast_fair.jobs set claimed=true where ticket=cap;
   return jsonb_build_object('deadline',stop_at,'key',f.key,'matchday',f.matchday,'season',f.season,
    'home',f.home,'away',f.away,'kickoff_at',f.kickoff_at,'urls',f.source_urls,
    'teams',(select jsonb_agg(jsonb_build_object('team',d.team,'roster',(
       select jsonb_agg(jsonb_build_array(id,name)) from forecast_league.roster where team=d.team),
       'sources',(select jsonb_agg(jsonb_build_object('id',a->>'id','url',a->>'url','names',a->'starters','ids',a->'starter_ids',
       'votes',(select jsonb_agg(jsonb_build_object('names',p->'starters','ids',p->'starter_ids'))
          from jsonb_array_elements(nullif(a->'predictions','null')) p where p->>'status'='read')))
       from jsonb_array_elements(d.payload->'sources') a)))
     from forecast_season.drafts d where d.fixture_key=f.key and not d.paused and d.team in (f.home,f.away)));
 end if;
 if op<>'finish' or not job.claimed or jsonb_typeof(body)<>'array' or octet_length(body::text)>16000 or jsonb_array_length(body)>8 then return null;end if;
 for x in select value from jsonb_array_elements(body) loop
   at_read:=(x->>'at')::timestamptz;
   if at_read>=job.issued and at_read<=clock_timestamp() and at_read<stop_at and x->>'team' in(f.home,f.away)
    and x->>'source' in('futbolfantasy','jornadaperfecta','comuniate','predicted11')
    and forecast_fair.complete(x->'ids') and not exists(select 1 from jsonb_array_elements_text(x->'ids') p
        where not exists(select 1 from forecast_league.roster r where r.team=x->>'team' and r.id=p)) then
    if not job.probe then
     insert into forecast_fair.readings(fixture,team,source,observed,kickoff,ids)
       values(f.key,x->>'team',x->>'source',at_read,f.kickoff_at,x->'ids') on conflict do nothing;
    end if;
    n_ok:=n_ok+1;
   end if;
 end loop;
 update forecast_fair.jobs set ticket=null,finished=clock_timestamp(),accepted=n_ok where ticket=cap;
 return to_jsonb(n_ok);
end $$;
revoke all on function public.forecast_final_worker(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.forecast_final_worker(text,uuid,jsonb) to service_role;

create function forecast_fair.enqueue(k text,testing boolean default false) returns void
language plpgsql set search_path='' as $$
declare cap uuid:=gen_random_uuid();
begin
 insert into forecast_fair.jobs as old(fixture,deadline,kickoff,attempt,ticket,issued,probe)
 select f.key,c.deadline,f.kickoff_at,1,cap,clock_timestamp(),testing from forecast_season.fixtures f
 join forecast_fair.calendar c on c.j=f.matchday where f.key=k and c.deadline>clock_timestamp() and f.matchday>=17
 on conflict(fixture) do update set deadline=excluded.deadline,kickoff=excluded.kickoff,ticket=cap,issued=clock_timestamp(),
   probe=testing,claimed=false,finished=null,accepted=null,
   attempt=case when old.probe or old.deadline<>excluded.deadline or old.kickoff<>excluded.kickoff then 1 else old.attempt+1 end
 where old.probe or (not testing and (old.deadline<>excluded.deadline or old.kickoff<>excluded.kickoff or
   (old.attempt<2 and old.issued<clock_timestamp()-interval '105 seconds' and coalesce(old.accepted,0)<8)));
 if not found then return;end if;
 perform net.http_post(url:='https://pyahosamoisqcbpvzwka.supabase.co/functions/v1/forecast-final-reader',
 headers:=jsonb_build_object('Content-Type','application/json','X-Forecast-Ticket',cap),body:='{}'::jsonb,timeout_milliseconds:=80000);
end $$;
create function forecast_fair.tick() returns void language plpgsql set search_path='' as $$
declare r record;
begin
 if not pg_try_advisory_xact_lock(2627121817) then return;end if;
 for r in select c.j from forecast_fair.calendar c where c.deadline<=now()
    and not exists(select 1 from forecast_fair.rounds l where l.j=c.j) order by c.deadline
 loop perform forecast_fair.seal(r.j);end loop;
 -- A team playing in less than two hours must never provide an official XI as a forecast.
 for r in select f.key from forecast_season.fixtures f join forecast_fair.calendar c on c.j=f.matchday
 left join forecast_fair.jobs b on b.fixture=f.key
 where f.matchday>=17 and least(c.deadline,f.kickoff_at-interval '2 hours') between now()+interval '90 seconds' and now()+interval '12 minutes'
 and not exists(select 1 from forecast_fair.rounds z where z.j=c.j)
 and (b.fixture is null or b.probe or b.deadline<>c.deadline or b.kickoff<>f.kickoff_at or
      (b.attempt<2 and coalesce(b.accepted,0)<8 and b.issued<now()-interval '105 seconds'))
 order by coalesce(not b.probe,false),f.kickoff_at,f.key limit 2
 loop perform forecast_fair.enqueue(r.key);end loop;
end $$;

create function public.forecast_comparison_status() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('day',c.j,'deadline',c.deadline,'sealed',l.sealed_at,
 'games',c.games,'reconstructed',l.reconstructed,'finalReads',(select count(distinct (r.team,r.source)) from forecast_fair.readings r
 join forecast_season.fixtures f on f.key=r.fixture where f.matchday=c.j and r.kickoff=f.kickoff_at and r.observed<c.deadline and r.received<c.deadline),
 'checked',(select count(*) from forecast_fair.jobs where not probe and finished is not null and deadline=c.deadline),
 'complete',(select count(*) from (select team from forecast_fair.picks where j=c.j group by team having count(*)=5) q),
 'on',(select coalesce(bool_or(active),false) from cron.job where jobname='cuban-league-forecast-final'))
 order by c.j),'[]') from forecast_fair.calendar c
 left join forecast_fair.rounds l on l.j=c.j where c.j>=17
$$;
revoke all on function public.forecast_comparison_status() from public,anon,authenticated;
grant execute on function public.forecast_comparison_status() to anon,authenticated;

-- Conservative team-specific recalibration. Five fully covered final matches since J17.
-- Never compound adjustments. Reuse the first weights actually published in that round.
create function forecast_fair.profile(t text,n integer) returns jsonb language plpgsql stable set search_path='' as $$
declare base jsonb:=forecast_publish.club_weights_v1(t); fixed jsonb; best text; worst text; gap int;
begin
 if n is null or n<22 then return base;end if;
 select s.projection->'source_weights' into fixed from forecast_history.snapshots s
 join forecast_season.fixtures f on s.fixture_key=f.key where f.matchday=n and s.team=t order by published_at,id limit 1;
 if found then return coalesce(fixed,base);end if;
 with prior as materialized (
  select b.j,b.source,b.hits from forecast_fair.scores b join forecast_fair.rounds r using(j)
   where b.mode='round' and b.team=t and b.j>=17 and b.j<n and not r.reconstructed
 ), sample as (
  select j from prior group by j having count(distinct source)=5 order by j desc limit 5
 ), totals as (
  select source,sum(hits) h from prior join sample using(j) where source<>'cuban' group by source having count(*)=5
 ), bounds as (select min(h) low,max(h) high from totals)
 select min(source) filter(where h=high),min(source) filter(where h=low),high-low into best,worst,gap from totals,bounds
 group by low,high having count(*)=4 and count(*) filter(where h=low)=1 and count(*) filter(where h=high)=1;
 if gap>=3 and (base->>worst)::int>=10 then
   return base||jsonb_build_object(best,(base->>best)::int+5,worst,(base->>worst)::int-5);
 end if;
 return base;
end $$;
-- Keep the exact existing assessment guards and math. Change only the trusted weights input.
do $install$
declare
 builder text:=pg_get_functiondef('forecast_season.build_team(jsonb,interval)'::regprocedure);
 assessor text:=pg_get_functiondef('forecast_publish.assess_club_v1(jsonb,text,text)'::regprocedure);
begin
 if md5(builder)<>'20746a33cb003aa362717fb33ef17a3d' or md5(assessor)<>'8d4c2099595dc9f157a65f102ff731e5' then
  raise exception 'Revisar las nuevas versiones de los validadores';end if;
 assessor:=replace(assessor,'forecast_publish.assess_club_v1(e jsonb, p_team text, p_signal_policy text)',
     'forecast_fair.assess(e jsonb, p_team text, p_signal_policy text, weights jsonb)');
 assessor:=replace(assessor,'declare weights jsonb:=forecast_publish.club_weights_v1(p_team);','declare');
 if position('forecast_fair.assess(' in assessor)=0 or position('club_weights_v1(' in assessor)>0 then raise exception 'Unexpected assessor';end if;
 execute assessor;
 builder:=replace(builder,$o$forecast_publish.club_weights_v1(p->>'team')$o$,$n$forecast_fair.profile(p->>'team',(p->>'matchday')::int)$n$);
 builder:=replace(replace(builder,'forecast_publish.assess_club_v1(','forecast_fair.assess('),
  $o$cfg.team,p->>'signal_policy')$o$,$n$cfg.team,p->>'signal_policy',p->'source_weights')$n$);
 if position('forecast_fair.profile(' in builder)=0 or
    array_length(string_to_array(builder,$n$cfg.team,p->>'signal_policy',p->'source_weights')$n$),1)<>4 then
    raise exception 'Unexpected source guards';end if;
 execute builder;
end $install$;
revoke all on all functions in schema forecast_fair from public,anon,authenticated,service_role;
revoke all on all tables in schema forecast_fair from public,anon,authenticated,service_role;
select forecast_fair.seal(j) from forecast_fair.calendar where deadline<=now() order by j;
select cron.schedule('cuban-league-forecast-final','* * * * *','select forecast_fair.tick()');
