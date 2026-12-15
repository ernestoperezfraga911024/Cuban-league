-- The project uses GMT for pg_cron. Only one UTC candidate is 15:00 in Miami.
-- The job runs as its owner and never exposes a new RPC or stores a token.
select cron.schedule('cuban-league-probabilities-weekly', '0 19,20 * * 2', $job$
do $tick$
declare
  miami timestamp := now() at time zone 'America/New_York';
  request_id bigint;
begin
  if now() >= timestamptz '2027-07-01 00:00:00+00'
     or extract(isodow from miami) <> 2 or to_char(miami,'HH24:MI') <> '15:00' then
    return;
  end if;
  select net.http_post(
   url:='https://api.github.com/repos/ernestoperezfraga911024/Cuban-league/actions/workflows/probabilities.yml/dispatches',
   body:=jsonb_build_object('ref','main'),
   headers:=jsonb_build_object('Accept','application/vnd.github+json','Content-Type','application/json',
     'Authorization','Bearer '||decrypted_secret,'User-Agent','Cuban-League-Probabilities',
     'X-GitHub-Api-Version','2026-03-10'),timeout_milliseconds:=15000)
  into strict request_id from vault.decrypted_secrets where name='mister_market_github_dispatch_token';
  if request_id is null then raise exception 'No se pudo solicitar la proyección semanal'; end if;
end;
$tick$;
$job$);
