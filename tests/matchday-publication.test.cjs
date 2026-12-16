'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const roster = require('../league-roster.js');
const participants = roster.project(require('../data.json')).participants.filter(p=>p.active!==false);
const ids = '4776132 4776436 4987333 5003988 5004779 5014980 7070583 7070670 8622570 8622640 10309333 10341686 12110346 12110474 13314107 13316533 14549388 14549454 15362521'.split(' ');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root,name),'utf8').replaceAll('\r\n','\n');
const migration = 'supabase/migrations/20261216150000_matchday_publication.sql';
const season = '2026/27';

async function setup(db) {
  // Load the real manual RPCs, normalizer, restrictions, backup and undo paths.
  // The mock administrator exists only in this disposable database. The reader
  // runs with an empty auth.uid() and is never inserted into league_admins.
  const email = read('supabase-setup.sql').match(/[a-z0-9.]+@gmail\.com/i)[0];
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema extensions;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text);
    insert into auth.users(email) values ('${email}');
    create function auth.uid() returns uuid language sql as $$
      select id from auth.users where current_setting('tests.admin',true)='on' limit 1 $$;
    create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
    create function extensions.digest(bytea,text) returns bytea language sql as $$select sha256($1)$$;
  `);
  for (const file of ['supabase-setup.sql',
    ...[57,59,65,114,116,124].map(n=>fs.readdirSync(root).find(f=>f.startsWith('SUPABASE-V'+n+'-'))),
    'supabase-v163-negative-balance.sql','supabase-v170-cup-mister-order.sql',
    'supabase/migrations/20261119120000_mister_official_xi.sql',
    'supabase/migrations/20261119170338_official_xi_portraits.sql',
    'supabase/migrations/20261119180500_mister_player_goals.sql',migration]) {
    let sql = read(file);
    if (file.startsWith('SUPABASE-V124')) {
      sql = sql.split('do $$\ndeclare\n  existing_job record;')[0].replace(/^create extension[^;]*;/gm,'')+'\ncommit;';
    }
    await db.exec(sql);
  }
}

function capture(day=17, pending=false) {
  const context = {leagueId:'649733', season, matchday:day, gameweekId:4041+day};
  const playerGoals = {...context, players:{}};
  const rows = participants.map(({name,id})=>{
    const negative = id===19;
    const lineup = negative?[]:'PT DF DF DF DF MC MC MC DL DL DL'.split(' ').map((position,i)=>{
      const empty = id===18 && i===10;
      const player_id = empty?'empty-slot-11':'player-'+id+'-'+i;
      if (!empty && !(pending && i===7)) playerGoals.players[player_id] = i===8?1:0;
      return {slot_number:i+1, player_id, player_name:'Jugador '+player_id, position,
        club_id:empty?'':'club', club_name:empty?'Penalización automática':'Club',
        displayed_points:empty?-4:i===8?10:pending && i===7?0:5,
        is_captain:i===8, captain_multiplier:i===8?2:1};
    });
    return {season,matchday:day,participant_name:name,misterManagerId:ids[id-1],mister_rank:id,
      points:lineup.reduce((sum,p)=>sum+p.displayed_points,0),goals:negative?0:1,
      clean_sheets:negative?0:1,red_cards:id===1?1:0,negative_balance_no_score:negative,
      has_postponed_matches:pending,lineup,published:true};
  });
  const officialXi = pending?null:{...context,players:rows[0].lineup.map((p,i)=>({
    playerId:p.player_id,misterPlayerId:String(1000+i),playerName:p.player_name,position:p.position,points:5+i
  }))};
  return {rows,playerGoals,officialXi};
}

test('automatic Primera publication on the real V124 + V170 schema', async t=>{
  const db = new PGlite();
  t.after(()=>db.close());
  await setup(db);
  const one = async (sql,args=[]) => (await db.query(sql,args)).rows[0];
  const state = day=>one(`select restore_generation as generation, data_revision as counter,
    (select write_revision from private.matchday_write_state where season='2026/27' and matchday=$1) revision
    from private.league_backup_state where state_key='league'`,[day]);
  const publish = async (day,payload,{date='2026-12-20',month=false,year=false,expected}={})=>{
    const s = expected || await state(day);
    return (await one('select private.publish_automatic_matchday($1,$2,$3,$4,$5,$6,$7) receipt',
      [day,JSON.stringify(payload),date,month,year,s.generation,s.revision])).receipt;
  };
  const log = id=>one('select * from public.matchday_change_log where id=$1',[id]);
  const readStats = day=>one(`select count(*) n,sum(s.points) pts,count(distinct mister_rank) ranks,
      bool_or(s.has_postponed_matches) pending,sum(s.red_cards) red,sum(s.clean_sheets) cs,
      sum((select count(*) from jsonb_object_keys(public.player_goals(s)))) goals,
      public.get_published_official_xi('2026/27',$1) xi from public.matchday_stats s
      where s.season='2026/27' and s.matchday=$1 and s.published`,[day]);
  const undo = async (day,id)=>{
    const s=await state(day);
    await db.exec('set tests.admin=on');
    try {
      await one("select public.undo_last_matchday_publication_v124('2026/27',$1,$2,$3,$4)",
        [day,s.generation,s.revision,id]);
    } finally { await db.exec('set tests.admin=off'); }
  };

  await t.test('no client grants, admin impersonation, changes to prior days or cross-league writes',async()=>{
    assert.ok(roster.isRemaining(ids.map(id=>({id}))));
    assert.equal((await one('select private.is_league_admin() ok')).ok,false);
    for (const role of ['anon','authenticated','service_role']) {
      const check = await one(`select has_function_privilege($1,
        'private.publish_automatic_matchday(integer,jsonb,date,boolean,boolean,uuid,uuid)','execute') ok`,[role]);
      assert.equal(check.ok,false);
    }
    await assert.rejects(db.query("select public.publish_matchday_revision('2026/27',17,'[]')"),/Not authorized/);
    for(const day of [null,0,16,39]) await assert.rejects(publish(day,capture()),/matchday_context/);
    await assert.rejects(publish(17,capture(),{date:'2027-01-01',month:true,year:true}),/matchday_context/);
    await assert.rejects(publish(17,capture(17,true),{month:true,year:true}),/premature_award/);
  });

  await t.test('malformed imports, roster mismatches, absent details or wrong sums cannot leak writes',async()=>{
    const initial=await state(17);
    const badCases = [
      p=>p.rows.pop(), p=>p.rows[0].misterManagerId=roster.withdrawal.misterId,
      p=>p.rows[0].participant_name='name mismatch', p=>p.rows[0].mister_rank=2,
      p=>p.rows[0].has_postponed_matches=true, p=>p.rows[0].lineup.pop(),
      p=>p.rows[0].lineup[2].is_captain=true, p=>p.rows[0].points++,
      p=>p.rows[0].goals++, p=>p.rows[0].red_cards=null, p=>p.rows[18].points=1,
      p=>p.rows[17].lineup[10].displayed_points=0,
      p=>p.playerGoals.season='2025/26', p=>p.playerGoals.players.unknown=3,
      p=>delete p.playerGoals.players['player-1-0'],p=>p.playerGoals.players['player-1-1']=-1,
      p=>p.officialXi=null, p=>p.officialXi.players.pop(),p=>p.officialXi.gameweekId++,
      p=>p.officialXi.players[0].misterPlayerId='1001', p=>p.officialXi.leagueId='2'
    ];
    for(const change of badCases) {
      const bad=capture(); change(bad);
      await assert.rejects(publish(17,bad),/matchday_|alineación|capitán|multiplicador/i,String(change));
    }
    assert.deepEqual(await state(17),initial);
    assert.equal(Number((await readStats(17)).n),0);
    assert.equal(Number((await one('select count(*) n from public.matchday_change_log')).n),0);
  });

  await t.test('both manual draft kinds and stale versions stop an otherwise valid packet',async()=>{
    const s=await state(17);
    await assert.rejects(publish(17,capture(),{expected:{...s,generation:null}}),/restore_changed/);
    await db.exec("insert into public.matchday_drafts(season,matchday,participant_name,points) values ('2026/27',17,'Ernesto',99)");
    await assert.rejects(publish(17,capture()),/manual_draft/);
    assert.equal((await one('select points from public.matchday_drafts')).points,99);
    await db.exec("delete from public.matchday_drafts; insert into private.matchday_milestone_drafts(season,matchday) values ('2026/27',17)");
    await assert.rejects(publish(17,capture()),/manual_draft/);
    await db.exec('delete from private.matchday_milestone_drafts');
    assert.deepEqual(await state(17),s);
  });

  await t.test('finalization, individual corrections, rank-aware rollback and provisional read',async()=>{
    const empty=await state(17);
    const start=await publish(17,capture(17,true));
    const first=await readStats(17), initial=await log(start.changeId);
    assert.equal(initial.action,'publish');
    assert.equal(initial.changed_by,null);
    assert.equal(initial.after_milestone.writeRevision,start.writeRevision);
    assert.deepEqual([+first.n,+first.ranks,first.pending,+first.red,+first.cs,+first.goals,first.xi],
      [19,19,true,1,18,179,null]);
    assert.equal((await state(17)).revision,start.writeRevision);
    await assert.rejects(publish(17,capture(),{expected:empty}),/revision_changed/);
    const revised=capture();
    revised.rows[0].mister_rank=2;
    revised.rows[1].mister_rank=1;
    revised.rows[0].goals=0;
    revised.playerGoals.players['player-1-8']=0;
    const end=await publish(17,revised,{month:true,year:true});
    const final=await readStats(17), change=await log(end.changeId);
    assert.deepEqual([+final.n,+final.ranks,final.pending,+final.goals,final.xi.length],[19,19,false,197,11]);
    assert.deepEqual(final.xi[0].participants,['Ernesto']);
    assert.equal(change.action,'correction');
    assert.deepEqual(change.before_snapshot,initial.after_snapshot);
    assert.equal(change.after_milestone.playerGoals['player-1-8'],0);
    assert.equal(change.after_milestone.isYearEnd,true);
    assert.equal(change.after_milestone.isMonthEnd,true);
    assert.equal(+((await state(17)).counter),+empty.counter+2);
    await assert.rejects(publish(17,capture(17,true)),/existing_conflict/);
    await undo(17,end.changeId);
    assert.deepEqual(await readStats(17),first);
    const restored=await one(`select s.mister_rank,public.player_goals(s) goals,m.is_year_end,m.is_month_end
      from public.matchday_stats s join public.matchday_milestones m using(season,matchday)
      where matchday=17 and s.participant_name='Ernesto'`);
    assert.deepEqual([restored.mister_rank,restored.goals['player-1-8'],restored.is_month_end,restored.is_year_end],[1,1,false,false]);
    await undo(17,start.changeId);
    assert.equal(+(await readStats(17)).n,0);
    assert.equal(+(await one('select count(*) n from public.matchday_milestones')).n,0);
  });

  await t.test('admin and automation produce identical public rows, goals, XI and award metadata',async()=>{
    const p=capture(23), day=23, date='2027-02-07', current=await state(day);
    const args=[season,day,JSON.stringify(p.rows),true,date,false,false,current.generation,current.revision];
    await db.exec('set tests.admin=on');
    await one('select public.save_matchday_draft_with_player_goals($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [...args,JSON.stringify(p.playerGoals),JSON.stringify(p.officialXi)]);
    args[8]=(await state(day)).revision;
    await one('select public.publish_matchday_revision_v124($1,$2,$3,$4,$5,$6,$7,$8,$9)',args);
    const expected=await readStats(day);
    const manual=await one('select * from public.matchday_change_log where matchday=23 and not undone');
    await undo(day,manual.id);
    const receipt=await publish(day,p,{date});
    const actual=await log(receipt.changeId);
    assert.deepEqual(await readStats(day),expected);
    assert.deepEqual(actual.after_snapshot,manual.after_snapshot);
    const {source,writeRevision,...details}=actual.after_milestone;
    assert.deepEqual(details,manual.after_milestone);
    assert.equal(source,'automatic-mister-v1');
    assert.equal(writeRevision,receipt.writeRevision);
  });

  await t.test('a late failure rolls back stats, awards, metadata, log and revision as a unit',async()=>{
    const original=await state(18);
    await db.exec(`create function private.test_reject_log() returns trigger language plpgsql as $$
      begin raise exception 'forced log failure'; end; $$;
      create trigger reject_log before insert on public.matchday_change_log for each row execute function private.test_reject_log();`);
    await assert.rejects(publish(18,capture(18),{date:'2027-01-03'}),/forced log failure/);
    assert.deepEqual(await state(18),original);
    assert.equal(+(await readStats(18)).n,0);
    assert.equal(+(await one('select count(*) n from public.matchday_milestones where matchday=18')).n,0);
  });
});
