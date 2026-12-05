import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Agent} from '../lib/agent.mjs';
const start=db=>new Agent(db,{ready:true},{config:()=>({model:'stub'}),state:{owner:()=>''},emit(){}});

test('旧会话保留目标，分组、改名和归档跨重启保留，删除移除所有关联历史',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'veyrun-library-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'tasks.sqlite');let db=new DatabaseSync(file);
  db.exec(`CREATE TABLE tasks(id TEXT PRIMARY KEY,goal TEXT,status TEXT,created TEXT,updated TEXT,elapsed INTEGER,steps INTEGER,summary TEXT,memo TEXT,extra TEXT);
    INSERT INTO tasks VALUES('old','原始目标','done','2026-01-01','2026-01-01',0,2,'旧回复','','');`);
  let agent=start(db);
  const {id}=agent.library.grouping({op:'create',name:'需要保留'});
  agent.library.manage('old',{op:'rename',title:'自定义标题'});
  agent.library.manage('old',{op:'move',groupId:id});
  agent.library.manage('old',{op:'archive'});
  assert.equal(agent.get('old').goal,'原始目标');
  assert.equal(agent.messages('old').messages[1].text,'旧回复');
  assert.throws(()=>agent.followup('old','不可执行'),/先恢复/);
  db.close();
  db=new DatabaseSync(file);agent=start(db);
  const [old]=agent.list();
  assert.equal(old.title,'自定义标题');assert.equal(old.group_id,id);assert.ok(old.archived_at);
  agent.library.manage('old',{op:'restore'});
  assert.equal(agent.get('old').archived_at,null);
  agent.library.grouping({op:'rename',id,name:'已经验证'});
  assert.equal(agent.library.groups()[0].name,'已经验证');
  agent.library.grouping({op:'delete',id});
  assert.equal(agent.get('old').group_id,null);
  agent.event('old','system','旧事件');
  for(let i=0;i<12;i++){
    const rec=agent.context.plan(agent.get('old'),{action:'screenshot'});
    agent.context.transition('old',rec,'planned','ok',{detail:'工具记录'});
  }
  agent.context.compact('old');
  agent.library.manage('old',{op:'delete'});
  assert.equal(agent.get('old'),undefined);
  for(const table of ['messages','events','task_receipts','task_context_checkpoints'])
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE task='old'`).get().n,0);
  db.close();
});

test('不可归档或删除待执行的会话；归档暂停的任务后不会处理排队消息',async ()=>{
  const db=new DatabaseSync(':memory:'),agent=start(db);
  agent.submit('chat','任务');
  assert.throws(()=>agent.library.manage('chat',{op:'archive'}),/先暂停/);
  agent.update('chat',{status:'done'});agent.followup('chat','下一步');
  assert.throws(()=>agent.library.manage('chat',{op:'delete'}),/排队/);
  assert.equal(agent.list()[0].has_pending,1);
  agent.update('chat',{status:'paused'});
  agent.library.manage('chat',{op:'archive'});
  assert.throws(()=>agent.control('chat','resume'),/先恢复/);
  await agent.tick();assert.equal(agent.get('chat').status,'paused');
  agent.library.manage('chat',{op:'restore'});
  agent.control('chat','cancel');
  agent.library.manage('chat',{op:'delete'});
  assert.deepEqual(agent.list(),[]);
  db.close();
});

test('批量归档和删除遇到执行中或不存在的会话时不改动任何项',()=>{
  const db=new DatabaseSync(':memory:'),agent=start(db);
  const [first,second,running]=Array.from({length:3},()=>randomUUID());
  for(const id of [first,second]){
    agent.submit(id,'批量处理示例');
    agent.update(id,{status:'done'});
  }
  agent.submit(running,'执行中的会话');
  assert.throws(()=>agent.library.manageBatch({op:'archive',ids:[first,running]}),/暂停/);
  assert.equal(agent.get(first).archived_at,null);
  assert.throws(()=>agent.library.manageBatch({op:'delete',ids:[first,randomUUID()]}),/已不存在/);
  assert.ok(agent.get(first));

  const g=agent.library.grouping({op:'create',name:'批量分组'}).id;
  const ids=[first,second];
  assert.deepEqual(agent.library.manageBatch({op:'move',ids:[first,...ids],groupId:g}),{count:2});
  assert.throws(()=>agent.library.manageBatch({op:'move',ids,groupId:randomUUID()}),/找不到分组/);
  assert.ok(ids.every(id=>agent.get(id).group_id===g));
  agent.library.manageBatch({op:'archive',ids});
  assert.ok(agent.get(first).archived_at);
  assert.equal(agent.get(first).archived_at,agent.get(second).archived_at);
  agent.library.manageBatch({op:'restore',ids});
  assert.ok(ids.every(id=>agent.get(id).archived_at===null));
  agent.library.manageBatch({op:'delete',ids});
  assert.ok(ids.every(id=>!agent.get(id)&&agent.events(id).length===0&&agent.messages(id).messages.length===0));
  assert.equal(agent.get(running).status,'queued');
  db.close();
});

test('旧共享分组迁移到各自虚拟机，并拒绝跨虚拟机移动或批量操作',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    let agent=start(db);
    const [debian,kali]=[randomUUID(),randomUUID()];
    agent.submit(debian,'Debian 会话','chat','default');
    agent.update(debian,{status:'done'});
    agent.submit(kali,'Kali 会话','auto','kali');
    agent.update(kali,{status:'done'});
    db.exec(`DROP TABLE task_groups;
      CREATE TABLE task_groups(id TEXT PRIMARY KEY,name TEXT NOT NULL COLLATE NOCASE UNIQUE,created TEXT NOT NULL);
      INSERT INTO task_groups VALUES('shared','工作','2026-01-01'),('empty','空分组','2026-01-01');
      UPDATE tasks SET group_id='shared';`);
    agent.library.manage(kali,{op:'archive'});
    agent=start(db);
    const groups=agent.library.groups();
    const byVM=id=>groups.find(g=>g.vm_id===id&&g.name==='工作');
    assert.equal(byVM('default').id,'shared');
    assert.equal(agent.get(debian).group_id,byVM('default').id);
    assert.equal(agent.get(kali).group_id,byVM('kali').id);
    assert.ok(agent.get(kali).archived_at);
    assert.ok(groups.some(g=>g.id==='empty'&&g.vm_id==='default'));
    assert.throws(()=>agent.library.manage(kali,{op:'move',groupId:byVM('default').id}),/当前虚拟机/);
    assert.throws(()=>agent.library.manageBatch({ids:[debian,kali],op:'archive'}),/同一台虚拟机/);
    assert.equal(agent.get(debian).archived_at,null);
    assert.throws(()=>agent.library.grouping({op:'rename',id:byVM('kali').id,vmId:'default',name:'跨机器'}),/当前虚拟机/);
    assert.throws(()=>agent.library.grouping({op:'create',vmId:'kali',name:'工作'}),/同名/);
    assert.ok(agent.library.grouping({op:'create',vmId:'kali',name:'空分组'}).id);
  }finally{db.close();}
});
