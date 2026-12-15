'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {forecastSignals,upcoming}=require('../director/round.mjs');
const {prepare,analyze}=require('../director/core.mjs');
const {coach,withoutPlayer}=require('../director/coach.mjs');
const {availability}=require('../director/advice.mjs');
const {breakdown}=require('../director/insights.mjs');
const {freeze}=require('../scripts/director-challenge.cjs');
const now=Date.parse('2026-12-15T18:20Z'),season='2026-27';
const roles=['PT','DF','DF','DF','DF','MC','MC','MC','MC','DL','DL'];
const sources=['futbolfantasy','comuniate','jornadaperfecta'];
function publication(){
  const players=roles.map((_,i)=>({id:'p'+i,probability:83,source_summary:[
    ...sources.map(id=>({id,prediction:'starter'})),
    {id:'predicted11',prediction:'not_available',ballots:0,votes:null}
  ]}));
  return {team:'villarreal',season,status:'published',matchday:17,home:'osasuna',away:'villarreal',
    kickoff_at:'2026-12-19T18:00Z',players,candidates:[]};
}
function input(row,peer=true){
  const name=peer?'Azul':'Ernesto',ownerId=peer?'club':'4776132';
  const players=[...roles,'MC'].map((position,i)=>({id:String(i),position,club:'Villarreal',
    name:'Jugador '+i,value:6000000,ownerId}));
  const catalog={players:players.map(p=>({id:'p'+p.id,misterId:p.id,clubId:'villarreal'})),clubsById:new Map()};
  const cards=Object.fromEntries(players.map(p=>[p.id,'1:4s:1490,2:4s:2,3:4s:48,4:4s:6,5:4s:4,6:4s:13']));
  cards[11]='1:8s:1490,2:9s:2,3:7s:48,4:x:6,5:x:4,6:2b:13';
  const at=new Date(now).toISOString();
  return {now,round:upcoming(row?[row]:[],now),catalog,model:{playersByMisterId:new Map()},
    market:{season,capturedAt:at,players,managers:[{id:ownerId,participantId:peer?2:1,name}]},
    participant:peer?{id:2,name}:undefined,scoring:{at,season,cards},
    rows:[{matchday:10,participant_name:name,lineup:roles.map(position=>({position}))}]};
}
const last=a=>prepare(a).players.at(-1);

test('only verified XIs count, pending Predicted11 is not a vote and incomplete data is neutral',()=>{
  assert.equal(forecastSignals(publication()).sourceCount,3);
  const row=publication();
  for(const p of row.players)Object.assign(p.source_summary[3],{prediction:'consensus',ballots:1,votes:1});
  assert.equal(forecastSignals(row).sourceCount,4);
  row.players[0].source_summary[3].votes=0;
  assert.equal(forecastSignals(row).sourceCount,0);
  for(const damage of [
    r=>r.players.pop(),r=>delete r.candidates,r=>r.players[0].source_summary.pop(),
    r=>r.players[0].source_summary[0].prediction='not_listed',r=>r.players[1].id='p0',
    r=>r.players[0].alternative={id:'p11'},r=>r.players[2].probability=null,
    r=>r.status='pending',r=>r.matchday=16,r=>r.home='other'
  ]){
    const bad=publication();damage(bad);
    const p=last(input(bad));
    assert.equal(p.unlistedBy,0);assert.equal(p.chance,2/6);assert.equal(p.parts.length,2);
    assert.equal(p.probability,null);assert.equal(p.byRole,true);
  }
});

