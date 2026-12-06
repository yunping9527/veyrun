import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {validateDownload,verifiedFile,assembleParts,imageIdentity} from '../scripts/reuse-macos-resources.mjs';
const sha=value=>createHash('sha256').update(value).digest('hex'),base='https://github.com/example/project/releases/download/v1/';
function fixture(){return {format:1,filename:'Veyrun-test.dmg',assetBase:base,bytes:6,sha256:sha('abcdef'),parts:[{filename:'Veyrun-test.dmg.part01',bytes:3,sha256:sha('abc')},{filename:'Veyrun-test.dmg.part02',bytes:3,sha256:sha('def')}]};}
async function temporary(fn){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'veyrun-release-'));try{await fn(dir);}finally{await fs.rm(dir,{recursive:true,force:true});}}
test('remote resources reject paths, mixed releases, duplicate parts and inconsistent lengths',()=>{
 assert.equal(validateDownload(fixture(),base).bytes,6);
 for(const change of [v=>v.filename='../escape.dmg',v=>v.parts[0].filename='../escape',v=>v.parts[1].filename=v.parts[0].filename,v=>v.bytes++,v=>v.parts[0].bytes=0,v=>v.sha256='bad',v=>v.assetBase+='other/']){
  const value=fixture();change(value);assert.throws(()=>validateDownload(value,base));
 }
 for(const url of ['http://github.com/a/','https://user@github.com/a/','https://github.com/a/?secret=x'])assert.throws(()=>validateDownload(fixture(),url));
});
test('remote parts are verified before assembly; corruption leaves no partial installer',()=>temporary(async dir=>{
 const manifest=fixture();await fs.writeFile(path.join(dir,manifest.parts[0].filename),'abc');await fs.writeFile(path.join(dir,manifest.parts[1].filename),'BAD');
 await assert.rejects(assembleParts(manifest,dir),/Corrupt/);
 assert.equal((await fs.readdir(dir)).some(n=>n.endsWith('.partial')),false);
 await fs.writeFile(path.join(dir,manifest.parts[1].filename),'def');
 const output=await assembleParts(manifest,dir);assert.equal(await fs.readFile(output,'utf8'),'abcdef');
 assert.equal(await verifiedFile(output,manifest),true);
 assert.equal(await assembleParts(manifest,dir),output);
 await fs.unlink(output);await fs.symlink(path.join(dir,manifest.parts[0].filename),output);
 assert.equal(await verifiedFile(output,manifest),false);
}));
test('whole installer digest is checked independently of part digests',()=>temporary(async dir=>{
 const manifest=fixture();for(const [i,value] of ['abc','def'].entries())await fs.writeFile(path.join(dir,manifest.parts[i].filename),value);
 manifest.sha256=sha('wrong');await assert.rejects(assembleParts(manifest,dir),/checksum differs/);
 assert.equal((await fs.readdir(dir)).some(n=>n.endsWith('.partial')),false);
}));

test('image reuse compares exact content and guest profiles while allowing packaging timestamps to differ',()=>{
 const images=['debian','kali'].map((kind,i)=>{const version=String(i+1).repeat(64),filename='veyrun-'+(kind==='debian'?'debian-13':'kali')+'-arm64-'+version.slice(0,16)+'.qcow2';return {kind,filename,bytes:3,sha256:sha(kind),manifest:{format:'qcow2',imageVersion:version,virtualSize:1024,created:'old'},parts:[{filename:filename+'.part01',bytes:3,sha256:sha(kind)}]};});
 const original={format:'veyrun-images-v1',created:'old',images},repacked=structuredClone(original);
 repacked.created='new';for(const image of repacked.images)image.manifest.created='new';repacked.images.reverse();
 assert.equal(imageIdentity(original),imageIdentity(repacked));
 repacked.images[0].sha256=sha('different');assert.notEqual(imageIdentity(original),imageIdentity(repacked));
});
