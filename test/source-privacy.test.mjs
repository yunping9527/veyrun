import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {gunzipSync} from 'node:zlib';

test('source downloads use generic owners and exclude macOS personal metadata', {skip:process.platform!=='darwin'}, async () => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'veyrun-source-'));
  const run=promisify(execFile);
  try {
    const files=['package-lock.json','LICENSE','NOTICE','THIRD_PARTY.md','README.md','README.en.md','.gitignore','.gitattributes','server.mjs','start-veyrun.command','electron-builder.yml'];
    const folders=['.github','web','lib','guests','scripts','test','desktop','docs'];
    for(const name of files)await fs.writeFile(path.join(dir,name),'public source\n');
    for(const name of folders)await fs.mkdir(path.join(dir,name));
    await fs.writeFile(path.join(dir,'package.json'),'{"version":"0.0.1"}');
    await run('/usr/bin/xattr',['-w','user.private-build-path','/Users/private-builder/project',path.join(dir,'README.md')]);
    await run(process.execPath,[path.resolve('scripts/package-source.mjs')],{cwd:dir});
    const tar=gunzipSync(await fs.readFile(path.join(dir,'dist/Veyrun-0.0.1-source.tar.gz')));
    let entries=0;
    for(let offset=0;offset+512<=tar.length;) {
      const h=tar.subarray(offset,offset+512);
      if(h.every(byte=>byte===0))break;
      const text=(a,b)=>h.subarray(a,b).toString().replace(/\0.*$/s,'');
      assert.equal(text(108,116).trim(), '000000');
      assert.equal(text(116,124).trim(), '000000');
      assert.equal(text(265,297), 'root');
      assert.equal(text(297,329), 'root');
      const size=parseInt(text(124,136).trim()||'0',8);
      offset+=512+Math.ceil(size/512)*512;entries++;
    }
    assert.ok(entries>=files.length+folders.length);
    assert.ok(!tar.includes(Buffer.from('private-builder')));
    assert.ok(!tar.includes(Buffer.from('SCHILY.xattr')));
    assert.ok(!tar.includes(Buffer.from('LIBARCHIVE.xattr')));
  } finally {await fs.rm(dir,{recursive:true,force:true});}
});
