'use strict';
// Read-only review aids, never inferred mappings or changes to the roster.
const catalog = require('../../catalog/players.json').players;
const aliases = require('../../docs/automation/identity-aliases.json');
const normalized = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// A transfer can reach the roster before the offline catalog is refreshed.
// Require both stable IDs. Never carry a former team's aliases to the new team.
function catalogEntry(team, player, entries = catalog) {
  if (player.team !== team) return;
  const entry = entries.find(c => c.id === player.id);
  if (!entry) return;
  if (player.market_mister_id != null) {
    if (!/^\d+$/.test(player.market_mister_id) || entry.mister_id !== player.market_mister_id) return;
    if (entry.club_id !== team && !entry.mister_source?.url?.startsWith(
      'https://mister.mundodeportivo.com/players/' + entry.mister_id + '/')) return;
    return entry;
  }
  if (entry.club_id === team) return entry;
}
function identityReference(team, roster, names) {
  const candidates = [];
  const players = roster.filter(p => p.team === team).map(p => {
    const entry = catalogEntry(team, p);
    const profile_url = entry?.mister_source?.url || entry?.source?.url || null;
    const verified = aliases.filter(a => a.team === team && a.id === p.id &&
      a.mister_id === entry?.mister_id && a.catalog_url === profile_url);
    const labels = [p.name,entry?.full_name,...verified.flatMap(a => a.names)].filter(Boolean);
    for (const name of names) if (labels.some(label => normalized(label) === normalized(name))) {
      candidates.push({observed_name:name,id:p.id,name:p.name,profile_url,
        verified_alias:verified.find(a => a.names.some(n => normalized(n) === normalized(name))) || null});
    }
    return {id:p.id,name:p.name,full_name:entry?.full_name || null,profile_url};
  });
  return {players,candidates,requires_review:true};
}
module.exports = {identityReference, catalogEntry};
