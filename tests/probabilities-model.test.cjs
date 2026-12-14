'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {people,N,groups,groupDays,fit,prepare,shares,hash,squadSignal}=require('../scripts/probabilities/model.cjs');
const {simulate,champions,record}=require('../scripts/probabilities/simulate.cjs');
const {build,validate,snapshot}=require('../scripts/probabilities/feed.cjs');
const {publish}=require('../scripts/probabilities/publish.cjs');
const {replay}=require('../scripts/probabilities/backtest.cjs');
const live=require('../data/probabilities.json');
function season(days=8){
 return Array.from({length:days},(_,i)=>people.map((p,j)=>({participant_name:p.name,matchday:i+1,
  points:38+(i*7+j*11)%35,goals:(i+j)%4,clean_sheets:j%3,negative_balance_no_score:false,
  has_postponed_matches:false,updated_at:'2026-10-10T12:00:00Z',lineup:[]}))).flat();
}
function advanced(){
 return season(1).map((r,i)=>({...r,matchday:23,points:i===0?6:0,has_postponed_matches:true,
  lineup:Array.from({length:11},(_,k)=>({club_id:k<2?'played':'pending',displayed_points:!i&&!k?6:0,captain_multiplier:k===0?3:1}))}));
}
test('19 activos, grupos del calendario y plazas exactas en las 100.000 temporadas',()=>{
 const p=validate(live);
 assert.deepEqual(groups.map(g=>g.length),[4,5,5,5]);
 assert.deepEqual(groupDays,[3,7,9,12,15,18,21,24]);
 assert.equal(p.teams.length,19);
 assert.equal(JSON.stringify(p).includes('Esteban'),false);
 for(const h of p.history){
  for(const [index,total] of [100000,300000,400000].entries())assert.equal(h.values.reduce((n,r)=>n+r[index],0),total);
 }
});
test('protección exclusiva del campeón desplaza al 15.º y conserva cuatro descensos',()=>{
 for(let champion=0;champion<19;champion++){
  const rows=people.map(()=>({title:0,podium:0,down:0,saved:0,positions:Array(19).fill(0)}));
  record(people.map((_,i)=>i),champion,rows);
  assert.equal(rows[champion].down,0);
  assert.equal(rows[14].down,Number(champion>=15));
  assert.equal(rows.reduce((n,r)=>n+r.down,0),4);
  assert.equal(rows[champion].saved,Number(champion>=15));
 }
});
test('Champions comparte jornadas, desempates de grupo, dos mangas y final única',()=>{
 const s=Array.from({length:3},()=>new Float64Array(39*N));
 const q=groups.flatMap(g=>g.slice(0,2)),draw={quarters:q};
 for(const i of q)s[0][i]=10;
 for(const i of [0,2,4,6])s[0][27*N+q[i]]=10;
 s[0][28*N+q[1]]=11;
 s[0][32*N+q[1]]=12;s[0][33*N+q[2]]=11;
 s[0][32*N+q[4]]=10;s[0][37*N+q[1]]=3;s[0][37*N+q[4]]=3;
 s[1][37*N+q[1]]=1;s[2][37*N+q[4]]=5;
 assert.equal(champions(s,()=>0.4,draw),q[1]);
 s[1][37*N+q[4]]=1;
 assert.equal(champions(s,()=>0.4,draw),q[4]);
});
test('clasificación final respeta puntos, goles, porterías y el último desempate por ID',()=>{
 const rows=season(38);
 rows.forEach(r=>{r.points=10;r.goals=r.clean_sheets=0;});
 const last=rows.slice(-N);
 last[3].goals=1;last[2].clean_sheets=1;last[4].points++;
 const result=simulate(prepare(rows),{runs:30});
 assert.deepEqual([4,3,2,0,1].map(i=>result[i].mode),[1,2,3,4,5]);
 assert.deepEqual(result[4].range,[381,381,381]);
 assert.equal(result[4].title,30);
});
test('aplazados conservan puntos una sola vez, ajustan el capitán y jamás cuentan como fecha completa',()=>{
 const partial=advanced();partial[2].negative_balance_no_score=true;
 const input=prepare([...season(),...partial]);
 assert.deepEqual(input.partial,[23]);assert.equal(input.closed.length,8);
 assert.equal(shares(partial)[0],9/13);assert.equal(shares(partial)[1],9/13);assert.equal(shares(partial)[2],0);
 assert.deepEqual(fit(input).teams.map(r=>r.mean),fit(prepare(season())).teams.map(r=>r.mean));
 const first=simulate(input,{runs:200});
 partial[0].points+=12;
 const after=simulate(input,{runs:200});
 assert.equal(after[0].current-first[0].current,12);
 assert.deepEqual(after[0].range,first[0].range.map(x=>x+12));
 assert.deepEqual(after[2].range,first[2].range);
});
test('sin confirmación del avance, faltantes y duplicados se detiene la publicación',()=>{
 const a=season();
 for(const x of [a.slice(1),a.concat(a[0]),a.map((r,i)=>i?r:{...r,points:null}),a.map((r,i)=>i?r:{...r,participant_name:'otro'}),season(3)])
  assert.throws(()=>prepare(x));
 assert.throws(()=>shares(advanced().map(r=>({...r,lineup:[]}))));
 assert.throws(()=>prepare(a.map((r,i)=>i?r:{...r,negative_balance_no_score:true})));
});
test('simulación reproducible sin modificar filas, orden arbitrario y saldo negativo con cero',()=>{
 const rows=season();rows[0].points=0;rows[0].negative_balance_no_score=true;
 const initial=JSON.stringify(rows);
 const a=simulate(prepare(rows),{runs:800});
 const b=simulate(prepare(rows.slice().reverse()),{runs:800});
 assert.deepEqual(a,b);assert.equal(JSON.stringify(rows),initial);
 assert.equal(a[0].current,rows.filter(r=>r.participant_name===people[0].name).reduce((s,r)=>s+r.points,0));
 assert.ok(a.every(r=>r.title<=r.podium&&r.down+r.podium<=800&&r.range[0]<=r.range[1]&&r.range[1]<=r.range[2]));
});
test('fuerza reducida hacia la media, variabilidad diferenciada y peso de plantilla decreciente',()=>{
 const rows=season(15);
 rows.forEach((r,j)=>{if(j%19===0)r.points=60;if(j%19===1)r.points=r.matchday%2?90:30;});
 const a=prepare(rows),base=fit(a),withSquad=fit(a,{values:people.map(()=>[12,12])});
 assert.ok(base.teams[1].spread>base.teams[0].spread);
 const diff=h=>withSquad.teams[0].expected(h)-base.teams[0].expected(h);
 assert.ok(diff(0)>diff(4)&&diff(4)>diff(19));
 assert.equal(squadSignal([],null),null);
});
test('correcciones recalculan la historia afectada, sin filtrar fechas futuras',()=>{
 const rows=season(7),a=build({rows,runs:150});
 assert.equal(a,build({rows,previous:a,runs:150}));
 rows.at(-1).points+=90;
 const b=build({rows,runs:150,previous:a});
 assert.deepEqual(a.history.slice(0,-1),b.history.slice(0,-1));
 assert.notEqual(a.revision,b.revision);
 rows[0].points++;
 const c=build({rows,runs:150,previous:b});
 assert.notEqual(c.history[0].key,b.history[0].key);
 assert.equal(hash(snapshot(prepare(rows))),c.revision);
});
test('reproducción temporal excluye adelantos, aísla la franja de descenso y usa 19 participantes',()=>{
 const rows=season(11);
 const a=replay(rows,{runs:200});
 assert.equal(a.observations,114);assert.equal(a.cuts,4);
 assert.deepEqual(a,replay([...rows,...advanced()],{runs:200}));
});
test('escritura limitada a la rama de datos, sin cambios ni escrituras ante error',async()=>{
 const sha='a'.repeat(40),calls=[];
 const api=async(method,path,body)=>{
  calls.push([method,path,body]);
  if(method==='GET')return {sha:'b'.repeat(40),content:Buffer.from(JSON.stringify(live)).toString('base64')};
 };
 await publish(api,sha,async old=>old);
 await assert.rejects(publish(api,sha,async()=>{throw Error('Jornada incompleta');}));
 await assert.rejects(publish(api,sha,async()=>({...live,teams:[]})));
 assert.ok(calls.every(([m])=>m==='GET'));
 await publish(api,sha,async old=>({...old,fingerprint:'c'.repeat(64)}));
 assert.deepEqual(calls.at(-1).slice(0,2),['PUT','contents/probabilities.json']);
 assert.equal(calls.at(-1)[2].branch,'probabilities-feed');
 assert.equal(calls.at(-1)[2].sha,'b'.repeat(40));
});
test('los cruces confirmados exigen grupos completos, sin duplicados y equipos clasificados',()=>{
 const missing=prepare(season(23)),group=groups.flatMap(g=>g.slice(0,2));
 assert.throws(()=>simulate(missing,{runs:10,draw:{quarters:group}}));
 const full=prepare(season(25));
 assert.throws(()=>simulate(full,{runs:10,draw:{quarters:Array(8).fill(0)}}));
 assert.throws(()=>simulate(full,{runs:10,draw:{quarters:groups.flat().slice(0,8)}}),/clasificados/);
});
test('sin actas futuras, el corte inicial se reconstruye solo con los datos anteriores',()=>{
 const rows=season(8);
 const p=build({rows,runs:100}),q=build({rows:rows.filter(r=>r.matchday<=6),runs:100});
 assert.deepEqual(p.history[2].values,q.history.at(-1).values);
 assert.equal(p.history[2].rebuilt,true);
});
