-- Reuse the scheduler's confirmed publication. Manual edits, restores and
-- pending drafts invalidate eligibility without modifying the matchday.
begin;
create function private.director_action_closures()
returns table(day integer, revision uuid, generation uuid, closed_at timestamptz, fixtures jsonb)
language sql stable security invoker set search_path='' as $$
 select w.day, w.revision, w.generation, w.last_checked, w.fixtures
 from private.matchday_watch w
 join private.matchday_write_state v
   on v.season='2026/27' and v.matchday=w.day and v.write_revision=w.revision
 join private.league_backup_state b
   on b.state_key='league' and b.restore_generation=w.generation
 where w.day between 17 and 38 and w.phase='closed' and w.played=10
   and w.last_checked is not null
   and not exists (select from public.matchday_drafts d
                   where d.season=v.season and d.matchday=w.day)
   and not exists (select from private.matchday_milestone_drafts d
                   where d.season=v.season and d.matchday=w.day)
   -- Publication already validates the roster and enforces one row per manager.
   and exists (
     select from public.matchday_stats s
     where s.season=v.season and s.matchday=w.day
     having count(*)=19 and count(distinct s.mister_rank)=19
        and count(*) filter (where s.published is true and s.has_postponed_matches is false
                               and s.mister_rank between 1 and 19)=19
   )
   -- Two sides per game, exactly ten finished games, no duplicated clubs.
   -- Reject malformed calendars independently so another day can still run.
   and exists (
     select from jsonb_array_elements(
       case when jsonb_typeof(w.fixtures)='array' then w.fixtures else '[]'::jsonb end
     ) g(game)
     cross join lateral (values (game->>'home'), (game->>'away')) t(club)
     having count(*)=20 and count(distinct club)=20
        and count(*) filter (where club ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
          and game=jsonb_build_object('home',game->>'home','away',game->>'away',
                                      'status','finished','kickoff',game->>'kickoff')
          and case when game->>'kickoff' ~ '^202[67]-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.]000)?Z$'
                        and pg_input_is_valid(game->>'kickoff','timestamptz')
                   then (game->>'kickoff')::timestamptz <= w.last_checked
                   else false end)=20
   )
 order by w.day
$$;
revoke all on function private.director_action_closures() from public,anon,authenticated,service_role;

-- One job per league round, independent of the 19 rosters. Keep the complete
-- private archive. The web projection below is limited to the eight latest days.
create table private.director_action_days(
 day integer primary key check(day between 16 and 38),
 revision uuid not null, generation uuid not null, closed_at timestamptz not null,
 fixtures jsonb not null, active boolean not null default true,
 players jsonb, ready_at timestamptz, pending_ids jsonb,
 next_try timestamptz not null default now(), attempts integer not null default 0,
 request_id bigint, last_error text, newest_read timestamptz, dispatch_until timestamptz, ai_calls integer not null default 0 check(ai_calls=0)
);
create table private.director_action_details(
 day integer primary key check(day between 17 and 38), stamp text not null,
 details jsonb not null, revision uuid, generation uuid not null
);
alter table private.director_action_days enable row level security;
alter table private.director_action_details enable row level security;
revoke all on private.director_action_days,private.director_action_details from public,anon,authenticated,service_role;

-- Extract only measurements. A missing key is never a measured zero.
create function private.director_action_metrics(j jsonb) returns jsonb
language sql immutable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(k,v),'{}'::jsonb)
 from jsonb_each(case when jsonb_typeof(j)='object' then j else '{}' end) t(k,v)
 where jsonb_typeof(v)='number' and case
   when k='sofa' then v::text ~ '^([1-9]([.][0-9])?|10([.]0)?)$'
   when k='xg' then v::text ~ '^([0-9]([.][0-9]{1,2})?|10([.]0{1,2})?)$'
   when k='minutes' then v::text ~ '^([1-9]|[1-9][0-9]|1[0-2][0-9]|130)$'
   when k='lost' then v::text ~ '^([0-9]|[1-8][0-9]|90)$'
   when k in ('keypasses','tackles','clr','saves','dribbles','target','offtarget',
     'accurate','fouls','suffered','intercepted','rec','bc','miss','longballs')
     then v::text ~ '^([0-9]|[1-4][0-9]|50)$'
   else false end
$$;

