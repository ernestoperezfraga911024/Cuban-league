'use strict';

// A single pass over the visible pairs of the distinct, probability-first XI.
// Never recalculate probabilities, cascade a swap or move another starter.
function starterSupport(player) {
  return player.assessment.sources.filter(s => s.id === 'predicted11'
    ? s.prediction === 'consensus' && s.ballots === 1 && s.votes === 1
    : s.prediction === 'starter').length;
}

function applyJ17Tiebreak(fixture, priority, evaluated) {
  if (fixture.season !== '2026-27' || fixture.matchday !== 17) return priority;
  const starters = new Set(priority.players.map(p => p.id));
  const pairs = priority.players.map(p => [p.id, evaluated.get(p.id).probability < 70 ? p.alternative_id : null]);
  const eligible = [];
  pairs.forEach(([id, alt], index) => {
    if (!alt || starters.has(alt)) return;
    const a = evaluated.get(id), b = evaluated.get(alt);
    const gap = a.probability - b.probability;
    const gain = starterSupport(b) - starterSupport(a);
    if (gap >= 0 && gap <= 5 && gain > 0) eligible.push({index, id, alt, gap, gain});
  });
  // A reserve covering several slots can win only once.
  eligible.sort((a,b) => b.gain - a.gain || a.gap - b.gap || a.index - b.index);
  const players = priority.players.slice(), promotions = priority.promotions.slice();
  for (const {index, id, alt, gain} of eligible) {
    if (starters.has(alt)) continue;
    starters.add(alt);
    players[index] = {...players[index], id:alt, alternative_id:id};
    promotions.push({slot:index+1,from:id,to:alt,from_probability:evaluated.get(id).probability,
      to_probability:evaluated.get(alt).probability,rule:'j17-support-v1',support_gain:gain});
  }
  return {players, promotions, pairs};
}
module.exports = {applyJ17Tiebreak, starterSupport};
