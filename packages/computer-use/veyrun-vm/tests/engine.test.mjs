import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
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