-- Reuse popups already opened by the official importer. The original publication
-- still owns the lock, digest, confirmation window, writes and return receipt.
-- Optional observations never enter the digest, or block publication.
alter function private.process_matchday_reports(integer[],jsonb) rename to process_matchday_without_actions;
create function private.process_matchday_reports(p_days integer[],p_data jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 receipt jsonb; w private.matchday_watch; clean jsonb;
begin
 receipt:=private.process_matchday_without_actions(p_days,p_data);
 begin
  if receipt->>'status' in ('confirming','closed') then
   select * into strict w from private.matchday_watch where day=(receipt->>'day')::integer;
   select jsonb_object_agg(id,private.director_action_metrics(item)||jsonb_build_object('club',item->>'club'))
     into clean
     from jsonb_array_elements(p_data->'reports') r,
       lateral jsonb_each(coalesce(r->'actionDetails','{}')) t(id,item)
     where r->>'day'=w.day::text and r->>'final'='true'
       and id ~ '^[1-9][0-9]{0,8}$' and item->>'club' ~ '^[1-9][0-9]{0,5}$'
       and private.director_action_metrics(item)<>'{}';
   if receipt->>'status'='confirming' and w.candidate is not null then
    insert into private.director_action_details(day,stamp,details,generation)
     values(w.day,w.candidate,coalesce(clean,'{}'),w.generation)
     on conflict(day) do update set stamp=excluded.stamp,details=excluded.details,
       generation=excluded.generation,revision=null;
   elsif receipt->>'published'='true' and w.phase='closed' then
    -- Accept identical observations only from the two matching final reads.
    update private.director_action_details d set revision=w.revision,
      details=coalesce((select jsonb_object_agg(k,v) from jsonb_each(d.details) e(k,v)
         where clean->k=v),'{}')
     where d.day=w.day and d.generation=w.generation and d.stamp=w.digest and d.revision is null;
   end if;
  end if;
 exception when others then
  raise warning 'optional match actions skipped (%)',sqlstate;
 end;
 return receipt;
end $$;
revoke all on function private.process_matchday_reports(integer[],jsonb) from public,anon,authenticated,service_role;

-- These are Mister club codes. Neither the LaLiga codes nor player names are keys.
create function private.director_action_sides(games jsonb)
returns table(label text,code integer,opponent integer,kickoff timestamptz)
language sql immutable security invoker set search_path='' as $$
 with clubs(label,slug,code) as (values
  ('Athletic Club','athletic-club',1),('Atlético','atletico-madrid',2),('Barcelona','fc-barcelona',3),
  ('Betis','real-betis',4),('Celta','celta-vigo',5),('Deportivo da Coruña','deportivo-la-coruna',6),
  ('Espanyol','espanyol',8),('Getafe','getafe',9),('Levante','levante',12),('Málaga','malaga',13),
  ('Rayo Vallecano','rayo-vallecano',14),('Real Madrid','real-madrid',15),('Real Sociedad','real-sociedad',16),
  ('Sevilla','sevilla',17),('Valencia','valencia',19),('Villarreal','villarreal',20),('Elche','elche',23),
  ('Alavés','alaves',48),('Osasuna','osasuna',50),('Racing de Santander','racing-santander',1490))
 select c.label,c.code,r.code,(g->>'kickoff')::timestamptz from jsonb_array_elements(games) g
 cross join lateral (values(g->>'home',g->>'away'),(g->>'away',g->>'home')) s(team,rival)
 join clubs c on c.slug=s.team join clubs r on r.slug=s.rival
$$;

-- Standard scorecard flags, including repeated goals/assists. Missing,
-- unrecognized or truncated evidence cannot silently pass as no events.
create function private.director_action_flags(flags jsonb) returns text
language sql immutable security invoker set search_path='' as $$
 with icons(name,symbol) as (values
  ('events-goal','g'),('events-penalty','p'),('events-assist','a'),('events-own_goal','o'),
  ('events-missed_penalty','m'),('events-saved_penalty','s'),('events-red','r'),
  ('events-double','d'),('events-yellow','y'),('events-sub_in','i'),('events-sub_out','u'))
 select case when count(*)=count(symbol) and count(*)<12 then coalesce(string_agg(symbol,'' order by n),'') end
 from jsonb_array_elements_text(flags) with ordinality f(name,n) left join icons using(name)
$$;

-- Read at most one round per invocation. Validate every expected player card
-- including explicit non-appearances. A pending fixture is not a zero.
create function private.director_action_snapshot(d integer, games jsonb, after_read timestamptz,
  rev uuid, gen uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 with sides as materialized (select * from private.director_action_sides(games)),
 checks as materialized (
  select p->>'id' id,s.code,s.opponent,r->>4 role,r->1 points,
    private.director_action_flags(r->5) flags,
    case when h.card#>>'{summary,extra,d}'=d::text
      then private.director_action_metrics(h.card#>'{summary,extra}') else '{}' end ||
    case when x.details->h.id->>'club'=s.code::text
      then private.director_action_metrics(x.details->h.id) else '{}' end extra,
    (h.id is not null and h.read_at>=greatest(after_read,s.kickoff+interval '100 minutes')
      and h.club=s.label and r->>3='played' and r->>2=s.opponent::text and
      ((r->>1 is not null and r->>4 in ('bench','jersey')) or
       (r->1='null'::jsonb and r->>4 in ('red:not-played','injury','red','five','double','other')))) ok
  from public.mister_market_public m
    cross join lateral jsonb_array_elements(m.payload->'players') p
    left join sides s on s.label=p->>'club'
    left join private.director_scorecards h on h.id=p->>'id'
    left join lateral jsonb_array_elements(h.card->'rows') r on r->>0=d::text
    left join private.director_action_details x on x.day=d and x.revision=rev and x.generation=gen
  where m.league_id='649733' and m.season='2026-27' and m.visible and p->>'id' ~ '^[1-9][0-9]{0,8}$'
 ), invalid as (
   select code from checks group by code having count(*) filter(where role='jersey' and ok)<>11
 ), result as (
    select count(*)=count(distinct id) and count(distinct code)=20 and
      not exists(select from invalid) and bool_and(ok is true and flags is not null) complete,
      jsonb_agg(id order by id) filter(where ok is not true or flags is null or code in (select code from invalid)) missing,
      jsonb_object_agg(id,jsonb_build_array(code,opponent,points,case when role='jersey' then 's' else 'b' end,flags)
        ||case when extra='{}' then '[]'::jsonb else jsonb_build_array(extra) end)
        filter(where points<>'null'::jsonb) players
    from checks
 )
 select jsonb_build_object('pending',missing,'players',case when complete then players end) from result
$$;


-- Preserve the existing program and token. Reuse its signed, read-only worker
-- even on a partial retry. An idle job must never select a new player.
alter function private.director_due_cards() rename to director_due_regular_cards;
create function private.director_due_cards() returns jsonb
language sql stable security invoker set search_path='' as $$
 with wanted as (
  select jsonb_array_elements_text(private.director_due_regular_cards()) id
  union
  select jsonb_array_elements_text(d.pending_ids) from private.director_action_days d
   join private.director_action_closures() c using(day,revision,generation)
   where d.active and d.ready_at is null and d.pending_ids is not null
     and ((d.next_try<=now() and d.attempts<4) or d.dispatch_until>now())
     and exists(select from private.matchday_settings where enabled)
 )
 select jsonb_agg(id order by id) from wanted
$$;

-- A common, strictly sporting view for the authenticated and public Director.
-- Never copy the raw card or the control ledger into either packet.
create function private.director_action_feed() returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('version',1,'rounds',coalesce(jsonb_agg(
   jsonb_build_object('day',day,'at',ready_at,'players',players) order by closed_at),'[]'))
 from (select day,closed_at,ready_at,players from private.director_action_days
       where active and ready_at is not null order by closed_at desc limit 8) recent
$$;
create function private.attach_director_actions() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if tg_table_schema='private' then
  new.packet:=jsonb_set(new.packet,'{actionHistory}',private.director_action_feed());
 else
  new.scoring:=jsonb_set(new.scoring,'{actionHistory}',private.director_action_feed());
 end if;
 return new;
exception when others then
 raise warning 'optional director feed skipped (%)',sqlstate;
 return new;
end $$;
create trigger director_actions_owner before insert or update of packet on private.director_scoring
 for each row execute function private.attach_director_actions();
create trigger director_actions_league before insert or update of scoring on public.director_league_sports
 for each row execute function private.attach_director_actions();

-- Reconcile after commit, outside the matchday transaction. Idempotent even
-- when the scheduler retries or two workers arrive at once.
create function private.sync_director_actions() returns void
language plpgsql security invoker set search_path='' as $$
declare
 job private.director_action_days; snap jsonb; req bigint; changed boolean;
begin
 if not pg_try_advisory_xact_lock(649733,262717) then return; end if;
 update private.director_action_days d set active=false,pending_ids=null
  where d.active and not exists(
   select from private.matchday_write_state w join private.league_backup_state b on b.state_key='league'
   where w.season='2026/27' and w.matchday=d.day and w.write_revision=d.revision
   and b.restore_generation=d.generation
   and (d.day=16 or exists(select from private.director_action_closures() c
       where c.day=d.day and c.revision=d.revision and c.generation=d.generation))
  );
 changed:=found;
 insert into private.director_action_days(day,revision,generation,closed_at,fixtures)
 select day,revision,generation,closed_at,fixtures from private.director_action_closures()
 on conflict(day) do update set active=true,revision=excluded.revision,generation=excluded.generation,
   closed_at=excluded.closed_at,fixtures=excluded.fixtures,ready_at=null,players=null,
   pending_ids=null,next_try=now(),attempts=0,request_id=null,last_error=null,newest_read=null,dispatch_until=null
 where not director_action_days.active or director_action_days.revision<>excluded.revision
   or director_action_days.generation<>excluded.generation;

 for job in select * from private.director_action_days
   where active and ready_at is null and day>=17 and
     ((next_try<=now() and attempts<4) or (pending_ids is not null and exists(
       select from private.director_scorecards h where h.read_at>coalesce(newest_read,'-infinity'))))
   order by closed_at for update
 loop
  begin
   snap:=private.director_action_snapshot(job.day,job.fixtures,job.closed_at,job.revision,job.generation);
   if jsonb_typeof(snap->'players')='object' then
    update private.director_action_days set players=snap->'players',ready_at=clock_timestamp(),
      pending_ids=null,last_error=null where day=job.day;
    changed:=true;
   else
    update private.director_action_days set pending_ids=nullif(snap->'pending','null'),
      newest_read=(select max(read_at) from private.director_scorecards),last_error='incomplete_cards' where day=job.day;
   end if;
  exception when others then
   update private.director_action_days set last_error=sqlstate,next_try=now()+interval '1 hour',
     pending_ids=null where day=job.day;
  end;
 end loop;
 if changed then
  -- The existing trigger refreshes the public read model from the same score packet.
  update private.director_scoring set packet=packet where singleton;
 end if;
 -- One post-close pass. Bounded retries share a dispatch across pending days.
 -- Later ordinary score updates can still repair a gap after the retry budget.
 if exists(select from private.director_action_days where active and ready_at is null
      and attempts<4 and next_try<=now() and pending_ids is not null)
    and exists(select from private.matchday_settings where enabled) then
  begin
   req:=private.dispatch_director_scores();
   if req is not null then
    update private.director_action_days set attempts=attempts+1,request_id=req,dispatch_until=now()+interval '35 minutes',
      next_try=now()+case attempts when 0 then interval '45 minutes' when 1 then interval '2 hours'
        when 2 then interval '6 hours' else interval '1 day' end
      where active and ready_at is null and pending_ids is not null and attempts<4 and next_try<=now();
   end if;
  exception when others then
   update private.director_action_days set last_error=sqlstate,next_try=now()+interval '1 hour'
    where active and ready_at is null and next_try<=now();
  end;
 end if;
end $$;

revoke all on function private.director_action_metrics(jsonb),private.director_action_sides(jsonb),
 private.director_action_flags(jsonb),private.director_action_snapshot(integer,jsonb,timestamptz,uuid,uuid),
 private.director_due_cards(),private.director_action_feed(),private.attach_director_actions(),
 private.sync_director_actions() from public,anon,authenticated,service_role;

-- Seed only the last verified 19-participant publication, using the dated
-- fixtures already checked into director/fixtures.mjs. Never seed early J23.
do $$
declare
 games jsonb; snap jsonb; rev uuid; gen uuid; stamp timestamptz;
begin
 select w.write_revision,b.restore_generation,w.updated_at into rev,gen,stamp
  from private.matchday_write_state w cross join private.league_backup_state b
  where w.season='2026/27' and w.matchday=16 and b.state_key='league'
   and not exists(select from public.matchday_drafts where season=w.season and matchday=16)
   and not exists(select from private.matchday_milestone_drafts where season=w.season and matchday=16)
   and exists(select from public.matchday_stats where season=w.season and matchday=16
     having count(*)=19 and count(distinct mister_rank)=19
       and bool_and(published is true and has_postponed_matches is false));
 if rev is null or gen is null then return; end if;
 select jsonb_agg(jsonb_build_object('home',h,'away',a,'kickoff',to_timestamp(t))) into games
 from (values ('elche','sevilla',1797019200),('levante','alaves',1797080400),
 ('villarreal','rayo-vallecano',1797088500),('malaga','fc-barcelona',1797096600),
 ('real-betis','racing-santander',1797105600),('atletico-madrid','valencia',1797166800),
 ('deportivo-la-coruna','athletic-club',1797174900),('real-sociedad','getafe',1797183000),
 ('real-madrid','osasuna',1797192000),('espanyol','celta-vigo',1797278400)) g(h,a,t);
 snap:=private.director_action_snapshot(16,games,'-infinity',rev,gen);
 if jsonb_typeof(snap->'players')='object' then
  insert into private.director_action_days(day,revision,generation,closed_at,fixtures,players,ready_at)
   values(16,rev,gen,stamp,games,snap->'players',clock_timestamp());
  update private.director_scoring set packet=packet where singleton;
 end if;
end $$;
select cron.schedule('cuban-league-director-actions-2627','*/5 * * * *',
  'select private.sync_director_actions();');
commit;
