-- Pilot limited to the same pinned account as the balance. No client writes.
create table private.director_calendar (
  day smallint primary key check (day between 17 and 38),
  kickoff timestamptz not null unique check (kickoff >= '2026-12-14T00:00Z' and kickoff < '2027-07-01T04:00Z'),
  games jsonb not null check (jsonb_array_length(games)=10),
  checked_at timestamptz not null default now()
);
create table private.director_reports (
  day smallint not null references private.director_calendar(day),
  kickoff timestamptz not null,
  stage smallint not null check (stage in (48,25,1)),
  created_at timestamptz not null default clock_timestamp(),
  report jsonb not null check (jsonb_typeof(report)='object' and octet_length(report::text)<12288),
  primary key(day,kickoff,stage),
  check (created_at < kickoff)
);
alter table private.director_calendar enable row level security;
alter table private.director_reports enable row level security;
revoke all on private.director_calendar,private.director_reports from public,anon,authenticated,service_role;
-- director_context already checks the original owner and active admin.
create policy calendar_owner on private.director_calendar for select to authenticated
  using (exists(select status from private.director_context));
create policy reports_owner on private.director_reports for select to authenticated
  using (exists(select status from private.director_context));
grant select on private.director_calendar,private.director_reports to authenticated;

-- Only the private calendar job supplies confirmed rounds. Never reopen a round.
create function private.plan_director(p_day integer,p_games jsonb) returns timestamptz
language plpgsql security invoker set search_path='' as $$
declare
  first_game timestamptz;
  teams text[];
begin
  if jsonb_array_length(p_games) is distinct from 10 or exists(
    select from jsonb_array_elements(p_games) g where jsonb_array_length(g)<>3
      or (g->>2) is null or (g->>2) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:00)?Z$'
  ) then raise exception 'calendar_incomplete'; end if;
  select array_agg(distinct team order by team) into teams
    from jsonb_array_elements(p_games) g cross join lateral (values (g->>0),(g->>1)) t(team);
  if teams is distinct from array['alaves','athletic-club','atletico-madrid','celta-vigo','deportivo-la-coruna','elche','espanyol','fc-barcelona','getafe','levante','malaga','osasuna','racing-santander','rayo-vallecano','real-betis','real-madrid','real-sociedad','sevilla','valencia','villarreal']::text[] then raise exception 'calendar_teams'; end if;
  select min((g->>2)::timestamptz) into first_game from jsonb_array_elements(p_games) g;
  if first_game<=clock_timestamp() or exists(select from jsonb_array_elements(p_games) g
       where (g->>2)::timestamptz > first_game+interval '7 days')
    then raise exception 'calendar_started_or_split'; end if;
  insert into private.director_calendar as c(day,kickoff,games) values(p_day,first_game,p_games)
    on conflict(day) do update set kickoff=excluded.kickoff,games=excluded.games,checked_at=now()
      where c.kickoff>clock_timestamp();
  if not found then raise exception 'calendar_closed'; end if;
  return first_game;
end $$;
revoke all on function private.plan_director(integer,jsonb) from public,anon,authenticated,service_role;

-- https://www.laliga.com/laliga-easports/resultados/2026-27/jornada-17
-- https://www.laliga.com/laliga-easports/resultados/2026-27/jornada-18
insert into private.director_calendar(day,kickoff,games) values(17,'2026-12-19T13:00:00Z','[["sevilla","racing-santander","2026-12-19T13:00:00Z"],["valencia","espanyol","2026-12-19T15:15:00Z"],["osasuna","villarreal","2026-12-19T17:30:00Z"],["fc-barcelona","real-sociedad","2026-12-19T20:00:00Z"],["rayo-vallecano","malaga","2026-12-20T13:00:00Z"],["celta-vigo","atletico-madrid","2026-12-20T15:15:00Z"],["alaves","elche","2026-12-20T17:30:00Z"],["getafe","levante","2026-12-20T17:30:00Z"],["deportivo-la-coruna","real-madrid","2026-12-20T20:00:00Z"],["athletic-club","real-betis","2026-12-21T20:00:00Z"]]');
insert into private.director_calendar(day,kickoff,games) values(18,'2027-01-02T13:00:00Z','[["rayo-vallecano","atletico-madrid","2027-01-02T13:00:00Z"],["levante","valencia","2027-01-02T15:15:00Z"],["real-sociedad","osasuna","2027-01-02T17:30:00Z"],["espanyol","fc-barcelona","2027-01-02T20:00:00Z"],["villarreal","sevilla","2027-01-03T13:00:00Z"],["real-madrid","getafe","2027-01-03T15:15:00Z"],["malaga","elche","2027-01-03T17:30:00Z"],["racing-santander","athletic-club","2027-01-03T17:30:00Z"],["deportivo-la-coruna","celta-vigo","2027-01-03T20:00:00Z"],["real-betis","alaves","2027-01-04T20:00:00Z"]]');

