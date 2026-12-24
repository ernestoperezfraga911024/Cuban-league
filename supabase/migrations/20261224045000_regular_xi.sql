-- Separate sporting projection. No write paths into forecasts, points or history.
create table public.forecast_regular_xi(
 team text primary key check (team ~ '^[a-z0-9-]+$'),
 season text not null check (season='2026-27'), updated_at timestamptz not null,
 payload jsonb not null check(jsonb_array_length(payload->'xi')=11)
);
alter table public.forecast_regular_xi enable row level security;
revoke all on public.forecast_regular_xi from public,anon,authenticated;
grant select on public.forecast_regular_xi to anon,authenticated;
create policy regular_read on public.forecast_regular_xi for select to anon,authenticated using(true);

create table private.regular_runs(
 ticket uuid primary key default gen_random_uuid(), queued timestamptz not null default now(),
 started timestamptz, finished timestamptz, request_id bigint, signature text not null,
 cause text not null, state text not null default 'queued', clubs int not null default 0,
 detail text, summary jsonb
);
create index regular_recent on private.regular_runs(queued desc);
create table private.regular_history(
 team text, as_of timestamptz, season text, payload jsonb not null,
 primary key(team,as_of,season)
);
-- Retain the validated match facts after the rolling sports feed ages out.
create table private.regular_matches(
 day int, home text, away text, game jsonb not null, primary key(day,home,away)
);
alter table private.regular_runs enable row level security;
alter table private.regular_history enable row level security;
alter table private.regular_matches enable row level security;
revoke all on private.regular_runs,private.regular_history,private.regular_matches from public,anon,authenticated;

create function private.regular_inputs() returns jsonb language sql stable set search_path='' as $$
select jsonb_build_object(
 'season','2026-27',
 'cards',(select jsonb_object_agg(id,rows) from (
   select c.id,jsonb_agg(jsonb_build_array((r->>0)::int,(r->>2)::int,
      case when r->>1 is not null and r->>4='jersey' then 's'
           when r->>1 is not null and r->>4='bench' then 'b'
           when r->1='null' and r->>4='injury' then 'i'
           when r->1='null' and r->>4 in ('red','five','double') then 'd'
           else '?' end)) rows
   from private.director_scorecards c cross join lateral jsonb_array_elements(c.card->'rows') r
   where r->>3='played' and r->>2 ~ '^[0-9]{1,6}$' and r->>0 ~ '^([1-9]|[12][0-9]|3[0-8])$' group by c.id
 ) cards),
 'official',(select jsonb_agg(jsonb_build_object('team',team,'matchday',matchday,'home',home,'away',away,
   'kickoff_at',kickoff_at,'status',status,'ids',(select jsonb_agg(x->>'id') from jsonb_array_elements(official_starters) x)))
   from public.forecast_history_public where visible and status='evaluated' and season='2026-27' and jsonb_array_length(official_starters)=11),
 'calendar',(select jsonb_agg(jsonb_build_object('day',day,'games',games)) from private.director_calendar),
 'health',(select jsonb_agg(jsonb_build_array(team,player_id,payload->>'status',left(payload->>'detail',250)))
   from public.forecast_health_public h where payload->>'season'='2026-27' and payload->>'status' in ('injured','doubt')
   and exists(select 1 from public.forecast_season_public f where f.team=h.team and f.payload->>'matchday'=h.payload->>'matchday' and f.payload->>'season'='2026-27')),
 'rounds',(select jsonb_object_agg(team,payload->'matchday') from public.forecast_season_public where payload->>'season'='2026-27'),
 'minutes',(select jsonb_object_agg(day,items) from (select d.day,jsonb_object_agg(e.key,jsonb_build_array(e.value->'club',e.value->'minutes')) as items
  from private.director_action_details d cross join lateral jsonb_each(d.details) e where e.value ? 'minutes' group by d.day) m),
 'archive',(select jsonb_agg(game) from private.regular_matches)
)
$$;
revoke all on function private.regular_inputs() from public,anon,authenticated;

