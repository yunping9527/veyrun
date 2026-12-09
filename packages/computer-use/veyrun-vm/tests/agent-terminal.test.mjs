import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {AgentTerminals} from '../runtime/lib/agent-terminals.mjs';
import {GuestEngine} from '../runtime/engine.mjs';
import {GuestTerminal} from '../runtime/lib/guest-terminal.mjs';

test('viewers replay and follow the same output without consuming the agent buffer',async()=>{
  const terminals=new AgentTerminals({maxBytes:4096,maxSessions:2});
  const abort=new AbortController();
  terminals.write('vm','one',Buffer.from('before\r\n'));
  const first=terminals.watch('vm','one',abort.signal),second=terminals.watch('vm','one',abort.signal);
  for(const viewer of [first,second]){
    assert.equal(Buffer.from((await viewer.next()).value.data,'base64').toString(),'before\r\n');
    assert.equal((await viewer.next()).value.phase,'live');
  }
  const waiting=first.next();
  terminals.write('vm','one',Buffer.from('你好\r\n'));
  assert.equal(Buffer.from((await waiting).value.data,'base64').toString(),'你好\r\n');
  assert.equal(Buffer.from((await second.next()).value.data,'base64').toString(),'你好\r\n');
  abort.abort();await first.return();await second.return();terminals.close();
});

test('session and VM identities isolate streams and detaching does not close the PTY',async()=>{
  const terminals=new AgentTerminals({maxBytes:4096,maxSessions:2}),abort=new AbortController();
  terminals.write('vm','one',Buffer.from('private-one'));
  terminals.write('other','one',Buffer.from('private-other-vm'));
  const viewer=terminals.watch('vm','two',abort.signal);
  assert.deepEqual((await viewer.next()).value,{kind:'state',phase:'waiting',truncated:false});
  const waiting=viewer.next();abort.abort();assert.equal((await waiting).done,true);
  terminals.write('vm','two',Buffer.from('after-detach'));
  const next=terminals.watch('vm','two',new AbortController().signal);
  assert.equal(Buffer.from((await next.next()).value.data,'base64').toString(),'after-detach');
  await next.return();terminals.close();
});

test('bounded replay reports truncation and a slow viewer must reconnect',async()=>{
  const terminals=new AgentTerminals({maxBytes:8,maxSessions:2}),abort=new AbortController();
  const viewer=terminals.watch('vm','one',abort.signal);
  await viewer.next();
  terminals.write('vm','one',Buffer.from('1234567890123456'));
  await assert.rejects(viewer.next(),/reconnect/iu);
  const replay=terminals.watch('vm','one',abort.signal);
  assert.equal(Buffer.from((await replay.next()).value.data,'base64').toString(),'90123456');
  assert.equal((await replay.next()).value.truncated,true);
  await replay.return();terminals.close();
});

test('evicting a bounded replay disconnects its viewers without rejecting the next Agent operation',async()=>{
  const terminals=new AgentTerminals({maxBytes:4096,maxSessions:1});
  const viewer=terminals.watch('vm','old',new AbortController().signal);await viewer.next();
  const pending=viewer.next();
  terminals.write('vm','new',Buffer.from('new-session'));
  await assert.rejects(pending,error=>error.code==='VM_TERMINAL_STREAM');
  const next=terminals.watch('vm','new',new AbortController().signal);
  assert.equal(Buffer.from((await next.next()).value.data,'base64').toString(),'new-session');
  await next.return();terminals.close();
});

test('actual persistent terminal bytes stay observable between model reads without leaking the handshake marker',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'vmdsh-pty-mirror-')),file=path.join(dir,'ssh-fixture');
  writeFileSync(file,'#!/usr/bin/env node\nprocess.stdout.write("__VEYRUN_TERMINAL_READY__root# ");process.stdin.on("data",bytes=>process.stdout.write(bytes));\n',{mode:0o700});
  let resolve;
  const observed=new Promise(done=>{resolve=done;});let output='';
  const terminal=new GuestTerminal({sshArgs:()=>['-T'],sshExecutable:file},'fixture',bytes=>{output+=bytes.toString();if(output.includes('你好'))resolve();});
  try{
    await terminal.act({op:'start',waitMs:0},AbortSignal.timeout(5000));
    terminal.process.stdin.write('你好\r\n');
    await Promise.race([observed,new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('PTY output was not streamed between reads')),1000);t.unref();})]);
    assert.doesNotMatch(output,/__VEYRUN_TERMINAL_READY__/);
    const result=await terminal.act({op:'read',waitMs:0},AbortSignal.timeout(5000));
    assert.match(result.stdout.toString(),/你好/);
  }finally{terminal.close();rmSync(dir,{recursive:true,force:true});}
});

test('engine mirrors shell bytes before completion and keeps session-bound PTY output live after a read',async()=>{
  const root=mkdtempSync(path.join(tmpdir(),'vmdsh-agent-terminal-'));
  const engine=new GuestEngine(path.join(root,'data'),path.join(root,'workspaces'));
  const abort=new AbortController();let finish,ptyOutput,ptyClosed,first,second;
  try{
    const vm=engine.pool.need('kali').vm;
    engine.ready=async()=>({vm});
    vm.ssh=async(_command,options)=>{options.onOutput(Buffer.from('early\n'),'stdout');await new Promise(resolve=>{finish=resolve;});options.onOutput(Buffer.from('late\n'),'stdout');return {code:0,stdout:Buffer.from('early\nlate\n')};};
    first=engine.watchTerminal('kali','one',abort.signal);await first.next();
    const execution=engine.execute('kali','one','shell',{command:'printf fixture'},abort.signal,1000);
    let output='';
    while(!output.includes('early')){const e=(await first.next()).value;if(e.kind==='output')output+=Buffer.from(e.data,'base64');}
    assert.match(output,/printf fixture/);assert.doesNotMatch(output,/late/);
    finish();assert.equal((await execution).text,'early\nlate\n');
    vm.terminal=async(_input,_owner,_signal,onOutput,onClose)=>{ptyOutput=onOutput;ptyClosed=onClose;onOutput(Buffer.from('pty-start\r\n'));return {code:0,stdout:Buffer.from('model-buffer-intact')};};
    assert.equal((await engine.execute('kali','two','terminal',{op:'start'},abort.signal,1000)).text,'model-buffer-intact');
    second=engine.watchTerminal('kali','two',abort.signal);
    assert.equal(Buffer.from((await second.next()).value.data,'base64').toString(),'pty-start\r\n');
    await second.next();
    const pending=second.next();ptyOutput(Buffer.from('background-still-running\r\n'));
    assert.equal(Buffer.from((await pending).value.data,'base64').toString(),'background-still-running\r\n');
    ptyClosed();assert.equal((await second.next()).value.phase,'closed');
  }finally{finish?.();abort.abort();await first?.return();await second?.return();await engine.close();rmSync(root,{recursive:true,force:true});}
});
