'use strict';

// Official 2026/27 gameweekList, read on 2026-12-16. A round belongs to
// its nominal date even when an individual fixture is moved across months.
const officialDates = Object.freeze([null,
  '2026-08-16','2026-08-23','2026-08-30',
  '2026-09-06','2026-09-13','2026-09-16','2026-09-20',
  '2026-10-11','2026-10-18','2026-10-25',
  '2026-11-01','2026-11-08','2026-11-22','2026-11-29',
  '2026-12-06','2026-12-13','2026-12-20',
  '2027-01-03','2027-01-10','2027-01-17','2027-01-24','2027-01-31',
  '2027-02-07','2027-02-14','2027-02-21','2027-02-28',
  '2027-03-07','2027-03-14','2027-03-21',
  '2027-04-04','2027-04-11','2027-04-18','2027-04-21',
  '2027-05-02','2027-05-09','2027-05-16','2027-05-23','2027-05-30'
]);

// LaLiga team IDs are distinct from Mister IDs. Four clubs use a different
// slug for the game itself. Check both sides, round and competition.
const clubs = new Map([
  [2,['atletico-madrid','atletico-de-madrid']], [3,['athletic-club']], [4,['fc-barcelona']],
  [5,['real-betis']], [6,['celta-vigo','rc-celta']], [7,['elche','elche-c-f','elche-cf']],
  [8,['espanyol','rcd-espanyol','rcd-espanyol-de-barcelona']], [9,['getafe','getafe-cf']],
  [11,['levante','levante-ud']], [12,['malaga','malaga-cf']], [13,['osasuna','c-a-osasuna','ca-osasuna']],
  [14,['rayo-vallecano']], [15,['real-madrid']], [16,['real-sociedad']], [17,['sevilla','sevilla-fc']],
  [18,['valencia','valencia-cf']], [20,['villarreal','villarreal-cf']],
  [21,['alaves','d-alaves','deportivo-alaves']], [26,['deportivo-la-coruna','rc-deportivo']],
  [49,['racing-santander','r-racing-club']]
]);
const subscription = 'laliga-easports-2026';
const maxBytes = 4_000_000;

function roundUrl(day) {
  if (!Number.isInteger(day) || day < 1 || day > 38) throw Error('invalid_matchday');
  return 'https://www.laliga.com/laliga-easports/resultados/2026-27/jornada-' + day;
}

function identify(team, seen) {
  const [club,slug=club,matchSlug=slug] = clubs.get(team?.id) || [];
  if (!club || team.slug !== slug || seen.has(club)) throw Error('invalid_fixture_team');
  seen.add(club);
  return {club,matchSlug};
}

function instant(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.000)?(?:Z|[+-]\d\d:\d\d)$/.test(value) ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value.slice(0,10)).toISOString().slice(0,10) !== value.slice(0,10) ||
      Date.parse(value) < Date.UTC(2026,6) || Date.parse(value) >= Date.UTC(2027,6))
    throw Error('invalid_fixture_time');
  return new Date(value).toISOString();
}

function state(match, kickoff, now) {
  if (['Postponed','Suspended'].includes(match.status)) return 'postponed';
  if (match.status === 'PreMatch') return !kickoff || Date.parse(kickoff) > now ? 'scheduled' : 'unknown';
  // Neither the passage of time nor the presence of a score implies full time.
  if (!kickoff || Date.parse(kickoff) > now) return 'unknown';
  if (['FirstHalf','HalfTime','SecondHalf','InPlay','Live'].includes(match.status)) return 'live';
  if (match.status === 'FullTime' &&
      [match.home_score,match.away_score].every(n => Number.isSafeInteger(n) && n >= 0)) return 'finished';
  return 'unknown';
}

function parseFixtures(html, matchday, now = Date.now()) {
  const canonical = roundUrl(matchday);
  if (typeof html !== 'string' || html.length > maxBytes || !Number.isFinite(now)) throw Error('invalid_fixture_page');
  const [script,duplicate] = html.matchAll(/<script\b[^>]*\bid="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/g);
  if (!script || duplicate) throw Error('missing_fixture_data');
  let data;
  try { data = JSON.parse(script[1])?.props?.pageProps; }
  catch { throw Error('invalid_fixture_data'); }
  if (data?.statusCode !== 200 || data.canonical !== canonical || data.season !== '2026' ||
      data.competition !== 'primera-division' || data.subscriptionSlug !== subscription ||
      data.gameweek?.week !== matchday || instant(data.gameweek.date).slice(0,10) !== officialDates[matchday] ||
      !Array.isArray(data.matches) || data.matches.length !== 10) throw Error('invalid_fixture_round');
  const teams = new Set(), ids = new Set();
  return data.matches.map(match => {
    const home = identify(match?.home_team,teams), away = identify(match?.away_team,teams);
    if (!Number.isSafeInteger(match.id) || match.id <= 0 || ids.has(match.id) ||
        match.subscription?.slug !== subscription ||
        match.slug !== 'temporada-2026-2027-laliga-ea-sports-'+home.matchSlug+'-'+away.matchSlug+'-'+matchday)
      throw Error('invalid_fixture_identity');
    ids.add(match.id);
    // LaLiga fills "date" with midnight on the nominal day when no kickoff
    // has been set. Only an explicit "time" is evidence of an actual kickoff.
    const kickoff = match.time == null ? null : instant(match.time);
    if (kickoff && instant(match.date) !== kickoff) throw Error('conflicting_fixture_time');
    return {home:home.club,away:away.club,kickoff,status:state(match,kickoff,now)};
  });
}

async function readFixtures(matchday) {
  // Independent anonymous request, never the authenticated Mister browser.
  const res = await fetch(roundUrl(matchday),{
    credentials:'omit',redirect:'error',signal:AbortSignal.timeout(14000),
    headers:{'Accept-Language':'es-ES','Cache-Control':'no-cache'}
  });
  if (!res.ok || !res.headers.get('content-type')?.includes('text/html') ||
      Number(res.headers.get('content-length')) > maxBytes) throw Error('fixture_source_unavailable');
  return parseFixtures(await res.text(),matchday);
}

module.exports = {readFixtures,parseFixtures,officialDates};
