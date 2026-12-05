import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {installImages,validateBundle,hashFile} from './image-bundles.mjs';
import {checked} from './vm.mjs';
import {guestImageProfile} from './guest-image-profile.mjs';
import {windows,runtimeTool} from './host-platform.mjs';
import {openStore} from './store.mjs';

export function runtimeEnvironment(resources,environment=process.env,platform=process.platform){
  const win=platform==='win32';
  const runtime=path.join(resources,'runtime');
  const result={...environment,ROBOT_QEMU_DIR:runtime,ROBOT_OPENSSL:path.join(runtime,'bin',win?'openssl.exe':'openssl'),OPENSSL_CONF:win?'NUL':'/dev/null',PATH:[path.join(runtime,'bin'),...(win?[]:['/usr/bin','/bin','/usr/sbin','/sbin']),environment.PATH??''].join(win?';':':')};
  // A user's loader overrides must not change the bundled VM runtime.
  for(const key of Object.keys(result))if(key.startsWith('DYLD_'))delete result[key];
  return result;
}
export async function verifyRuntime(resources,{progress=()=>{}}={}){
  progress({phase:'runtime'});
  const dir=path.join(resources,'runtime'),manifest=JSON.parse(await fs.readFile(path.join(dir,'runtime.json'),'utf8'));
  if(manifest.format!==1||manifest.platform!==process.platform||manifest.arch!==process.arch||!Array.isArray(manifest.files))throw Error('The bundled runtime is incompatible with this computer.');
  const needed=windows?['bin/qemu-system-x86_64.exe','bin/qemu-img.exe','bin/openssl.exe','ssh/ssh.exe','ssh/ssh-keygen.exe','share/qemu/bios-256k.bin']:['bin/qemu-system-aarch64','bin/qemu-img','bin/openssl','share/qemu/edk2-aarch64-code.fd','share/qemu/edk2-arm-vars.fd'];
  if(needed.some(name=>!manifest.files.some(f=>f.path===name)))throw Error('The bundled runtime is incomplete.');
  for(const file of manifest.files){
    if(typeof file.path!=='string'||path.isAbsolute(file.path)||file.path.split('/').some(p=>!p||p==='..')||!/^[a-f0-9]{64}$/.test(file.sha256))throw Error('Invalid bundled runtime manifest.');
    const actual=path.join(dir,file.path),stat=await fs.lstat(actual);
    if(!stat.isFile()||stat.isSymbolicLink()||await hashFile(actual)!==file.sha256)throw Error('The bundled runtime is damaged: '+file.path);
  }
  const env=runtimeEnvironment(resources);
  const qemu=(await checked(path.join(dir,'bin',windows?'qemu-img.exe':'qemu-img'),['--version'],{env})).toString().split('\n')[0].trim();
  const openssl=(await checked(path.join(dir,'bin',windows?'openssl.exe':'openssl'),['version'],{env})).toString().trim();
  if(qemu!==manifest.qemu||openssl!==manifest.openssl)throw Error('The bundled runtime version does not match this app.');
  return manifest;
}
export async function prepareDesktopImages(bundleFile,dataDir,{versions,verifyDisk,progress=()=>{},signal}={}){
  signal?.throwIfAborted();
  const raw=await fs.readFile(bundleFile,'utf8'),bundle=validateBundle(JSON.parse(raw));
  if(bundle.images.length!==2||bundle.images.some(i=>i.manifest.imageVersion!==versions[i.kind]))throw Error('Bundled system images do not match this Veyrun version.');
  await fs.mkdir(dataDir,{recursive:true,mode:0o700});
  const marker=path.join(dataDir,'.desktop-images.json'),bundleHash=createHash('sha256').update(raw).digest('hex');
  const state=await fs.readFile(marker,'utf8').then(JSON.parse).catch(()=>null);
  const fingerprint=async()=>await Promise.all(bundle.images.map(async image=>{
    const file=path.join(dataDir,image.filename),s=await fs.lstat(file),m=JSON.parse(await fs.readFile(file+'.json','utf8'));
    if(!s.isFile()||s.isSymbolicLink()||s.size!==image.bytes||m.imageVersion!==image.manifest.imageVersion||m.virtualSize!==image.manifest.virtualSize||m.format!=='qcow2')throw Error('Image cache changed');
    return {name:image.filename,size:s.size,mtime:s.mtimeMs,ino:s.ino};
  }));
  if(state?.bundleHash===bundleHash){
    const current=await fingerprint().catch(()=>null);
    if(current&&JSON.stringify(current)===JSON.stringify(state.images)){progress({phase:'images-ready',cached:true});return {cached:true};}
  }
  progress({phase:'images',cached:false});
  await installImages(bundleFile,dataDir,{verifyDisk,signal,progress:name=>progress({phase:name.includes('debian')?'debian':'kali'})});
  const tmp=marker+'.partial';
  await fs.writeFile(tmp,JSON.stringify({bundleHash,images:await fingerprint()})+'\n',{mode:0o600});await fs.rename(tmp,marker);
  progress({phase:'images-ready',cached:false});return {cached:false};
}
export async function initializeDesktopDefaults(dataDir){
  const {db,read,write}=openStore(dataDir);
  try{
    if(db.prepare('SELECT COUNT(*) AS n FROM settings').get().n!==0||db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='tasks'").get())return false;
    const memory=Math.max(2048,Math.min(4096,Math.floor((os.totalmem()/1048576-3072)/2/256)*256));
    const config={cpus:Math.min(2,os.availableParallelism()),memory,disk:32,resolution:'1280x800',network:true,awake:true};
    db.exec('BEGIN IMMEDIATE');
    try{write('vmConfig',config);write('vm:kali:vmConfig',config);write('autoboot',true);write('desktopDefaults',1);db.exec('COMMIT');}
    catch(error){db.exec('ROLLBACK');throw error;}
    return true;
  }finally{db.close();}
}
export async function prepareDesktop({root,resources,dataDir,progress=()=>{},signal}){
  await verifyRuntime(resources,{progress});
  const debian=await guestImageProfile(root,'debian'),kali=await guestImageProfile(root,'kali'),img=path.join(resources,'runtime/bin',windows?'qemu-img.exe':'qemu-img');
  const result=await prepareDesktopImages(path.join(resources,'images/veyrun-images.json'),dataDir,{
    versions:{debian:debian.imageVersion,kali:kali.imageVersion},progress,signal,verifyDisk:async(file,manifest)=>{
      progress({phase:'verifying'});
      const env=runtimeEnvironment(resources),info=JSON.parse((await checked(img,['info','--output=json',file],{env,signal})).toString());
      if(info.format!=='qcow2'||info['backing-filename']||info['virtual-size']!==manifest.virtualSize)throw Error('Invalid bundled custom image.');
      await checked(img,['check','-q',file],{env,signal,timeout:120000});
    }
  });
  signal?.throwIfAborted();
  const initialized=await initializeDesktopDefaults(dataDir);
  progress({phase:'ready',...result,initialized});return {...result,initialized};
}
