-- Only the existing owner can read the compact sports projection. The raw
-- cards, receipts and scheduler remain inaccessible through the API.
create table private.director_scoring (
 singleton boolean primary key default true check(singleton), packet jsonb not null
);
alter table private.director_scoring enable row level security;
revoke all on private.director_scoring from public,anon,authenticated,service_role;
create policy scoring_owner on private.director_scoring for select to authenticated
  using (exists(select status from private.director_context));
grant select(packet) on private.director_scoring to authenticated;

create function private.refresh_director_scores() returns void
language sql security invoker set search_path='' as $$
  insert into private.director_scoring(packet)
  select jsonb_build_object('season','2026-27','at',max(t.read_at),'cards',jsonb_object_agg(t.id,t.scores))
  from (
    select h.id,h.read_at,coalesce(string_agg((r->>0)||':'||
      case when r->>1 is not null then (r->>1)||case when r->>4='bench' then 'b' when r->>4='jersey' then 's' else '' end
        when r->>4 in ('red:not-played','injury','red','five','double') then 'x' else 'u' end||':'||(r->>2),
      ',' order by (r->>0)::int) filter(where r->>3='played' and r->>2<>''),'') scores
    from private.director_scorecards h cross join lateral jsonb_array_elements(h.card->'rows') r
    group by h.id,h.read_at
  ) t having count(*)>0
  on conflict(singleton) do update set packet=excluded.packet
$$;
revoke all on function private.refresh_director_scores() from public,anon,authenticated,service_role;
create function private.record_director_scores() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 perform private.refresh_director_scores();
 return new;
end $$;
revoke all on function private.record_director_scores() from public,anon,authenticated,service_role;
create trigger director_scores_ready after update of completed_at on private.director_point_reads
 for each row when (new.kind='scores' and new.completed_at is not null)
 execute function private.record_director_scores();
select private.refresh_director_scores();

-- Same server-side budget filter. Historical sports data travels only with an
-- authenticated brief or with the restricted report input. No additional RPC.
alter function private.director_packet(integer,integer) rename to director_report_input;
create function private.director_packet(p_day integer,p_stage integer) returns jsonb
language sql stable security invoker set search_path='' as $$
 select private.director_report_input(p_day,p_stage) ||
   jsonb_build_object('scoring',(select packet from private.director_scoring),
     'calendar',(select jsonb_agg(jsonb_build_object('day',day,'games',games,'kickoff',kickoff)) from private.director_calendar))
$$;
revoke all on function private.director_packet(integer,integer) from public,anon,authenticated,service_role;

create or replace function public.get_director_brief() returns jsonb
language sql stable security invoker set search_path='' as $$
  select public.get_director_context() || jsonb_build_object(
    'calendar',coalesce((select jsonb_agg(jsonb_build_object('day',day,'games',games,'kickoff',kickoff) order by kickoff)
      from private.director_calendar),'[]'),
    'scoring',(select packet from private.director_scoring),
    'reports',coalesce((select jsonb_agg(item order by stamp desc) from (
      select r.report || jsonb_build_object('createdAt',r.created_at) as item,r.created_at as stamp
      from private.director_reports r join private.director_calendar c using(day,kickoff)
      where r.kickoff>now() or r.stage=1 order by r.created_at desc limit 8
    ) recent),'[]'))
$$;
revoke all on function public.get_director_brief() from public,anon,service_role;
grant execute on function public.get_director_brief() to authenticated;