-- Only the eligible IDs cross the budget boundary. No estimate, unit or amount.
create function private.director_packet(p_day integer,p_stage integer) returns jsonb
language sql stable security invoker set search_path='' as $$
  with funds as (
    select case when d.observed_at>now()-interval '12 hours'
        and d.observed_at<=now()+interval '5 minutes'
        and d.market_at=(m.payload->>'capturedAt')::timestamptz
        and d.observed_at between d.market_at-interval '5 minutes' and d.market_at+interval '30 minutes'
      then case d.status when 'ok' then d.balance when 'rounded' then d.display_estimate-d.display_unit end
      end available, m.payload, d.venues,d.venue_at
    from private.director_context d cross join public.mister_market_public m
    where m.league_id='649733' and m.season='2026-27' and m.visible
  )
  select jsonb_build_object('day',c.day,'kickoff',c.kickoff,'games',c.games,'stage',p_stage,
    'now',now(),'marketAt',f.payload->>'capturedAt','venueAt',f.venue_at,'venues',f.venues,
    'allowed',case when p_stage<>1 and c.kickoff>now()+interval '24 hours' and f.available is not null
      then (select coalesce(jsonb_agg(p->>'id'),'[]') from jsonb_array_elements(f.payload->'players') p
        where p->>'ownerId' is distinct from '4776132' and
         (case when p->>'ownerId' is null then p->>'value' else p->>'clause' end)::bigint between 1 and f.available) end,
    'previous',case when p_stage=48 then coalesce((select jsonb_agg(item order by stamp desc)
      from (select r.report - array['reason','risk','sources'] item,r.created_at stamp
        from private.director_reports r join private.director_calendar a using(day,kickoff)
        where r.stage=1 and r.kickoff<=now() order by r.created_at desc limit 5) prior),'[]') else '[]'::jsonb end,
    'done',exists(select from private.director_reports r where r.day=c.day and r.kickoff=c.kickoff and r.stage=p_stage))
    from private.director_calendar c cross join funds f where c.day=p_day and p_stage in (48,25,1)
$$;
revoke all on function private.director_packet(integer,integer) from public,anon,authenticated,service_role;

create function private.save_director(p jsonb) returns text
language plpgsql security invoker set search_path='' as $$
declare
  d integer:=(p->>'day')::integer;
  s integer:=(p->>'stage')::integer;
  k timestamptz:=(p->>'kickoff')::timestamptz;
  packet jsonb;
  selection jsonb;
  roster jsonb;
  moment timestamptz;
