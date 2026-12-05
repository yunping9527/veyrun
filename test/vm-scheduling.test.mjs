import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openStore} from '../lib/store.mjs';
import {Agent,modelDefaults} from '../lib/agent.mjs';
import {VMPool,imageFormat} from '../lib/vm-pool.mjs';
import {runGuestBrowser} from '../lib/guest-browser.mjs';
import {preparedDebianName} from '../lib/vm.mjs';
import {preparedKaliName} from '../lib/kali-profile.mjs';

const projectRoot=new URL('../',import.meta.url).pathname;
async function templateFixtures(pool){
  for(const kind of ['debian','kali']){
    const profile=await pool.need(kind==='kali'?'kali':'default').vm.profile();
    const file=path.join(pool.dir,(kind==='kali'?preparedKaliName:preparedDebianName)(profile.imageVersion));
    await writeFile(file,'template fixture');
    await writeFile(file+'.json',JSON.stringify({imageVersion:profile.imageVersion,format:'qcow2',virtualSize:(kind==='kali'?32:12)*1024**3,sealed:true}));
  }
}

test('新建、恢复和新一轮消息只检查本会话绑定的虚拟机，旧会话绑定默认虚拟机',t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const flags={config:()=>modelDefaults,state:{owner:()=>''},emit(){}};
  const old=new Agent(db,{},flags);
  old.submit('old','旧会话');old.update('old',{status:'done'});
  db.exec('DROP TRIGGER task_vm_fixed; ALTER TABLE tasks DROP COLUMN vm_id');
  const agent=new Agent(db,{},flags);
  assert.equal(agent.get('old').vm_id,'default');
  agent.submit('first','第一台虚拟机','auto','default');
  agent.submit('second','另一台','chat','b');
  agent.submit('third','已登记的第三台','chat','c');
  assert.throws(()=>agent.followup('old','也开始新一轮'),/这台虚拟机已有会话/);
  assert.equal(agent.messages('old').messages.length,1);
  agent.control('first','pause');
  agent.followup('old','发起新一轮');
  assert.throws(()=>agent.control('first','resume'),/这台虚拟机已有会话/);
  agent.pauseForDesktop('default');
  assert.throws(()=>agent.submit('same','同机','chat','b'),/这台虚拟机已有会话/);
  agent.control('first','resume');
  assert.equal(agent.get('first').vm_id,'default');
  assert.equal(agent.get('second').vm_id,'b');
  assert.throws(()=>agent.update('second',{vm_id:'default'}),/绑定的虚拟机不能更换/);
});

test('绑定到仅观察的桌面：可把截图交给模型，不能派发键鼠、终端或文件动作',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const photo=Buffer.from('image'),inputs=[],actions=['screenshot','click'];
  const vm={managed:false,running:true,desktopSnapshot:async()=>({path:'desktop-screenshots/example.jpg',jpeg:photo,fingerprint:'test'})};
  const agent=new Agent(db,vm,{config:()=>({...modelDefaults,model:'test',vision:true}),key:()=>'',state:{owner:()=>''},emit(){},
    resolveVM:id=>id==='kali'?vm:null,
    requestModel:async(_c,_k,_p,body)=>{
      inputs.push(body.messages);
      const action=actions.shift();
      return {choices:[{message:{content:JSON.stringify(action==='screenshot'?{action}:{action,x:15,y:20})}}]};
    }
  });
  agent.execute=()=>{assert.fail('仅观察的虚拟机不会调用执行器');};
  agent.submit('visual','描述桌面','auto','kali');
  await agent.tick();await agent.tick();
  assert.equal(agent.get('visual').status,'blocked');
  assert.equal(agent.get('visual').vm_id,'kali');
  assert.ok(inputs[1].at(-1).content.some(m=>m.type==='image_url'));
  assert.equal(agent.events('visual').filter(e=>e.kind==='action').length,1);
});

test('应用已连接的会话接受浏览器动作，但不会派发系统工具',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const browser={action:'browser',op:'search',query:'桌面环境',language:'zh'};
  const vm={managed:false,browserBridge:true,browserReady:true,running:true};
  const inputs=[],sent=[];
  const agent=new Agent(db,vm,{config:()=>({...modelDefaults,model:'test'}),key:()=>'',state:{owner:()=>''},emit(){},
    resolveVM:id=>id==='app-test'?vm:null,requestModel:async(_c,_k,_p,body)=>{
      inputs.push(body.messages[0].content);
      return {choices:[{message:{content:JSON.stringify(inputs.length%2?browser:{action:'shell',command:'echo should-not-run'})}}]};
    }
  });
  agent.execute=(action,_signal,_output,target)=>{
    assert.equal(target,vm);
    sent.push(action);
    return {code:0,stdout:Buffer.from('页面标题'),stderr:''};
  };
  for(const mode of ['chat','auto']){
    agent.submit(mode,'用浏览器查资料',mode,'app-test');
    await agent.tick();await agent.tick();
    assert.equal(agent.get(mode).status,'blocked');
    assert.equal(agent.get(mode).vm_id,'app-test');
  }
  assert.ok(inputs.every(s=>s.includes('专用的 Firefox')));
  assert.deepEqual(sent,[{...browser,note:''},{...browser,note:''}]);
  const outside=await runGuestBrowser({}, {op:'open',url:'https://127.0.0.1'});
  assert.equal(outside.code,1);
  const offline=await runGuestBrowser({read:()=>({network:false})}, {op:'search',query:'桌面环境'});
  assert.match(offline.stdout.toString(),/联网已关闭/);
});

