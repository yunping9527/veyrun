import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';
import {GuestEngine} from '../runtime/engine.mjs';

test('one backend owns guest data; VM bindings and checkpoints survive reopening', async()=>{
  const root=realpathSync(mkdtempSync(path.join(tmpdir(),'veyrun-engine-')));
  const data=path.join(root,'data'),workspaces=path.join(root,'workspaces');
  let engine;
  try {
    engine=new GuestEngine(data,workspaces);
    await engine.initialize({async create(marker){return {id:'vm-'+path.basename(marker)};}});
    assert.equal(engine.bound(path.join(workspaces,'kali')),'kali');
    assert.throws(()=>engine.bound('/tmp/host-project'),/Host folders/);
    assert.throws(()=>new GuestEngine(data,workspaces),/another Veyrun backend/);
    engine.checkpoint('active',{phase:'running',detail:'Inspect guest before retrying',recent:[],noProgress:0,continuations:0});
    engine.checkpoint('user-stopped',{phase:'stopped',detail:'Stopped',recent:[],noProgress:0,continuations:0});
    await engine.close();engine=undefined;
    engine=new GuestEngine(data,workspaces);
    assert.deepEqual(engine.pending(),['active']);
    assert.equal(engine.state('active').detail,'Inspect guest before retrying');
    assert.equal(engine.state('user-stopped').phase,'stopped');
  }finally{if(engine)await engine.close();rmSync(root,{recursive:true,force:true});}
});

test('guest actions serialize and a failed action does not poison subsequent commands', async()=>{
  const root=mkdtempSync(path.join(tmpdir(),'veyrun-queue-'));
  const engine=new GuestEngine(path.join(root,'data'),path.join(root,'workspaces'));
  try {
    const events=[];let release;
    const first=engine.serial('kali',async()=>{events.push('first');await new Promise(resolve=>{release=resolve;});events.push('first-end');});
    const second=engine.serial('kali',async()=>{events.push('second');throw Error('guest failure');});
    const failed=assert.rejects(second,/guest failure/);
    const third=engine.serial('kali',async()=>{events.push('third');return 'ok';});
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(events,['first']);release();
    await first;await failed;assert.equal(await third,'ok');
    assert.deepEqual(events,['first','first-end','second','third']);
  }finally{await engine.close();rmSync(root,{recursive:true,force:true});}
});


test('live desktop bypasses a busy guest command queue and closes its socket on cancellation', async()=>{
  const root=mkdtempSync(path.join(tmpdir(),'veyrun-desktop-'));
  const engine=new GuestEngine(path.join(root,'data'),path.join(root,'workspaces'));
  const server=net.createServer(socket=>socket.write('RFB 003.008\n'));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  let release,stream,peer;
  try {
    engine.pool.need=()=>({vm:{running:true,vncEndpoint:{host:'127.0.0.1',port:server.address().port}}});
    const busy=engine.serial('kali',()=>new Promise(resolve=>{release=resolve;}));
    await new Promise(resolve=>setImmediate(resolve));
    const controller=new AbortController(),uplink=new AbortController();
    async function* input(){await new Promise(resolve=>uplink.signal.addEventListener('abort',resolve,{once:true}));}
    const connected=once(server,'connection');
    stream=engine.desktop('kali',input(),controller.signal)[Symbol.asyncIterator]();
    const frame=await stream.next();
    [peer]=await connected;
    assert.equal(Buffer.from(frame.value,'base64').toString(),'RFB 003.008\n');
    assert.equal(frame.done,false);
    release();await busy;release=undefined;
    const closed=once(peer,'close');
    controller.abort();uplink.abort();
    await stream.return();await closed;
    assert.equal(peer.destroyed,true);
  }finally{
    release?.();await stream?.return();peer?.destroy();server.close();
    await engine.close();rmSync(root,{recursive:true,force:true});
  }
});


test('operator text input remains ordered without waiting for an Agent shell command', async()=>{
  const root=mkdtempSync(path.join(tmpdir(),'veyrun-operator-'));
  const engine=new GuestEngine(path.join(root,'data'),path.join(root,'workspaces'));
  let release;
  try {
    const busy=engine.serial('kali',()=>new Promise(resolve=>{release=resolve;}));
    await new Promise(resolve=>setImmediate(resolve));
    const seen=[];
    engine.ready=async()=>({vm:{async desktopInput(action){seen.push(action.text);return {code:0,stdout:Buffer.from('ok')};}}});
    const signal=AbortSignal.timeout(1000);
    const results=await Promise.all([engine.input('kali',{action:'type',text:'one'},signal),engine.input('kali',{action:'type',text:'two'},signal)]);
    assert.deepEqual(seen,['one','two']);assert.equal(results[1].code,0);
    release();await busy;release=undefined;
  }finally{release?.();await engine.close();rmSync(root,{recursive:true,force:true});}
});
