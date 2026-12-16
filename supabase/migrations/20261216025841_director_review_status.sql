-- Publication metadata only. Do not expose lineups, the audit log or account information.
create table public.director_review_status (
  season text primary key check (season='2026-27'),
  state text not null check (state in ('running','published','blocked','failed','idle')),
  checked_at timestamptz not null,
  saved_at timestamptz,
  day integer check (day between 17 and 38),
  kickoff timestamptz,
  changes jsonb,
  check (state <> 'published' or saved_at is not null)
);
alter table public.director_review_status enable row level security;
revoke all on public.director_review_status from public,anon,authenticated,service_role;
grant select on public.director_review_status to anon,authenticated;
create policy director_status_read on public.director_review_status
  for select to anon,authenticated using (season='2026-27');

-- A scheduled worker may signal an attempt. Success and change counts must
-- come from the actual 19 snapshots, all written in the daily transaction.
create function private.director_review_progress(requested text) returns text
language plpgsql security invoker set search_path='' as $$
declare
  stamp timestamp:=now() at time zone 'America/New_York';
  latest public.director_daily%rowtype;
  edits jsonb;
  result text;
begin
  if requested is null or requested not in ('running','published','blocked','failed','idle')
     or extract(isodow from stamp) not between 2 and 5 or extract(hour from stamp)<11 then
    raise exception 'invalid_director_attempt';
  end if;
  perform pg_advisory_xact_lock(649733,2611);
  select * into latest from public.director_daily
    where season='2026-27' and created_at<=now() order by created_at desc limit 1;
  if found then
    select jsonb_object_agg(h.participant_id::text,jsonb_build_array(
      (select count(*) from jsonb_array_elements(h.daily#>'{pick,xi}') p
       where not exists(select from jsonb_array_elements(h.daily#>'{model,xi}') m where m->>'id'=p->>'id')),
      h.daily#>>'{pick,captain}' is distinct from h.daily#>>'{model,captain}'))
    into edits from public.director_challenge h
    where h.day=latest.day and h.kickoff=latest.kickoff and h.frozen_at=latest.created_at
      and jsonb_typeof(h.daily#>'{pick,xi}')='array' and jsonb_typeof(h.daily#>'{model,xi}')='array'
    having count(distinct h.participant_id)=19;
  end if;
  if edits is not null and (latest.created_at at time zone 'America/New_York')::date=stamp::date then
    requested:='published';
  elsif requested='published' then
    raise exception 'director_publication_not_verified';
  end if;
  insert into public.director_review_status as s(season,state,checked_at,saved_at,day,kickoff,changes)
  values ('2026-27',requested,now(),latest.created_at,latest.day,latest.kickoff,edits)
  on conflict(season) do update set state=excluded.state,checked_at=excluded.checked_at,
    saved_at=excluded.saved_at,day=excluded.day,kickoff=excluded.kickoff,changes=excluded.changes
  where s.checked_at<=excluded.checked_at
  returning state into result;
  return coalesce(result,'superseded');
end $$;
revoke all on function private.director_review_progress(text) from public,anon,authenticated,service_role;
