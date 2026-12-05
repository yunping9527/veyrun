import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {packageDesktopDownload} from '../scripts/package-desktop-download.mjs';

test('desktop release parts reconstruct the original installer and carry matching checksums',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'veyrun-download-'));
  try{
    const source=Buffer.from('A synthetic installer with enough bytes for several parts.');
    const input=path.join(dir,'Veyrun-test.dmg'),out=path.join(dir,'parts');
    await fs.writeFile(input,source);
    const result=await packageDesktopDownload(input,out,{partBytes:13});
    assert.equal(result.bytes,source.length);assert.equal(result.sha256,createHash('sha256').update(source).digest('hex'));
    const parts=await Promise.all(result.parts.map(p=>fs.readFile(path.join(out,p.filename))));
    assert.deepEqual(Buffer.concat(parts),source);
    for(let i=0;i<parts.length;i++){
      assert.ok(parts[i].length<=13);assert.equal(parts[i].length,result.parts[i].bytes);
      assert.equal(createHash('sha256').update(parts[i]).digest('hex'),result.parts[i].sha256);
    }
    assert.equal((await fs.stat(path.join(out,result.command))).mode&0o111,0o111);
    if(process.platform==='darwin'){
      const restore=()=>spawnSync('/bin/zsh',[path.join(out,result.command),'--no-open'],{encoding:'utf8'});
      assert.equal(restore().status,0);assert.deepEqual(await fs.readFile(path.join(out,result.filename)),source);
      assert.equal(restore().status,0,'An already verified installer can be reused');
      await fs.writeFile(path.join(out,result.filename),'unrelated existing file');
      assert.notEqual(restore().status,0);assert.equal(await fs.readFile(path.join(out,result.filename),'utf8'),'unrelated existing file');
      await fs.rm(path.join(out,result.filename));await fs.appendFile(path.join(out,result.parts[0].filename),'corruption');
      assert.notEqual(restore().status,0);await assert.rejects(fs.stat(path.join(out,result.filename)),{code:'ENOENT'});
    }
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('desktop release packaging refuses invalid names, oversized parts and existing part files',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'veyrun-download-'));
  try{
    const input=path.join(dir,'Veyrun-test.dmg'),out=path.join(dir,'parts');await fs.writeFile(input,'installer');
    await assert.rejects(packageDesktopDownload(input,out,{partBytes:2*1024**3}),/part size/);
    await assert.rejects(packageDesktopDownload(path.join(dir,"bad';.dmg"),out),/portable filename/);
    await packageDesktopDownload(input,out,{partBytes:4});
    await assert.rejects(packageDesktopDownload(input,out,{partBytes:4}),/EEXIST/);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