test('the bench and unused matches count once in projections, both profiles and all three styles',()=>{
  for(const peer of [true,false]){
    const data=input(publication(),peer),base=prepare(data),team=analyze(base);
    const p=team.own.at(-1),pending=last(input(null,peer));
    assert.equal(last({...data,includeReference:true}).previousBase,p.base);
    assert.equal(p.unlistedBy,3);assert.equal(p.probability,null);assert.equal(p.chance,.1);
    assert.equal(p.starts,1);assert.equal(p.games,4);assert.equal(p.average,6.5);
    assert.equal(p.eligible,false);assert.ok(p.base>0&&p.base<pending.base);
    assert.ok(Math.abs(p.base-p.parts.reduce((s,x)=>s+x.value*x.weight/100,0))<1e-8);
    assert.deepEqual(p.outcomes,p.scenarios.outcomes);
    assert.ok(p.scenarios.sub>0&&p.scenarios.unused>0);
    assert.match(availability(p),/3 fuentes.*titular ni como alternativa/);
    const html=new JSDOM(breakdown(p)).window.document;
    assert.equal(html.querySelectorAll('.dd-chances b').length,3);
    assert.match(html.body.textContent,/Sin jugar/);
    for(const style of ['balanced','safe','bold']){
      const teamStyle=coach(team,style);
      assert.equal(teamStyle.xi.lineup.length,11);
      assert.ok(!teamStyle.xi.lineup.includes(p));
      const plan=withoutPlayer(teamStyle,team.own[5]);
      assert.ok(plan.lineup.includes(p));assert.notEqual(plan.captain,p);
    }
    const [item]=freeze(team,data.market,data.rows);
    for(const ids of Object.values(item.plans))assert.ok(!ids.includes(p.id));
  }
});

test('one alternative restores the published percentage, the switch is exactly at 70 and zero remains unavailable',()=>{
  const row=publication(),alt=structuredClone(row.players[0]);
  alt.id='p11';alt.probability=27;
  sources.forEach((_,i)=>alt.source_summary[i].prediction=i?'not_listed':'alternative');
  row.candidates.push(alt);
  const p=last(input(row));
  assert.equal(p.probability,27);assert.equal(p.chance,.27);assert.equal(p.unlistedBy,0);
  assert.equal(p.parts.length,2);assert.deepEqual(p.outcomes,p.scenarios.outcomes);
  alt.probability=70;
  const atLimit=last(input(row));
  assert.equal(atLimit.parts.length,6);assert.equal(atLimit.parts.at(-1).weight,5);
  const doubt=input(row);
  doubt.health=[{season,matchday:17,team:'villarreal',player_id:'p11',status:'doubt'}];
  const limited=last(doubt);
  assert.equal(limited.probability,70);assert.equal(limited.chance,.5);assert.equal(limited.byRole,true);
  alt.probability=0;
  assert.equal(last(input(row)).supported,false);
  alt.id='mister-11';alt.probability=32;
  assert.equal(last(input(row)).probability,32);
});

test('el once del 70 % es el recomendado, la elección anterior se mantiene fuera de los planes públicos',()=>{
  for(const peer of [true,false]){
    const row=publication(),alt=structuredClone(row.players[0]);
    alt.id='p11';alt.probability=15;
    sources.forEach((_,i)=>alt.source_summary[i].prediction=i?'not_listed':'alternative');
    row.candidates.push(alt);
    const data=input(row,peer),page=analyze(prepare(data)),close=analyze(prepare({...data,includeReference:true}));
    const p=page.own.at(-1),q=close.own.at(-1);
    assert.equal(p.base,q.base);assert.equal(p.byRole,true);
    assert.ok(!('previousBase' in p));assert.ok(q.previousBase>q.base);
    const [record]=freeze(close,data.market,data.rows);
    assert.deepEqual(record.plans.balanced,[page.xi.captain.id,...page.xi.lineup.map(p=>p.id)]);
    assert.equal(record.trial70[0],record.plans.balanced[0]);
    assert.ok(record.trial70.includes(p.id));
    assert.ok(!record.plans.balanced.includes(p.id));
    assert.deepEqual(Object.keys(record.plans).sort(),['balanced','bold','safe']);
    assert.ok(!('trial70' in freeze(page,data.market,data.rows)[0]));
    data.round.day=22;
    assert.equal(last(data).byRole,true);
    assert.ok(!('trial70' in freeze(analyze(prepare(data)),data.market,data.rows)[0]));
  }
});
test('a suspension or injury always takes priority, even with no backing from any source',()=>{
  for(const status of ['injured','suspended']){
    const data=input(publication());
    data.health=[{season,matchday:17,team:'villarreal',player_id:'p11',status}];
    const p=last(data);assert.equal(p.chance,0);assert.equal(p.supported,false);
    assert.doesNotMatch(availability(p),/10 %/);
  }
});