create function public.regular_claim(ticket uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 update private.regular_runs r set started=now(),state='running'
 where r.ticket=$1 and r.state='queued' and r.queued>now()-interval '2 minutes';
 if not found then return null; end if;
 return private.regular_inputs();
end $$;

create function public.regular_finish(ticket uuid, records jsonb, games jsonb, notes jsonb) returns int
language plpgsql security definer set search_path='' as $$
declare x jsonb; g jsonb; n int; stamp timestamptz;
begin
 perform 1 from private.regular_runs r where r.ticket=$1 and r.state='running'
   and r.queued>now()-interval '3 minutes' for update;
 if not found then raise exception 'expired'; end if;
 if records is null then
   update private.regular_runs r set state='failed',finished=now(),detail=left(notes->>'stage',50) where r.ticket=$1;
   return 0;
 end if;
 select count(distinct t->>'team') into n from jsonb_array_elements(records) t
  where t->>'team' in (select team from public.forecast_season_public)
    and jsonb_array_length(t->'xi')=11
    and (select count(distinct id) from jsonb_array_elements_text(t->'xi') a(id) where t->'players' ? id)=11;
 if n<>20 or jsonb_array_length(records)<>20 then raise exception 'incomplete_teams'; end if;
 for x in select value from jsonb_array_elements(records) loop
   stamp:=(x->>'asOf')::timestamptz;
   if stamp>now()+interval '4 hours' or exists(select 1 from public.forecast_regular_xi s where s.team=x->>'team' and (s.payload->>'asOf')::timestamptz>stamp) then
     raise exception 'stale_club';
   end if;
   insert into public.forecast_regular_xi as current(team,season,updated_at,payload)
   values(x->>'team','2026-27',now(),x)
   on conflict(team) do update set updated_at=excluded.updated_at,payload=excluded.payload
   where current.payload is distinct from excluded.payload;
   insert into private.regular_history values(x->>'team',stamp,'2026-27',x)
   on conflict(team,as_of,season) do update set payload=excluded.payload
   where private.regular_history.payload is distinct from excluded.payload;
 end loop;
 for g in select value from jsonb_array_elements(games) loop
   insert into private.regular_matches values((g->>'day')::int,g->>'home',g->>'away',g)
    on conflict(day,home,away) do update set game=excluded.game where private.regular_matches.game is distinct from excluded.game;
 end loop;
 update private.regular_runs r set finished=now(),state='ready',clubs=n,summary=notes where r.ticket=$1;
 return n;
end $$;
revoke all on function public.regular_claim(uuid),public.regular_finish(uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.regular_claim(uuid),public.regular_finish(uuid,jsonb,jsonb,jsonb) to service_role;

-- Poll cheap input watermarks. The full worker runs on change or as a sweep for
-- delayed match reports, player transfers and disciplinary bulletins.
create function private.regular_tick(force_run boolean default false) returns text
language plpgsql security invoker set search_path='' as $$
declare last_ok private.regular_runs; token uuid; req bigint; sig text; reason text;
begin
 if not pg_try_advisory_xact_lock(202627,353) then return 'busy'; end if;
 update private.regular_runs set finished=now(),state='failed',detail='timeout'
  where finished is null and queued<=now()-interval '3 minutes';
 if exists(select 1 from private.regular_runs where finished is null) then return 'busy'; end if;
 select * into last_ok from private.regular_runs where state='ready' order by queued desc limit 1;
 select concat_ws('|',
   (select max(published_at) from public.forecast_history_public where visible and season='2026-27' and status='evaluated'),
   (select count(*) from public.forecast_history_public where visible and season='2026-27' and status='evaluated'),
   (select max(read_at) from private.director_scorecards),
   (select max(published_at) from public.forecast_health_public),
   (select max(published_at) from public.forecast_season_public),
   (select max(ended_at) from private.matchday_clocks where ended_at+interval '1 hour'<=now()),
   (select max(closed_at) from private.director_action_days),
   (select max(ready_at) from private.director_action_days),
   (select max(published_at) from private.matchday_clocks)
 ) into sig;
 reason:=case when force_run then 'manual'
   when last_ok.ticket is null then 'initial'
   when sig<>last_ok.signature then 'change'
   when last_ok.queued<now()-interval '1 hour' then 'sweep' end;
 if reason is null then return 'unchanged'; end if;
 if not force_run and (select count(*) from private.regular_runs where state='failed' and queued>=now()-interval '30 minutes')>=3 then return 'cooldown'; end if;
 insert into private.regular_runs(signature,cause) values(sig,reason) returning ticket into token;
 select net.http_post(url:='https://pyahosamoisqcbpvzwka.supabase.co/functions/v1/regular-xi',
    body:=jsonb_build_object('ticket',token),timeout_milliseconds:=45000) into req;
 update private.regular_runs set request_id=req where ticket=token;
 delete from private.regular_runs where queued<now()-interval '92 days' and ticket is distinct from last_ok.ticket;
 return 'queued';
end $$;
revoke all on function private.regular_tick(boolean) from public,anon,authenticated,service_role;

-- Preserve dashboard access checks, existing schedules and every other process.
create function cl_monitor.regular_summary() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'active',exists(select 1 from cron.job where jobname='cuban-league-regular-xi-2627' and active),
  'last',(select extract(epoch from max(finished))::bigint from private.regular_runs where state='ready'),
  'clubs',(select count(*) from public.forecast_regular_xi where season='2026-27'),
  'log',coalesce((select jsonb_agg(jsonb_build_array(extract(epoch from queued)::bigint,state,cause,clubs,detail,
      extract(epoch from finished)::bigint,summary->'matches',summary->'reports') order by queued desc)
     from (select * from private.regular_runs order by queued desc limit 18) r),'[]'::jsonb)
 )
$$;
revoke all on function cl_monitor.regular_summary() from public,anon,authenticated;
grant execute on function cl_monitor.regular_summary() to anon;
create or replace function public.cuban_panel_overview() returns jsonb language sql stable set search_path='pg_catalog','pg_temp'
as $$ select cl_monitor.overview_v4() || jsonb_build_object('regularXI',cl_monitor.regular_summary()) $$;

select cron.schedule('cuban-league-regular-xi-2627','*/5 * * * *','select private.regular_tick();');
notify pgrst, 'reload schema';