-- Refresh only clubs with a new result, roster changes or a weekly revision.
-- Also cover the last J16 fixture while waiting for the official feed.
create function private.director_due_cards() returns jsonb
language sql stable security invoker set search_path='' as $$
 with names(label,club) as (values
 ('Athletic Club','athletic-club'),('Rayo Vallecano','rayo-vallecano'),('Atlético','atletico-madrid'),
 ('Deportivo da Coruña','deportivo-la-coruna'),('Betis','real-betis'),('Alavés','alaves'),('Celta','celta-vigo'),
 ('Osasuna','osasuna'),('Valencia','valencia'),('Elche','elche'),('Getafe','getafe'),
 ('Racing de Santander','racing-santander'),('Barcelona','fc-barcelona'),('Villarreal','villarreal'),
 ('Real Sociedad','real-sociedad'),('Espanyol','espanyol'),('Levante','levante'),('Málaga','malaga'),
 ('Sevilla','sevilla'),('Real Madrid','real-madrid')),
 games(team,kickoff) as (
   select team,kickoff_at from public.forecast_history_public where season='2026-27' and status='evaluated'
   union all select x.team,(g->>2)::timestamptz from private.director_calendar c
     cross join lateral jsonb_array_elements(c.games) g cross join lateral (values(g->>0),(g->>1)) x(team)
   union all values ('espanyol','2026-12-14T20:00Z'::timestamptz),('celta-vigo','2026-12-14T20:00Z'::timestamptz)
 ), last_game as (
   select team,max(kickoff)+interval '3 hours' due from games where kickoff<=now()-interval '3 hours' group by team
 )
 select jsonb_agg(p->>'id' order by p->>'id') from public.mister_market_public m
   cross join lateral jsonb_array_elements(m.payload->'players') p
   left join private.director_scorecards h on h.id=p->>'id'
   left join names on names.label=p->>'club' left join last_game on last_game.team=names.club
   where m.league_id='649733' and m.season='2026-27' and m.visible
     and (h.id is null or h.club<>p->>'club' or h.read_at<last_game.due
       or (h.read_at<now()-interval '7 days' and last_game.due>now()-interval '8 days'))
$$;
revoke all on function private.director_due_cards() from public,anon,authenticated,service_role;

-- Preserve all validation and fencing for finish, test, and market sync.
alter function mister_market.worker_core(text,text,text,jsonb) rename to worker_for_cards;
create function mister_market.worker_core(p_action text,p_run text,p_sha text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare targets jsonb; res jsonb;
begin
 if p_action='begin' and p_data->>'points'='scores' then
   if p_data->>'event' is distinct from 'workflow_dispatch' or p_data->>'mode' is distinct from 'test'
       or coalesce(p_data->>'dispatchId','')<>'' then raise exception 'score_mode_denied'; end if;
   targets:=private.director_due_cards();
   if targets is null then return jsonb_build_object('skipped',true,'reason','scorecards_current');end if;
   res:=mister_market.worker_with_balance(p_action,p_run,p_sha,p_data-'points');
   if res->>'skipped'='true' then return res;end if;
   insert into private.director_point_reads(run_id,kind) values(p_run,'scores');
   return res||jsonb_build_object('pointMode','scores','pointIds',targets);
 end if;
 return mister_market.worker_for_cards(p_action,p_run,p_sha,p_data);
end $$;
revoke all on function mister_market.worker_core(text,text,text,jsonb) from public,anon,authenticated,service_role;

-- Away from market windows. A second check can recover a partial batch.
create function private.dispatch_director_scores() returns bigint
language plpgsql security invoker set search_path='' as $$
declare request_id bigint;
begin
 if now()>='2027-07-01T00:00Z'::timestamptz or
    exists(select from mister_market.worker_config where singleton and active_run is not null)
    or private.director_due_cards() is null then return null; end if;
 select net.http_post(
   url:='https://api.github.com/repos/ernestoperezfraga911024/Cuban-league/actions/workflows/mister-market-sync.yml/dispatches',
   body:=jsonb_build_object('ref','main','inputs',jsonb_build_object('mode','scores')),
   headers:=jsonb_build_object('Accept','application/vnd.github+json','Content-Type','application/json',
     'Authorization','Bearer '||decrypted_secret,'User-Agent','Cuban-League-Market-Scheduler',
     'X-GitHub-Api-Version','2026-03-10'),timeout_milliseconds:=15000)
 into request_id from vault.decrypted_secrets where name='mister_market_github_dispatch_token';
 return request_id;
end $$;
revoke all on function private.dispatch_director_scores() from public,anon,authenticated,service_role;
select cron.schedule('cuban-league-director-scorecards','30 6,23 * * *','select private.dispatch_director_scores();');