test('两个调度中的任务执行各自虚拟机的命令；人工接管只暂停对应会话',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const sent=[], owners=new Set();
  const vm=id=>({ready:true,ssh:async command=>{
    sent.push([id,command]);return {code:0,stdout:Buffer.from(id),stderr:''};
  }});
  const machines=new Map([['default',vm('default')],['b',vm('b')]]);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  let started;
  const bothStarted=new Promise(resolve=>{started=resolve;});
  let requests=0;
  const agent=new Agent(db,machines.get('default'),{
    config:()=>({...modelDefaults,model:'test'}),key:()=>'',emit(){},
    state:{owner:id=>owners.has(id)},resolveVM:id=>machines.get(id),
    requestModel:async(_config,_key,_ep,body)=>{
      if(++requests===2)started();
      await gate;
      const text=body.messages.at(-1).content;
      const command=text.includes('first-site')?'printf first-site':'printf second-site';
      return {choices:[{message:{content:JSON.stringify({action:'shell',command})}}]};
    }
  });
  agent.submit('a','first-site','auto','default');agent.submit('b','second-site','chat','b');
  const running=agent.tick();
  try{
    await Promise.race([bothStarted,new Promise((_,reject)=>setTimeout(()=>reject(Error('调度未并行启动')),1000).unref())]);
    assert.equal(agent.activeId('default'),'a');
    assert.equal(agent.activeId('b'),'b');
    await agent.tick();
    assert.equal(requests,2);
  }finally{release();await running;}
  assert.deepEqual(sent.map(([id,cmd])=>[id,cmd.match(/printf (first|second)-site/)?.[1]]).sort(),[['b','second'],['default','first']]);
  owners.add('b');agent.pauseForDesktop('b');
  assert.equal(agent.get('b').status,'paused');
  assert.equal(agent.get('a').status,'running');
});

test('虚拟机登记持久化，五台上限及已绑定机器保护生效',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'veyrun-vm-pool-')),store=openStore(dir);
  t.after(async()=>{store.db.close();await rm(dir,{recursive:true,force:true});});
  let pool=new VMPool(dir,projectRoot,store);
  assert.deepEqual([...pool.machines.keys()],['default','kali']);
  assert.equal(pool.need('kali').vm.managed,true);
  assert.equal(pool.need('kali').vm.guestUser,'veyrun');
  assert.equal(pool.need('kali').vm.guestHome,'/home/veyrun');
  assert.ok(pool.need('kali').vm.installer);
  await templateFixtures(pool);
  const ids=await Promise.all(['debian','kali','debian'].map((kind,i)=>pool.create('独立实例 '+(i+1),kind)));
  await assert.rejects(pool.create('第六台','kali'),/最多.*5 台/);
  pool=new VMPool(dir,projectRoot,store);
  assert.deepEqual([...pool.machines.keys()].sort(),['default','kali',...ids].sort());
  const item=pool.need(ids[0]);
  assert.equal(item.customImage,true);
  assert.equal(item.vm.customImage,true);
  assert.equal(pool.need(ids[1]).kind,'kali');
  assert.equal(pool.need(ids[1]).vm.managed,true);
  assert.equal(pool.need(ids[1]).vm.guestHome,'/home/veyrun');
  assert.notEqual(pool.need(ids[1]).vm.key,pool.need('kali').vm.key);
  assert.notEqual(item.vm.vncPath,pool.need().vm.vncPath);
  const agent=new Agent(store.db,pool.need().vm,{config:()=>modelDefaults,state:{owner:()=>''},emit(){}});
  assert.throws(()=>pool.remove(pool.need('kali'),agent),/不能删除内置虚拟机/);
  agent.submit('bound','已有会话','chat',item.id);
  assert.throws(()=>pool.remove(item,agent),/还有会话/);
  pool.remove(pool.need(ids[1]),agent);
  assert.ok(await pool.create('替换用的机器','kali'));
  assert.equal(imageFormat('boot.qcow2'),'qcow2');
  assert.throws(()=>imageFormat('../../outside.raw'),/文件名无效/);
});

test('新建只使用可用的定制系统，拒绝未知镜像、缺失模板和重名，并发创建不突破总数',async t=>{
  const dir=await mkdtemp(path.join(tmpdir(),'veyrun-custom-vm-')),store=openStore(dir);
  t.after(async()=>{store.db.close();await rm(dir,{recursive:true,force:true});});
  const pool=new VMPool(dir,projectRoot,store);
  await assert.rejects(pool.create('Ubuntu','ubuntu'),/Debian.*Kali/);
  await assert.rejects(pool.create('未选系统'),/Debian.*Kali/);
  await assert.rejects(pool.create('Debian 测试','debian'),/定制镜像/);
  assert.equal(pool.machines.size,2);
  await templateFixtures(pool);
  const templates=await pool.templates();
  assert.deepEqual(templates.map(x=>[x.kind,x.ready,x.minDisk]),[['debian',true,12],['kali',true,32]]);
  const id=await pool.create('独立 Debian','debian');
  const vm=pool.need(id).vm;
  const image=await vm.debianBase();
  await assert.rejects(pool.create('独立 Debian','kali'),/同名/);
  await rm(image);
  await assert.rejects(vm.debianBase(),/定制镜像/);
  await templateFixtures(pool);
  const pending=await Promise.allSettled(Array.from({length:5},(_,i)=>pool.create('并发 '+i,i%2?'kali':'debian')));
  assert.equal(pending.filter(x=>x.status==='fulfilled').length,2);
  assert.equal(pool.machines.size,5);
  assert.ok(pending.filter(x=>x.status==='rejected').every(x=>/最多.*5 台/.test(x.reason.message)));
});
