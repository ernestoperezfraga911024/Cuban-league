begin;
-- All market cards still need to be complete, current and unambiguous.
-- At most one starter outside Mister, only with that club's confirmed XI.
create or replace function private.director_action_snapshot(d integer, games jsonb, after_read timestamptz,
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
   select code from checks group by code having
    count(*) filter(where role='jersey' and ok)<>11 and not (
     count(*) filter(where role='jersey' and ok)=10 and exists(
      select from public.forecast_history_public h, jsonb_array_elements(games) g
      where h.season='2026-27' and h.matchday=d and h.visible and h.status='evaluated'
        and h.home=g->>'home' and h.away=g->>'away' and h.team in (h.home,h.away)
        and (case checks.code when 1 then 'athletic-club' when 2 then 'atletico-madrid'
          when 3 then 'fc-barcelona' when 4 then 'real-betis' when 5 then 'celta-vigo'
          when 6 then 'deportivo-la-coruna' when 8 then 'espanyol' when 9 then 'getafe'
          when 12 then 'levante' when 13 then 'malaga' when 14 then 'rayo-vallecano'
          when 15 then 'real-madrid' when 16 then 'real-sociedad' when 17 then 'sevilla'
          when 19 then 'valencia' when 20 then 'villarreal' when 23 then 'elche'
          when 48 then 'alaves' when 50 then 'osasuna' when 1490 then 'racing-santander' end)=h.team
        and jsonb_array_length(h.official_starters)=11
        and (select count(distinct el->>'id') from jsonb_array_elements(h.official_starters) el)=11
     )
    )
 ), result as (
    select count(*)=count(distinct id) and count(distinct code)=20
      and count(*) filter(where role='jersey' and ok)>=219 and
      not exists(select from invalid) and bool_and(ok is true and flags is not null) complete,
      jsonb_agg(id order by id) filter(where ok is not true or flags is null or code in (select code from invalid)) missing,
      jsonb_object_agg(id,jsonb_build_array(code,opponent,points,case when role='jersey' then 's' else 'b' end,flags)
        ||case when extra='{}' then '[]'::jsonb else jsonb_build_array(extra) end)
        filter(where points<>'null'::jsonb) players
    from checks
 )
 select jsonb_build_object('pending',missing,'players',case when complete then players end) from result
$$;


create table private.director_training (
 day integer primary key references private.director_action_days(day),
 stamp timestamptz not null, batch text not null,
 dispatch_id bigint, dispatched_at timestamptz, attempts integer not null default 0,
 request_id bigint, requested_at timestamptz, installed_at timestamptz, last_error text,
 ratings integer, separate jsonb, model jsonb, code_sha text
);
alter table private.director_training enable row level security;
revoke all on private.director_training from public,anon,authenticated,service_role;

-- Invalidate the model on any change to the set of verified closures, including restores.
create function private.director_training_batch() returns text
language sql stable security invoker set search_path='' as $$
 select md5(string_agg(concat_ws('/',day,revision,generation,extract(epoch from ready_at)),',' order by day))
 from private.director_action_days where active and ready_at is not null and day>=17
$$;

create or replace function private.director_action_feed() returns jsonb
language sql stable security invoker set search_path='' as $$
 with recent as materialized (
   select day,closed_at,ready_at,players from private.director_action_days
    where active and ready_at is not null order by closed_at desc limit 8
 ), history as (
   select jsonb_agg(jsonb_build_object('day',d.day,'games',(
    select jsonb_agg(jsonb_build_array(g->>'home',g->>'away',g->>'kickoff') order by g->>'kickoff')
    from jsonb_array_elements(d.fixtures) g)) order by d.closed_at) games
   from private.director_action_days d where active and ready_at is not null and day>=17
 ), training as (
   select day,model from private.director_training t where t.installed_at is not null
    and t.batch=private.director_training_batch()
    and t.day=(select day from recent order by closed_at desc limit 1)
 )
 select jsonb_build_object('version',1,'rounds',coalesce(jsonb_agg(
   jsonb_build_object('day',day,'at',ready_at,'players',players) order by closed_at),'[]'),
   'closed',coalesce((select games from history),'[]'),'batch',private.director_training_batch(),
   'trained',(select day from training),'model',(select model from training))
 from recent
$$;

create function private.director_training_target() returns jsonb
language sql stable security invoker set search_path='' as $$
 select c from public.director_league_sports s,jsonb_array_elements(s.calendar) c
 where s.season='2026-27' and (c->>'kickoff')::timestamptz>now()
 order by (c->>'kickoff')::timestamptz limit 1
