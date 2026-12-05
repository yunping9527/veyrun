import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {prepareDesktopImages,initializeDesktopDefaults,runtimeEnvironment,verifyRuntime} from '../lib/desktop-setup.mjs';
import {packageImages} from '../lib/image-bundles.mjs';
import {openStore} from '../lib/store.mjs';
const temporary=async fn=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),'veyrun-setup-'));try{await fn(dir);}finally{await fs.rm(dir,{recursive:true,force:true});}};
async function bundleFixture(dir){
 const images=[],versions={debian:'a'.repeat(64),kali:'b'.repeat(64)};
 for(const kind of ['debian','kali']){
  const file=path.join(dir,'veyrun-'+(kind==='debian'?'debian-13':'kali')+'-arm64-'+versions[kind].slice(0,16)+'.qcow2');
  await fs.writeFile(file,'prepared '+kind);
  images.push({kind,file,manifest:{format:'qcow2',imageVersion:versions[kind],virtualSize:32*1024**3}});
 }
 const file=await packageImages(images,path.join(dir,'bundle'),{partBytes:8});return {file,versions};
}
test('离线初始化校验并安装两个镜像，重复启动跳过重装，变化的文件重新校验',()=>temporary(async dir=>{
 const {file,versions}=await bundleFixture(dir),dataDir=path.join(dir,'data');let verified=0;
 const options={versions,verifyDisk:async()=>{verified++;}};
 assert.equal((await prepareDesktopImages(file,dataDir,options)).cached,false);assert.equal(verified,2);
 assert.equal((await prepareDesktopImages(file,dataDir,options)).cached,true);assert.equal(verified,2);
 const marker=JSON.parse(await fs.readFile(path.join(dataDir,'.desktop-images.json'),'utf8'));
 const image=path.join(dataDir,marker.images[0].name);
 await fs.writeFile(image,'corrupt bytes');
 await assert.rejects(prepareDesktopImages(file,dataDir,options),/Existing custom image differs/);
}));
test('首次准备取消清除临时磁盘，重试可恢复完整镜像和损坏的描述文件',()=>temporary(async dir=>{
 const {file,versions}=await bundleFixture(dir),dataDir=path.join(dir,'data'),controller=new AbortController();
 await assert.rejects(prepareDesktopImages(file,dataDir,{versions,signal:controller.signal,progress:value=>{if(value.phase==='debian')controller.abort(Error('canceled'));}}),/canceled/);
 assert.equal((await fs.readdir(dataDir)).some(f=>f.endsWith('.partial')),false);
 await prepareDesktopImages(file,dataDir,{versions});
 const marker=JSON.parse(await fs.readFile(path.join(dataDir,'.desktop-images.json'),'utf8'));
 const manifest=path.join(dataDir,marker.images[0].name+'.json');
 await fs.writeFile(manifest,JSON.stringify({imageVersion:versions.debian,format:'qcow2',virtualSize:1}));
 await prepareDesktopImages(file,dataDir,{versions});
 assert.equal(JSON.parse(await fs.readFile(manifest,'utf8')).virtualSize,32*1024**3);
}));
test('镜像版本错误提前停止，失败后可重试，已有不同内容的镜像不会覆盖',()=>temporary(async dir=>{
 const {file,versions}=await bundleFixture(dir),dataDir=path.join(dir,'data');
 await assert.rejects(prepareDesktopImages(file,dataDir,{versions:{...versions,kali:'c'.repeat(64)}}),/do not match/);
 assert.equal(await fs.stat(dataDir).then(()=>true,()=>false),false);
 let attempts=0;
 await assert.rejects(prepareDesktopImages(file,dataDir,{versions,verifyDisk:async()=>{if(++attempts===2)throw Error('interrupted');}}),/interrupted/);
 assert.equal((await fs.readdir(dataDir)).some(f=>f.endsWith('.partial')),false);
 assert.equal((await prepareDesktopImages(file,dataDir,{versions,verifyDisk:async()=>{}})).cached,false);
}));
test('首次桌面配置创建两台的默认硬件与自动启动，已有数据和自定义配置保留',()=>temporary(async dir=>{
 assert.equal(await initializeDesktopDefaults(dir),true);
 const store=openStore(dir);
 const config=store.read('vmConfig');assert.equal(config.network,true);assert.ok(config.memory>=2048);assert.equal(store.read('autoboot'),true);
 assert.deepEqual(store.read('vm:kali:vmConfig'),config);
 store.write('vmConfig',{custom:true});store.write('modelConfig',{model:'keep-me'});store.db.close();
 assert.equal(await initializeDesktopDefaults(dir),false);
 const after=openStore(dir);assert.deepEqual(after.read('vmConfig'),{custom:true});assert.equal(after.read('modelConfig').model,'keep-me');after.db.close();
}));
test('打包版本固定内置运行组件路径，去除宿主 loader 覆盖，缺失运行库明确失败',()=>temporary(async dir=>{
 const env=runtimeEnvironment('/App Resources',{PATH:'/custom/bin',ROBOT_QEMU_DIR:'/wrong',ROBOT_OPENSSL:'/wrong',DYLD_LIBRARY_PATH:'/wrong',KEEP:'ok'});
 assert.equal(env.ROBOT_QEMU_DIR,'/App Resources/runtime');assert.equal(env.ROBOT_OPENSSL,'/App Resources/runtime/bin/openssl');
 assert.ok(env.PATH.startsWith('/App Resources/runtime/bin:/usr/bin:/bin'));assert.equal(env.DYLD_LIBRARY_PATH,undefined);assert.equal(env.KEEP,'ok');
 await fs.mkdir(path.join(dir,'runtime'));await fs.writeFile(path.join(dir,'runtime/runtime.json'),JSON.stringify({format:1,platform:process.platform,arch:process.arch,files:[]}));
 await assert.rejects(verifyRuntime(dir),/incomplete/);
}));
