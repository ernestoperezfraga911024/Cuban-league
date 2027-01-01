'use strict';
const { uniqueFeed } = require('./feed-copies.cjs');

const { ORIGIN, DEFAULTS, fail, hash, context, snapshot, MarketError } = require('./core.cjs');
const { readMarketDocument, readFilterDocument, readFeedDocument } = require('./dom.cjs');
const { selectLeague, readLeagueDocument } = require('./league-context.cjs');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const fingerprint = state => hash({ rows: state.rows, hasMore: state.hasMore });

async function waitStable(read, accept, { timeout = 40000, stableFor = 1500, interval = 200,
  now = Date.now, sleep = pause, label = 'unspecified' } = {}) {
  const started = now(), end = started + timeout;
  let signature, since, samples = 0, acceptedSamples = 0, changes = 0;
  while (now() < end) {
    const state = await read();
    const next = hash(state);
    samples++;
    if (!accept(state)) { signature = undefined; since = undefined; }
    else {
      acceptedSamples++;
      if (next !== signature) { signature = next; since = now(); changes++; }
      else if (now() - since >= stableFor && now() < end) return state;
    }
    await sleep(interval);
  }
  const error = new MarketError('page_not_settled');
  // Counts and a static step label only; never include DOM data or credentials.
  error.waitDetails = { step: /^[a-z_]+$/.test(label) ? label : 'unspecified',
    samples, acceptedSamples, changes, elapsedMs: now() - started };
  throw error;
}
function assertLeague(state, config) {
  if (state.leagueId !== config.leagueId) fail(state.leagueId ? 'wrong_league' : 'session_or_page_unavailable');
  return state;
}
function verifyFilters(filters, owner, resetRanges, team = '0') {
  if (filters.owner !== owner || filters.team !== team || filters.position !== '0'
    || filters.injured !== false || filters.stealable === true) fail('unexpected_filters');
  if (hash(filters.ranges) !== hash(resetRanges)) fail('unexpected_price_filter');
}
function pageExtended(before, after) {
  if (after.rows.length <= before.rows.length) return false;
  if (before.rows.some((p, i) => p.id !== after.rows[i]?.id)) fail('pagination_changed');
  const ids = after.rows.map(p => p.id);
  if (new Set(ids).size !== ids.length) fail('duplicate_page_row');
  return true;
}
// Mister may return an empty final batch after a full page (e.g. 250 free players).
// Accept that terminal signal only with the complete, unchanged list; waitStable
// still requires two seconds of identical observations after the click.
function pageFinished(before, after) {
  if (after.hasMore !== false || !before.rows.length || after.rows.length !== before.rows.length) return false;
  if (before.rows.some((p, i) => p.id !== after.rows[i]?.id)) fail('pagination_changed');
  const ids = after.rows.map(p => p.id);
  if (new Set(ids).size !== ids.length) fail('duplicate_page_row');
  return hash(before.rows) === hash(after.rows);
}
async function paginate(initial, { read, next, maxPages = 40, wait = waitStable, progress = () => {} }) {
  let state = initial;
  for (let page = 1; state.hasMore; page++) {
    if (page >= maxPages) fail('pagination_limit');
    const before = state;
    const summary = s => ({ rows: s.rows.length, ready: !!s.ready, popupOpen: !!s.popupOpen,
      hasMore: !!s.hasMore, prefixMatches: before.rows.every((p, i) => p.id === s.rows[i]?.id) });
    let last = before;
    progress({ phase: 'market', step: 'pagination_before', page, ...summary(before) });
    await next();
    try {
      state = await wait(async () => { last = await read(); return last; },
        s => s.ready && !s.popupOpen && (pageExtended(before, s) || pageFinished(before, s)),
        { stableFor: 2000, label: 'market_pagination' });
      progress({ phase: 'market', step: 'pagination_after', page, beforeRows: before.rows.length, ...summary(state) });
    } catch (error) {
      progress({ phase: 'market', step: 'pagination_failed', page, beforeRows: before.rows.length, ...summary(last) });
      throw error;
    }
  }
  return state;
}