$$;

create function private.install_director_training(p jsonb) returns integer
language plpgsql security invoker set search_path='' as $$
declare
 d private.director_action_days; f jsonb; m jsonb:=nullif(p->'model','null'); merged jsonb;
 n integer; starters integer; batch_key text; capture timestamptz; target timestamptz;
begin
 if not pg_try_advisory_xact_lock(649733,262717) then return 0; end if;
 select * into strict d from private.director_action_days
  where active and day>=17 and ready_at is not null order by closed_at desc limit 1 for update;
 batch_key:=private.director_training_batch();
 if (p->>'season'='2026-27' and p->>'day'=d.day::text and (p->>'stamp')::timestamptz=d.ready_at
    and p->>'batch'=batch_key and p->>'sha' ~ '^[a-f0-9]{40}$'
    and jsonb_typeof(p->'metrics')='object' and jsonb_typeof(p->'separate')='object'
    and octet_length(p::text)<950000 and exists(
     select from private.director_action_closures() c where (c.day,c.revision,c.generation)=(d.day,d.revision,d.generation)
    )) is not true then raise exception 'wrong_closure'; end if;
 f:=private.director_training_target();
 if m is null and f is not null then raise exception 'missing_model'; end if;
 if m is not null then
  capture:=to_timestamp((m->>'generatedAt')::double precision/1000);
  target:=to_timestamp((m->>'cut')::double precision/1000);
  if (m->>'season'='2026-27' and m->>'day'=f->>'day' and target=(f->>'kickoff')::timestamptz
    and capture>=d.ready_at and capture<=now()+interval '2 minutes' and capture<target
    and (m->>'training')::int>=200 and (m->>'starts')::int>=3000 and (m->>'matches')::int>=170
    and jsonb_array_length(m#>'{model,actions}')=6 and jsonb_array_length(m#>'{model,context}')=6
    and (select count(*)=20 from jsonb_each(m#>'{model,teams}'))
    and (select count(*) between 200 and 900 and bool_and(coalesce(
      k ~ '^[1-9][0-9]{0,8}$' and v->>'pos' in ('DF','MC','DL','PT')
      and v->>'role' in ('PT','CT','LT','CA','MC','MP','EX','DC')
      and v->>'club' ~ '^[a-z-]+$' and v->>'opp' ~ '^[a-z-]+$'
      and (v->>'n')::integer between 2 and 38 and jsonb_typeof(v->'stats')='object'
      and jsonb_typeof(v->'signal')='object' and abs((v->>'actions')::numeric)<40
      and abs((v->>'context')::numeric)<40,false)) from jsonb_each(m->'players') t(k,v))
    and (m-array['season','day','cut','generatedAt','training','starts','matches','players','model'])='{}'
   ) is not true then raise exception 'invalid_model'; end if;
 end if;
 if exists(select from jsonb_each(p->'metrics') t(k,v) where
    (d.players?k and v->0=d.players->k->0 and v->1=d.players->k->1 and v->2=d.players->k->3
     and private.director_action_metrics(v->3)=v->3) is not true)
    or exists(select from jsonb_each(p->'separate') t(k,v) where k !~ '^[a-z-]+/[a-z0-9-]+$'
      or private.director_action_metrics(v)<>v) then raise exception 'invalid_appearance'; end if;
 select count(*) filter(where v->3?'sofa'),count(*) filter(where v->3?'sofa' and v->>2='s')
 into n,starters from jsonb_each(p->'metrics') t(k,v);
 if n<250 or starters<205 then raise exception 'insufficient_ratings'; end if;
 if exists(select from private.director_training t where t.day=d.day and t.batch=batch_key
    and t.installed_at is not null and (t.model is not null or m is null)) then return 0; end if;
 select jsonb_object_agg(k, case when p->'metrics'?k then
   jsonb_build_array(v->0,v->1,v->2,v->3,v->4,(p->'metrics'->k->3)||coalesce(v->5,'{}')) else v end)
 into merged from jsonb_each(d.players) t(k,v);
 update private.director_action_days set players=merged where day=d.day;
 insert into private.director_training(day,stamp,batch,installed_at,ratings,separate,model,code_sha)
 values(d.day,d.ready_at,batch_key,clock_timestamp(),n,p->'separate',m,p->>'sha')
 on conflict(day) do update set stamp=excluded.stamp,batch=excluded.batch,installed_at=excluded.installed_at,
   ratings=excluded.ratings,separate=excluded.separate,model=excluded.model,code_sha=excluded.code_sha,
   last_error=null,request_id=null;
 update private.director_scoring set packet=packet where singleton;
 if not exists(select from public.director_league_sports where season='2026-27'
   and scoring#>>'{actionHistory,trained}'=d.day::text and scoring#>>'{actionHistory,batch}'=batch_key
   and scoring#>'{actionHistory,model}'=coalesce(m,'null')) then raise exception 'mirror_failed';end if;
 return n;
end $$;

-- No external call in the publication transaction. One workflow per batch.
-- The two daily preflights can also recover a lost delivery, without a new token.
create function private.sync_director_training() returns void
language plpgsql security invoker set search_path='' as $$
declare
 d private.director_action_days; t private.director_training; key text;
 req bigint; response record; problem text; endpoint constant text:='ernestoperezfraga911024/Cuban-league';
begin
 if now()>='2027-07-01T00:00Z' or not exists(select from private.matchday_settings where enabled)
  or not pg_try_advisory_xact_lock(649733,262717) then return;end if;
 select * into d from private.director_action_days where active and day>=17 and ready_at is not null
  order by closed_at desc limit 1;
 if not found then return; end if;
 key:=private.director_training_batch();
 select * into t from private.director_training where day=d.day;
 if t.batch=key and t.installed_at is not null and
  (t.model is not null or private.director_training_target() is null) then return;end if;
 if not exists(select from private.director_action_closures() c where
    (c.day,c.revision,c.generation)=(d.day,d.revision,d.generation)) then return;end if;
 if t.batch is distinct from key or t.installed_at is not null then
  insert into private.director_training(day,stamp,batch) values(d.day,d.ready_at,key)
  on conflict(day) do update set stamp=excluded.stamp,batch=excluded.batch,attempts=0,dispatch_id=null,
   dispatched_at=null,request_id=null,requested_at=null,installed_at=null,last_error=null,model=null
  returning * into t;
 end if;
 if t.request_id is not null then
  select status_code,content into response from net._http_response where id=t.request_id;
  if not found and t.requested_at>now()-interval '5 minutes' then return; end if;
  if response.status_code=200 then
   begin
    if private.install_director_training(response.content::jsonb)>0 then return; end if;
   exception when others then
    problem:=case when sqlstate='P0001' then left(sqlerrm,60) else sqlstate end;
   end;
  else problem:='feed_'||coalesce(response.status_code::text,'timeout');end if;
  update private.director_training set request_id=null,last_error=problem where day=d.day;
 end if;
 if t.attempts<3 and (t.dispatched_at is null or t.dispatched_at<now()-interval '1 hour') then
  select net.http_post(
   url:='https://api.github.com/repos/'||endpoint||'/actions/workflows/director-training.yml/dispatches',
   body:=jsonb_build_object('ref','main'),
   headers:=jsonb_build_object('Accept','application/vnd.github+json','Content-Type','application/json',
     'Authorization','Bearer '||decrypted_secret,'User-Agent','Cuban-League-Market-Scheduler',
     'X-GitHub-Api-Version','2026-03-10'),timeout_milliseconds:=15000)
  into req from vault.decrypted_secrets where name='mister_market_github_dispatch_token';
  update private.director_training set dispatch_id=req,dispatched_at=now(),attempts=attempts+1 where day=d.day;
 end if;
 if t.requested_at is null or t.requested_at<=now()-(case when t.attempts>=3 then interval '1 hour'
                                                        else interval '4 minutes' end) then
  req:=net.http_get(url:='https://raw.githubusercontent.com/'||endpoint||'/director-actions-feed/next.json?batch='||key,
     timeout_milliseconds:=20000);
  update private.director_training set request_id=req,requested_at=now() where day=d.day;
 end if;
end $$;
revoke all on function private.director_training_batch(),private.director_action_feed(),
 private.director_action_snapshot(integer,jsonb,timestamptz,uuid,uuid),
 private.director_training_target(),private.install_director_training(jsonb),private.sync_director_training()
 from public,anon,authenticated,service_role;
select cron.schedule('cuban-league-director-training-2627','2-59/5 * * * *','select private.sync_director_training();');
-- Re-evaluate the affected batch only if all the remaining checks now pass.
update private.director_action_days set next_try=now() where day=17 and active and ready_at is null
 and last_error='incomplete_cards' and jsonb_typeof(private.director_action_snapshot(
    day,fixtures,closed_at,revision,generation)->'players')='object';
select private.sync_director_actions();
commit;
