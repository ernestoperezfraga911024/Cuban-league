'use strict';
const {fail}=require('./core.cjs');

// This projection is only for historical references. Never add a missing
// footballer to the current snapshot or assign a price, owner or sale.
function archivedPlayers(snapshot, absences, events) {
  const missing = new Set(events.map(e => e.playerId));
  for (const p of snapshot.players) missing.delete(p.playerId);
  const result = [];
  // The same ID can return and disappear again. Use its last verified row.
  for (let i = absences.length - 1; missing.size && i >= 0; i--) {
    const entry = absences[i];
    for (const p of entry.players) {
      const id = p.playerId;
      if (!missing.has(id)) continue;
      const club = entry.clubs.find(c => c.clubId === p.clubId && c.absentPlayerIds.includes(id));
      const reads = entry.readings;
      if (p.ownerId !== null || p.ownershipStatus !== 'free' || p.clauseValue !== null
        || entry.status !== 'not_listed_in_search' || !club || club.playerIds.includes(id)
        || reads.length !== 2 || !reads[0].playersHash || reads[0].playersHash !== reads[1].playersHash
        || reads.some(r => r.playerIds.includes(id)) || !(Date.parse(entry.observedAt) <= Date.parse(snapshot.completedAt)))
        fail('invalid_absence_evidence');
      result.push({id, name:p.name, position:p.position, photo:p.photoUrl,
        club:club.lastClubName ?? snapshot.clubs.find(c => c.id === p.clubId)?.name});
      missing.delete(id);
    }
  }
  if (missing.size) fail('unverified_history_player');
  return result;
}
module.exports={archivedPlayers};