async function collect(page, config = DEFAULTS, { wait = waitStable, progress = () => {} } = {}) {
  const startedAt = new Date().toISOString();
  const deadline = Date.now() + 12 * 60 * 1000;
  page.setDefaultTimeout(20000);
  async function checked(fn) {
    if (Date.now() > deadline) fail('capture_timeout');
    const url = new URL(page.url());
    if (url.origin !== ORIGIN) fail('session_or_page_unavailable');
    return assertLeague(await page.evaluate(fn), config);
  }
  let initialNavigation = true;
  async function go(path) {
    progress({ phase: 'market', step: path === '/feed' ? 'navigate_feed' : 'navigate_search' });
    await page.goto(`${ORIGIN}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (new URL(page.url()).origin !== ORIGIN) fail('session_or_page_unavailable');
    if (initialNavigation) { initialNavigation = false; await selectLeague(page, config, { wait, progress }); }
    else {
      const selected = await wait(() => page.evaluate(readLeagueDocument), s => !!s.leagueId,
        { stableFor: 300, label: 'active_league' });
      assertLeague(selected, config);
    }
  }
  async function feed() {
    await go('/feed');
    const state = await wait(() => checked(readFeedDocument), s => s.ready && s.cards > 0,
      { stableFor: 2500, label: 'market_feed' });
    return uniqueFeed(state).events;
  }
  const feedBefore = await feed();
  await go('/search');
  progress({ phase: 'market', step: 'wait_search_list' });
  await page.locator('.search-players-list').waitFor({ state: 'visible' });
  await page.locator('input.search-players-input').fill('');
  const readMarket = async () => {
    const state = await checked(readMarketDocument);
    if (state.search !== '' || state.favorites !== false) fail('unexpected_search_filter');
    return state;
  };
  const initial = await checked(readMarketDocument);
  if (initial.favorites) await page.locator('.search-players-filter-favs').click();
  async function openFilters() {
    progress({ phase: 'market', step: 'open_filters' });
    await page.locator('.search-players-filter-btn').click();
    await page.locator('#popup-content select[name="owner"]').waitFor({ state: 'visible' });
  }
  await openFilters();
  await page.locator('#popup-content .search-players-filter-reset').click();
  // Mister closes the popup on reset. Re-open it before selecting a partition.
  await page.locator('#popup-content select[name="owner"]').waitFor({ state: 'hidden' });
  await wait(readMarket, s => s.ready && !s.popupOpen && s.rows.length > 0, { label: 'market_filter_reset' });
  await openFilters();
  const meta = await checked(readFilterDocument);
  context(meta, config);
  const resetRanges = meta.ranges;
  if (resetRanges.length !== 4 || resetRanges.some(r => !/^\d+$/.test(r.value || ''))
    || resetRanges.filter(r => r.name.endsWith('_from')).some(r => Number(r.value) !== 0)
    || resetRanges.filter(r => r.name.endsWith('_to')).some(r => Number(r.value) <= 0)) fail('unknown_price_filter');
  verifyFilters(meta, '0', resetRanges);

  async function partition(kind, owner, alreadyOpen) {
    if (!alreadyOpen) await openFilters();
    const old = await readMarket();
    progress({ phase: 'market', step: kind === 'free' ? 'select_free' : 'select_owned' });
    await page.locator('#popup-content select[name="owner"]').selectOption(owner);
    verifyFilters(await checked(readFilterDocument), owner, resetRanges);
    await page.locator('#popup-content .search-players-filter-apply').click();
    await page.locator('#popup-content select[name="owner"]').waitFor({ state: 'hidden' });
    // Closing the modal is not evidence of new data: wait for a different, stable list.
    const first = await wait(readMarket, s => s.ready && !s.popupOpen && s.rows.length > 0
      && fingerprint(s) !== fingerprint(old), { stableFor: 2000, label: 'market_partition' });
    const full = await paginate(first, { read: readMarket, wait, progress,
      next: () => page.locator('.search-players-more').click() });
    await openFilters();
    verifyFilters(await checked(readFilterDocument), owner, resetRanges);
    // Re-applying the same filter only closes this read-only search dialog.
    await page.locator('#popup-content .search-players-filter-apply').click();
    await page.locator('#popup-content select[name="owner"]').waitFor({ state: 'hidden' });
    await wait(readMarket, s => s.ready && !s.popupOpen && s.rows.length > 0, { label: 'market_filter_recheck' });
    return { leagueId: full.leagueId, partition: kind, exhausted: true, filtersVerified: true, rows: full.rows };
  }
  const free = await partition('free', '-1', true);
  const owned = await partition('owned', '-2', false);
  const feedAfter = await feed();
  return snapshot({ meta, free, owned, feedBefore, feedAfter, startedAt, completedAt: new Date().toISOString() }, config);
}
module.exports = { collect, waitStable, paginate, pageExtended, verifyFilters, assertLeague };
