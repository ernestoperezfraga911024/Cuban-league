'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../director/core.mjs');
const {styles,quarter,coach,coachAvailable,withoutPlayer}=require('../director/coach.mjs');

function sample(){
  const player=(id,position,base,outcomes=[[base,1]])=>({
    id,name:id,position,base,value:4e6,own:true,scores:[base,base],supported:true,chance:.9,
    premiums:{3:2*base,2:base,1.5:base*.5},scenarios:{outcomes}
  });
  const players=[
    player('steady','PT',5),player('usual','PT',6,[[0,.25],[8,.75]]),
    player('swing','PT',4,[[0,.75],[16,.25]]),
    ...['DF','DF','DF','MC','MC','MC','MC','MC','DL','DL'].map((pos,i)=>player(String(i),pos,3)),
  ];
  return analyze({players,shapes:new Map([['3-5-2',[1,3,5,2]]]),participantId:2});
}

test('tres estilos, tres porteros y capitanes, sin cambiar los puntos previstos ni las identidades',()=>{
  const original=sample();
  assert.deepEqual(styles.map(s=>s.id),['safe','balanced','bold']);
  assert.equal(coach(original,'balanced'),original);
  assert.equal(coach(original,'unknown'),original);
  for(const [style,keeper,total] of [['safe','steady',45],['balanced','usual',48],['bold','swing',42]]){
    const result=coach(original,style),xi=result.xi;
    assert.equal(xi.captain.id,keeper);
    assert.equal(xi.captain,result.captains[0]);
    assert.equal(xi.total,total);
    assert.equal(new Set(xi.lineup).size,11);
    assert.ok(xi.lineup.includes(xi.captain));
    assert.ok(xi.lineup.every(p=>original.own.includes(p)));
    assert.equal(result.deals,original.deals);
    assert.equal(withoutPlayer(result,xi.lineup[1]),null);
    assert.equal(withoutPlayer(result,xi.captain).captain.id,style==='balanced'?'steady':'usual');
  }
  assert.equal(original.xi.captain.id,'usual');
  assert.equal(original.xi.total,48);
});

test('cuartos ponderados con fracciones, ausencias, negativos y redondeo ×1,5 por nota',()=>{
  const p={mult:1.5,scenarios:{outcomes:[[-3,.125],[0,.5],[3,.25],[9,.125]]}};
  assert.deepEqual(quarter(p,'safe'),{base:-1.5,extra:-.5});
  assert.deepEqual(quarter(p,'bold'),{base:6,extra:3.5});
  assert.deepEqual(p.scenarios.outcomes[0],[-3,.125]);
});

test('sin escenarios se conserva el modelo y con vacantes se respeta el subtotal',()=>{
  const original=sample();
  const incomplete=analyze({...original,players:original.players.filter(p=>p.id!=='0')});
  assert.equal(incomplete.xi,null);
  const styled=coach(incomplete,'bold');
  assert.equal(styled.draft.total,39);
  assert.deepEqual(styled.draft.gaps,['DF']);
  assert.equal(styled.draft.lineup.length,10);
  assert.equal(styled.draft.captain.id,'swing');
  delete original.own[0].scenarios;
  assert.equal(coachAvailable(original),false);
  assert.equal(coach(original,'safe'),original);
});

test('respeta bajas de la revisión y candidatos inelegibles al recalcular el plan B',()=>{
  const original=sample();
  const reviewed=coach(original,'safe');
  const balanced=coach({...original,xi:reviewed.xi},'balanced',original);
  assert.deepEqual(balanced.withdrawn,['usual']);
  assert.equal(withoutPlayer(balanced,balanced.xi.captain).captain.id,'swing');
  assert.equal(original.xi.captain.id,'usual');
  const result=coach(reviewed,'bold',original);
  assert.equal(result.xi.captain.id,'swing');
  assert.equal(withoutPlayer(result,result.xi.captain).captain.id,'steady');
  const player=original.players.find(p=>p.id==='swing');
  player.chance=.5;
  const risky=coach(analyze(original),'bold');
  assert.ok(!risky.captains.some(p=>p.id==='swing'));
  player.chance=0;
  assert.ok(!coach(analyze(original),'bold').xi.lineup.some(p=>p.id==='swing'));
});
