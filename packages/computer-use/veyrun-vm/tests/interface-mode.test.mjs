import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {GuestEngine} from '../runtime/engine.mjs';
import {VM} from '../runtime/lib/vm.mjs';
import {terminalMessage} from '../runtime/lib/operator-terminal.mjs';

test('offline interface selection persists independently of hardware and task checkpoints',async()=>{
  const root=mkdtempSync(path.join(tmpdir(),'vmdsh-mode-'));let engine;
  try{
    engine=new GuestEngine(path.join(root,'data'),path.join(root,'workspaces'));
    await engine.setInterfaceMode('kali','terminal',1000);
    assert.equal(engine.list().find(vm=>vm.id==='kali').interfaceMode,'terminal');
    await engine.close();
    engine=new GuestEngine(path.join(root,'data'),path.join(root,'workspaces'));
    assert.equal(engine.list().find(vm=>vm.id==='kali').interfaceMode,'terminal');
    await assert.rejects(engine.setInterfaceMode('kali','other',1000),/Unknown/);
  }finally{await engine?.close();rmSync(root,{recursive:true,force:true});}
});

test('terminal readiness needs SSH and guest tools but no graphical session or fonts',async()=>{
  const vm=Object.create(VM.prototype);
  Object.assign(vm,{running:true,managed:true,kind:'kali',guestUser:'veyrun',interfaceMode:'terminal',profileInstalled:true,
    appliedInterfaceMode:'terminal',read:()=>true,qmp:async()=>({}),ssh:async()=>({code:0,stdout:Buffer.from('online\ninstalled\n')})});
  vm.debianSnapshot=()=>{throw Error('must not capture a desktop');};
  vm.refreshDebianChineseFonts=()=>{throw Error('must not load fonts');};
  await vm.poll();assert.equal(vm.ready,true);assert.equal(vm.phase,'终端就绪');
});

test('failed live switch restores the previous interface and does not persist success',async()=>{
  const vm=Object.create(VM.prototype),scripts=[],writes=[];
  Object.assign(vm,{running:true,ready:true,interfaceMode:'desktop',
    write:(...args)=>writes.push(args),poll:async()=>{vm.ready=true;},
    ssh:async(_command,options)=>{scripts.push(options.input);return {code:scripts.length===1?1:0,stderr:Buffer.from('service error')};}});
  await assert.rejects(vm.setInterfaceMode('terminal',1000),/Could not switch/);
  assert.equal(vm.interfaceMode,'desktop');assert.deepEqual(writes,[]);
  assert.match(scripts[0],/stop display-manager/);assert.match(scripts[1],/start display-manager/);
  assert.ok(scripts.every(script=>!script.includes('isolate')));
});

test('mode changes wait for active guest commands and desktop operations cannot send images in terminal mode',async()=>{
  const root=mkdtempSync(path.join(tmpdir(),'vmdsh-mode-queue-'));
  const engine=new GuestEngine(path.join(root,'data'),path.join(root,'workspaces'));let release;
  try{
    const vm=engine.pool.need('kali').vm;
    vm.poll=async()=>{};
    let switched=false;vm.setInterfaceMode=async mode=>{switched=true;vm.interfaceMode=mode;};
    const command=engine.serial('kali',()=>new Promise(resolve=>{release=resolve;}));
    const mode=engine.setInterfaceMode('kali','terminal',1000);
    await new Promise(resolve=>setImmediate(resolve));assert.equal(switched,false);
    release();await command;await mode;assert.equal(switched,true);
    engine.ready=async()=>({vm});
    for(const [operation,input] of [['screenshot',{}],['input',{}],['desktop',{}],['browser',{op:'capture'}]]){
      const result=await engine.execute('kali','fixture',operation,input,AbortSignal.timeout(1000),1000);
      assert.equal(result.code,1);assert.equal(result.image,undefined);assert.match(result.text,/Terminal mode/);
    }
    vm.ssh=async()=>({code:0,stdout:Buffer.from('root fixture')});
    assert.equal((await engine.execute('kali','fixture','shell',{command:'id -u'},AbortSignal.timeout(1000),1000)).text,'root fixture');
  }finally{release?.();await engine.close();rmSync(root,{recursive:true,force:true});}
});

test('operator input preserves unicode, control bytes and bounded PTY resizes',()=>{
  assert.deepEqual(JSON.parse(terminalMessage(JSON.stringify({type:'input',data:'你好\u0003\n'}))),{type:'input',data:'你好\u0003\n'});
  assert.deepEqual(JSON.parse(terminalMessage('{"type":"resize","cols":132,"rows":40}')),{type:'resize',cols:132,rows:40});
  for(const value of ['null','{"type":"resize","cols":0,"rows":1}','{"type":"resize","cols":401,"rows":1}',JSON.stringify({type:'input',data:'x'.repeat(65536)})])assert.throws(()=>terminalMessage(value));
});