begin
  perform 1 from private.director_calendar where day=d and kickoff=k for share;
  if not found then raise exception 'stale_calendar'; end if;
  if exists(select from private.director_reports where day=d and kickoff=k and stage=s) then return 'already_saved'; end if;
  moment:=clock_timestamp();
  if s not in (48,25,1) or moment<k-make_interval(hours=>s)
       or moment>=k-make_interval(hours=>case s when 48 then 25 when 25 then 24 else 0 end)
    then raise exception 'outside_window'; end if;
  packet:=private.director_packet(d,s);
  if packet is null or (packet->>'marketAt')::timestamptz is distinct from (p->>'marketAt')::timestamptz
    or (p->>'marketAt')::timestamptz not between moment-interval '24 hours' and moment+interval '5 minutes'
    then raise exception 'market_changed'; end if;
  if not (p ?& array['day','stage','kickoff','marketAt','version','sha','status','reason','risk','sources','pick','model','deal'])
    or (p-array['lesson','day','stage','kickoff','marketAt','version','sha','status','reason','risk','sources','pick','model','deal'])<>'{}'
    or p->>'version' is distinct from 'director-v1' or coalesce(p->>'sha','') !~ '^[a-f0-9]{40}$'
    or coalesce(p->>'status','') not in ('complete','partial')
    or length(coalesce(p->>'reason','')) not between 10 and 450
    or (p ? 'lesson' and (s<>48 or jsonb_typeof(p->'lesson')<>'string' or length(p->>'lesson')>250))
    or length(coalesce(p->>'risk','')) not between 5 and 280
    or jsonb_typeof(p->'sources') is distinct from 'array' or jsonb_array_length(p->'sources') not between 1 and 5
    or exists(select from jsonb_array_elements_text(p->'sources') url where url is null or url !~ '^https://[a-zA-Z0-9.-]+/' or length(url)>380)
    then raise exception 'invalid_report'; end if;
  if p->'deal'<>'null' and (s=1 or not coalesce((packet->'allowed') ? (p->>'deal'),false)
      or jsonb_typeof(p->'deal')<>'string') then raise exception 'unavailable_deal'; end if;
  select payload->'players' into roster from public.mister_market_public
    where league_id='649733' and season='2026-27' and visible and (payload->>'capturedAt')::timestamptz=(p->>'marketAt')::timestamptz;
  foreach selection in array array[p->'model',p->'pick'] loop
    if roster is null or jsonb_typeof(selection->'xi') is distinct from 'array' or jsonb_array_length(selection->'xi')<>11
      or selection-array['xi','captain','alt','total']<>'{}'
      or jsonb_typeof(selection->'total') is distinct from 'number'
      or (select count(distinct x->>'id') from jsonb_array_elements(selection->'xi') x)<>11
      or not exists(select from jsonb_array_elements(selection->'xi') x where x->>'id'=selection->>'captain')
      or ((selection->>'alt') is not null and ((selection->>'alt')=selection->>'captain' or
        not exists(select from jsonb_array_elements(selection->'xi') x where x->>'id'=selection->>'alt')))
      or exists(select from jsonb_array_elements(selection->'xi') x where
         x-array['id','name','position','team','player','mult','chance','extra','base']<>'{}'
         or jsonb_typeof(x->'extra') is distinct from 'number' or jsonb_typeof(x->'base') is distinct from 'number'
         or jsonb_typeof(x->'id') is distinct from 'string' or jsonb_typeof(x->'player') is distinct from 'string'
         or jsonb_typeof(x->'team') is distinct from 'string' or jsonb_typeof(x->'mult') is distinct from 'number'
         or not exists(select from jsonb_array_elements(roster) m where m->>'id'=x->>'id'
           and m->>'ownerId'='4776132' and m->>'name'=x->>'name' and m->>'position'=x->>'position'
           and (x->>'mult')::numeric=case when (m->>'value')::bigint<5000000 then 3
             when (m->>'value')::bigint<=10000000 then 2 else 1.5 end))
      then raise exception 'invalid_lineup'; end if;
  end loop;
  insert into private.director_reports(day,kickoff,stage,report) values(d,k,s,p) on conflict do nothing;
  return case when found then 'saved' else 'already_saved' end;
end $$;
revoke all on function private.save_director(jsonb) from public,anon,authenticated,service_role;

-- One owner-only request when opening the panel. Retain the original reader.
create function public.get_director_brief() returns jsonb
language sql stable security invoker set search_path='' as $$
  select public.get_director_context() || jsonb_build_object(
    'calendar',coalesce((select jsonb_agg(jsonb_build_object('day',day,'games',games,'kickoff',kickoff) order by kickoff)
      from private.director_calendar where kickoff>now()-interval '7 days'),'[]'),
    'reports',coalesce((select jsonb_agg(item order by stamp desc) from (
      select r.report || jsonb_build_object('createdAt',r.created_at) as item,r.created_at as stamp
      from private.director_reports r join private.director_calendar c using(day,kickoff)
      where r.kickoff>now() or r.stage=1 order by r.created_at desc limit 8
    ) recent),'[]'))
$$;
revoke all on function public.get_director_brief() from public,anon,service_role;
grant execute on function public.get_director_brief() to authenticated;
