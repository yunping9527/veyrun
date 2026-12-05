import {randomUUID} from 'node:crypto';

export const activeTaskStatuses=Object.freeze(['queued','waiting_vm','running','sleeping','retrying','pausing']);
export const hasLibraryOp=op=>['rename','move','archive','restore','delete'].includes(op);
export const hasBulkLibraryOp=op=>['move','archive','restore','delete'].includes(op);
const taskId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const now=()=>new Date().toISOString();
function label(value,limit,name){
  if(typeof value!=='string')throw Error('请输入'+name);
  const title=value.trim().replace(/\s+/g,' ');
  if(!title||Array.from(title).length>limit||/[\x00-\x1f\x7f]/.test(title))throw Error(name+'须为 1–'+limit+' 个字符');
  return title;
}
// Called inside the agent's schema transaction, before any library reads.
export function migrateTaskGroups(db){
  const columns=db.prepare('PRAGMA table_info(task_groups)').all();
  if(columns.some(column=>column.name==='vm_id'))return;
  db.exec(`CREATE TABLE task_groups_by_vm(
    id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, created TEXT NOT NULL,
    vm_id TEXT NOT NULL, UNIQUE(vm_id,name)
  );`);
  if(columns.length){
    const rows=db.prepare(`SELECT DISTINCT g.id,g.name,g.created,coalesce(t.vm_id,'default') AS vm_id
      FROM task_groups g LEFT JOIN tasks t ON t.group_id=g.id
      ORDER BY g.id,vm_id<>'default',vm_id`).all();
    const seen=new Set(),insert=db.prepare('INSERT INTO task_groups_by_vm VALUES (?,?,?,?)');
    const move=db.prepare('UPDATE tasks SET group_id=? WHERE group_id=? AND vm_id=?');
    for(const row of rows){
      const id=seen.has(row.id)?randomUUID():row.id;
      insert.run(id,row.name,row.created,row.vm_id);
      if(id!==row.id)move.run(id,row.id,row.vm_id);
      seen.add(row.id);
    }
    db.exec('DROP TABLE task_groups');
  }
  db.exec('ALTER TABLE task_groups_by_vm RENAME TO task_groups');
}
export class TaskLibrary{
  constructor(agent){this.agent=agent;this.db=agent.db;}
  list(){
    return this.db.prepare(`SELECT t.id,substr(t.goal,1,240) AS goal,t.title,t.group_id,t.archived_at,
        t.mode,t.vm_id,t.status,t.created,t.updated,t.elapsed,t.steps,t.fault_code,substr(t.summary,1,240) AS summary,
        CASE WHEN t.status IN (${activeTaskStatuses.map(s=>"'"+s+"'").join(',')}) OR
          EXISTS(SELECT 1 FROM messages m WHERE m.task=t.id AND m.role='user' AND m.turn>t.turn) THEN 1 ELSE 0 END AS has_pending
      FROM tasks t ORDER BY t.created DESC,t.id DESC`).all();
  }
  groups(){return this.db.prepare('SELECT id,name,created,vm_id FROM task_groups ORDER BY name COLLATE NOCASE,created,id').all();}
  grouping({op,id,name,vmId}){
    const db=this.db;
    const result=this.agent.transaction(()=>{
      const scope=op==='create'?vmId??'default':db.prepare('SELECT vm_id FROM task_groups WHERE id=?').get(id??'')?.vm_id;
      if(!scope||vmId!==undefined&&vmId!==scope)throw Error('找不到当前虚拟机的分组');
      if(op==='create'||op==='rename'){
        const title=label(name,48,'分组名称');
        if(db.prepare('SELECT 1 FROM task_groups WHERE vm_id=? AND name=? AND id<>?').get(scope,title,id??''))throw Error('已有同名分组');
        if(op==='create'){
          id=randomUUID();
          db.prepare('INSERT INTO task_groups(id,name,created,vm_id) VALUES(?,?,?,?)').run(id,title,now(),scope);
        }else if(!db.prepare('UPDATE task_groups SET name=? WHERE id=?').run(title,id).changes)throw Error('找不到分组');
      }else if(op==='delete'){
        if(!db.prepare('DELETE FROM task_groups WHERE id=?').run(id).changes)throw Error('找不到分组');
        db.prepare('UPDATE tasks SET group_id=NULL WHERE group_id=?').run(id);
      }else throw Error('未知分组操作');
      return {id};
    });
    this.agent.emit();
    return result;
  }
  manage(id,input){
    this.#manageAll([id],input);
  }
  manageBatch({ids,op,groupId}){
    if(!hasBulkLibraryOp(op))throw Error('未知批量操作');
    if(!Array.isArray(ids)||!ids.length||ids.length>3000||ids.some(id=>typeof id!=='string'||!taskId.test(id)))throw Error('请选择 1–3000 条有效会话');
    const unique=[...new Set(ids)];
    this.#manageAll(unique,{op,groupId});
    return {count:unique.length};
  }
  #manageAll(ids,{op,title,groupId}){
    const db=this.db;
    this.agent.transaction(()=>{
      const tasks=ids.map(id=>this.agent.get(id));
      if(tasks.some(task=>!task))throw Error('部分会话已不存在，请刷新后再试');
      const vmId=tasks[0].vm_id;
      if(tasks.some(task=>task.vm_id!==vmId))throw Error('请只选择同一台虚拟机上的会话');
      if(op==='move'&&groupId!==null&&(typeof groupId!=='string'||!db.prepare('SELECT 1 FROM task_groups WHERE id=? AND vm_id=?').get(groupId,vmId)))
        throw Error('找不到分组，请选择当前虚拟机的分组');
      if(op==='archive'||op==='delete'){
        const pending=db.prepare("SELECT 1 FROM messages WHERE task=? AND role='user' AND turn>? LIMIT 1");
        for(const task of tasks){
          const busy=this.agent.runFor(task.id)||activeTaskStatuses.includes(task.status);
          if(busy||(task.status!=='cancelled'&&!(op==='archive'&&task.status==='paused')&&pending.get(task.id,task.turn)))
            throw Error('请先暂停或取消执行中的会话，并处理已排队的消息');
        }
      }
      if(op==='delete'){
        for(const [table,key] of [['events','task'],['messages','task'],['task_receipts','task'],['task_context_checkpoints','task'],['tasks','id']]){
          const remove=db.prepare(`DELETE FROM ${table} WHERE ${key}=?`);
          for(const id of ids)remove.run(id);
        }
      }else{
        const [clause,args]=op==='rename'?['title=?',[label(title,120,'会话名称')]]:
          op==='move'?['group_id=?',[groupId]]:op==='archive'?['archived_at=coalesce(archived_at,?)',[now()]]:
          op==='restore'?['archived_at=NULL',[]]:[];
        if(!clause)throw Error('未知会话操作');
        const update=db.prepare(`UPDATE tasks SET ${clause} WHERE id=?`);
        for(const id of ids)update.run(...args,id);
      }
    });
    if(op==='delete'||op==='archive')for(const id of ids)this.agent.photos.delete(id);
    this.agent.emit();
  }
}
