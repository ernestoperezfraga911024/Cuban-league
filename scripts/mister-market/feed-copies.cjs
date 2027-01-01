'use strict';
const { fail } = require('./core.cjs');

// Work on a settled page. An ID can represent a whole batch, so compare each
// occurrence separately before flattening. Never collapse distinct source IDs.
function uniqueFeed(state) {
  const { cardSizes, ...page } = state;
  if (!cardSizes) {
    // Already normalized. Without occurrence boundaries a repeated ID cannot
    // establish that two batches are equal.
    if (page.cardIds && new Set(page.cardIds).size !== page.cardIds.length) fail('unknown_feed_pagination');
    return state;
  }
  const seen = new Map(), events = [];
  let offset = 0, cards = 0, ignoredFeedRows = 0;
  if (cardSizes.length !== page.cardIds.length) fail('unknown_feed_pagination');
  for (const [i, id] of page.cardIds.entries()) {
    const size = cardSizes[i], rows = new Map();
    if (!Number.isInteger(size) || size < -1) fail('unknown_feed_pagination');
    for (let n = 0; n < size; n++) {
      const row = page.events[offset++];
      if (!row || row.feedId !== id) fail('unknown_feed_pagination');
      const prior = rows.get(row.playerId);
      if (prior && JSON.stringify(prior) !== JSON.stringify(row)) fail('feed_card_conflict');
      rows.set(row.playerId, row);
    }
    // -1 is a non-transfer card. No bids, comments or relative times are read.
    const signature = size === -1 ? null : JSON.stringify([...rows.values()].sort((a, b) => String(a.playerId).localeCompare(String(b.playerId))));
    if (seen.has(id)) {
      if (seen.get(id) !== signature) fail('feed_card_conflict');
      continue;
    }
    seen.set(id, signature);
    if (size >= 0) {
      cards++;
      ignoredFeedRows += size - rows.size;
      events.push(...rows.values());
    }
  }
  if (offset !== page.events.length) fail('unknown_feed_pagination');
  return { ...page, cardIds: [...seen.keys()], cards, events, rawCardCount: page.cardIds.length,
    ignoredFeedCards: page.cardIds.length - seen.size, ignoredFeedRows };
}
module.exports = { uniqueFeed };
