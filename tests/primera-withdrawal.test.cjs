const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const roster=require('../league-roster.js');
const data=require('../data.json');
const {withdrawal:w}=roster;
const projected=roster.project(data);
const managers=["13314107","5014980","14549454","5003988","10341686","4987333","4776132","15362531","5004779","7070583","14549388","15362521","13316533","12110474","8622640","8622570","12110346","4776436","10309333","7070670"].map(id=>({id,name:id}));
const active=managers.filter(m=>m.id!==w.misterId);

test('season projection leaves financial identities and previous seasons intact',()=>{
  assert.equal(projected.marketParticipants,data.participants);
  const {marketParticipants,withdrawal,...publicData}=projected;
  assert.ok(!JSON.stringify(publicData).includes(w.name));
  assert.deepEqual(projected.champions.groups.map(g=>g.teams.length),[4,5,5,5]);
  assert.equal(projected.champions.format.qualifiedPerGroup,2);
  const other={...data,currentSeason:'2027/28'};
  assert.equal(roster.project(other),other);
  assert.deepEqual(roster.activeCapture(managers,w.season),active);
  assert.deepEqual(roster.activeCapture(active,w.season),active);
  assert.throws(()=>roster.activeCapture(managers.slice(1),w.season));
});

test('Champions counts 19 distinct entries and Copa preserves the J11 exit',()=>{
  const source=fs.readFileSync(require.resolve('../app.js'),'utf8').replace(/init\(\);\s*$/,'');
  const ctx=vm.createContext({window:{addEventListener(){}},projected,assert});
  vm.runInContext(source,ctx);
  vm.runInContext(`
    DATA=projected;
    LIVE_MATCHDAY_ROWS=Array.from({length:24},(_,i)=>activeParticipants().map((p,k)=>({
      participantName:p.name,matchday:i+1,points:k+1,misterRank:19-k
    }))).flat();
    assert.equal(deriveChampionsStatsFromLeague().publishedMatchdays.length,8);
    const cup=buildCupTournament();
    assert.equal(cup.rounds.find(r=>r.matchday===11).eliminated,null);
    assert.equal(cup.finalMatchday,22);
    assert.ok(cup.champion);
    LIVE_MATCHDAY_ROWS.pop();
    assert.equal(deriveChampionsStatsFromLeague().publishedMatchdays.length,7);
  `,ctx);
});

test('market requires all 19 verified identities and checks absence independently',()=>{
  const {context}=require('../scripts/mister-market/core.cjs');
  const {managerLinks}=require('../scripts/mister-market/verification.cjs');
  const meta={leagueId:w.leagueId,managers:active,clubs:managers};
  const snapshot={...context(meta),players:[]};
  assert.equal(snapshot.managers.length,20);
  assert.equal(snapshot.managers.at(-1).id,w.misterId);
  assert.throws(()=>context({...meta,managers:managers.slice(1)}));
  const standings={leagueId:w.leagueId,managers:active.map(m=>({...m,href:'/users/'+m.id}))};
  assert.equal(managerLinks(standings,snapshot).length,19);
  assert.throws(()=>managerLinks(standings,{...snapshot,players:[{ownerId:w.misterId}]}));
  assert.throws(()=>managerLinks({...standings,managers:standings.managers.slice(1)},snapshot));
});
