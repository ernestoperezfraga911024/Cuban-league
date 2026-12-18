'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {currentFocus}=require('../scripts/director-focus.cjs');
const {refreshSQL}=require('../scripts/director-refresh.cjs');
const at=Date.parse('2026-12-18T16:00:00Z');
const date=minutes=>new Date(at+minutes*60000).toISOString();
function input(){
  const team='rayo-vallecano',key='laliga-2026-27-j17-rayo-vallecano-malaga';
  const fixture={home:team,away:'malaga',season:'2026-27',matchday:17,kickoff_at:date(1800),key};
  const players=Array.from({length:11},(_,i)=>({slot:i+1,id:'p'+i,probability:80,
    source_summary:[...['futbolfantasy','comuniate','jornadaperfecta'].map(id=>({id,prediction:'starter'})),
      {id:'predicted11',prediction:'not_available',ballots:0}]}));
  const projection={...fixture,team,fixture_key:key,formation:'4-2-3-1',players,candidates:[],evidence_at:date(-1)};
  const payload={...fixture,team,fixture_key:key,proposal:projection};
  const req={token:'old',published_at:date(-250),packet:{team,expected_fixture:fixture},
    roster:[{team,id:'absent'},...players.map(p=>({team,id:p.id}))],window:{notBefore:date(-5),expiresAt:date(80)}};
  const notice={team,fixture_key:key,verified:true,url:'https://example.org/parte',
    reason:'Baja contrastada con las alineaciones del club',absent:['absent']};
  return {req,projection,built:{fixture,payload},notice};
}
test('solo una lectura vigente y verificada genera la publicación puntual del club',()=>{
  const {req,built,projection,notice}=input();
  const sql=refreshSQL(req,built,projection,notice,at);
  assert.match(sql,/begin_recovery\(.*jsonb_build_array\(club\)/);
  assert.match(sql,/p\.published_at=.*previous/);
  assert.match(sql,/not d\.paused/);
  assert.match(sql,/register_fixture[\s\S]+save_draft[\s\S]+deliver[\s\S]+publication_mismatch[\s\S]+finish_run/);
  assert.doesNotMatch(sql,/update public|delete from|insert into|begin_run\(/i);
  for(const change of [{verified:false},{team:'otro'},{fixture_key:'otro'},{url:'http://example.org'},
     {absent:['p2']},{absent:['unknown']}]){
    assert.throws(()=>refreshSQL(req,built,projection,{...notice,...change},at));
  }
  assert.throws(()=>refreshSQL(req,built,projection,notice,at+81*60000));
  assert.throws(()=>refreshSQL(req,built,{...projection,evidence_at:date(-10)},notice,at));
  assert.throws(()=>refreshSQL(req,built,{...projection,players:projection.players.slice(0,10)},notice,at));
});
test('una segunda captura solo reutiliza evidencia del mismo partido y de la versión verificada',()=>{
  const {req,projection}=input(),summary={day:17,token:'fresh'};
  const snapshot={data:{at},focusStart:{at:at-600000,token:req.token,published:{[projection.team]:req.published_at}}};
  const row={...projection,status:'published',published_at:date(0)};
  const valid=changes=>currentFocus(snapshot,summary,req,{...row,...changes},projection);
  assert.ok(valid({}));assert.ok(valid({published_at:req.published_at}));
  for(const change of [{away:'otro'},{matchday:18},{kickoff_at:date(1500)},{status:'withdrawn'},
    {candidates:[{id:'extra'}]},{published_at:date(-300)},{players:row.players.slice().reverse()}]){
    assert.equal(valid(change),false);
  }
  assert.equal(currentFocus({data:{at}},summary,req,row,projection),false);
  assert.equal(currentFocus(snapshot,summary,{...req,token:'other'},row,projection),false);
});
