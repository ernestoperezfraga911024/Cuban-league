'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const catalog=require('../catalog/players.json').players;
const aliases=require('../docs/automation/identity-aliases.json');
const {identityReference}=require('../scripts/forecast/identity-reference.cjs');
const fresh=aliases.filter(a=>['2026-12-03','2026-12-04'].some(day=>a.verified_at?.startsWith(day)));
const normalized=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
test('new verified associations keep the existing ID, club and catalog guard',()=>{
 assert.ok(fresh.length>0);
 for(const a of fresh){
  const c=catalog.find(c=>c.id===a.id&&c.club_id===a.team);assert.ok(c,a.id);
  assert.equal(a.mister_id,c.mister_id,a.id);
  assert.equal(a.catalog_url,c.mister_source?.url||c.source?.url||null,a.id);
  const roster=catalog.filter(c=>c.club_id===a.team).map(c=>({id:c.id,name:c.display_name,team:c.club_id}));
  const ref=identityReference(a.team,roster,a.names);
  for(const name of a.names)assert.ok(ref.candidates.some(x=>x.observed_name===name&&x.id===a.id),a.id+': '+name);
 }
});
test('new literal names never select two players in the same club',()=>{
 const seen=new Map();
 for(const a of aliases)for(const name of a.names){const key=a.team+':'+normalized(name);if(seen.has(key))assert.equal(seen.get(key),a.id,key);else seen.set(key,a.id);}
});
test('December 4 profile associations preserve verified public references and canonical IDs',()=>{
 const today=aliases.filter(a=>a.verified_at?.startsWith('2026-12-04'));
 assert.deepEqual(today.map(a=>a.id).sort(),['r-yeboah','endrick','a-dieng','romain-del-castillo','aaron-martin','o-valentin','g-moreno'].sort());
 for(const a of today){
  assert.match(a.profile_url,/^https:\/\/www\.futbolfantasy\.com\/jugadores\/[^/]+\/laliga-26-27$/);
  assert.match(a.profile_sha256,/^[a-f0-9]{64}$/);
  assert.equal(a.evidence[0].url,a.profile_url);
  assert.equal(a.evidence[0].body_sha256,a.profile_sha256);
  assert.equal(a.evidence[0].fetched_at,a.verified_at);
 }
});
test('profile variants stay constrained to their club and unknown catalog URLs remain null',()=>{
 for(const [team,id,name] of [['getafe','mister-328','Daniel Carvajal'],['espanyol','mister-5521760','Alejandro Santiago'],['valencia','mister-5340038','Aaron Ndive Mayol']]){
  const a=fresh.find(a=>a.team===team&&a.id===id&&a.names.includes(name));assert.ok(a);assert.equal(a.catalog_url,null);
  const other=catalog.filter(c=>c.club_id!==team).map(c=>({id:c.id,name:c.display_name,team:c.club_id}));
  assert.equal(identityReference('real-madrid',other,[name]).candidates.some(c=>c.id===id),false);
 }
});
