// Relocate locked Homebrew build inputs; end users never need Homebrew.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sanitizeBuildMetadata} from '../lib/build-metadata.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const prefix=process.env.VEYRUN_BUILD_PREFIX??'/opt/homebrew';
const out=path.join(root,'dist/runtime'),lockFile=path.join(root,'desktop/runtime-lock.json');
const update=process.argv.includes('--update-lock');
const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:8*1024**2}).trim();
const sha=async file=>createHash('sha256').update(await fs.readFile(file)).digest('hex');
const dependencies=file=>run('/usr/bin/otool',['-L',file]).split('\n').slice(1).map(s=>s.trim().split(' (')[0]).filter(Boolean);
const system=p=>p.startsWith('/usr/lib/')||p.startsWith('/System/Library/');
if(process.platform!=='darwin'||process.arch!=='arm64')throw Error('Runtime packaging requires an Apple Silicon Mac');
const executables=[['qemu/bin/qemu-system-aarch64','bin/qemu-system-aarch64'],['qemu/bin/qemu-img','bin/qemu-img'],['openssl@3/bin/openssl','bin/openssl']];
const files=new Map(),names=new Map(),queue=[];
async function add(input,dest){
  const file=await fs.realpath(input);
  if(files.has(file))return;
  dest??='lib/'+path.basename(file);
  if(names.has(dest)&&names.get(dest)!==file)throw Error('Library basename collision: '+dest);
  if(!file.startsWith(path.join(prefix,'Cellar')+'/'))throw Error('Unexpected non-system build input: '+file);
  names.set(dest,file);files.set(file,{source:path.relative(prefix,file),destination:dest,sha256:await sha(file)});queue.push(file);
}
for(const [source,dest] of executables)await add(path.join(prefix,'opt',source),dest);
for(let i=0;i<queue.length;i++)for(const dep of dependencies(queue[i]))if(!system(dep)){
  if(dep.startsWith('@'))throw Error('Unexpected unresolved build input: '+dep);
  await add(dep);
}
const qemu=await fs.realpath(path.join(prefix,'opt/qemu'));
for(const name of ['edk2-aarch64-code.fd','edk2-arm-vars.fd','efi-virtio.rom','vgabios-virtio.bin','edk2-licenses.txt']){
  const file=path.join(qemu,'share/qemu',name);files.set(file,{source:path.relative(prefix,file),destination:'share/qemu/'+name,sha256:await sha(file),data:true});
}
for(const name of await fs.readdir(path.join(qemu,'share/qemu/keymaps'))){
  const file=path.join(qemu,'share/qemu/keymaps',name);
  if((await fs.stat(file)).isFile())files.set(file,{source:path.relative(prefix,file),destination:'share/qemu/keymaps/'+name,sha256:await sha(file),data:true});
}
const packageRoots=[...new Set([...files.values()].map(f=>f.source.split('/').slice(0,3).join('/')))];
for(const pkg of packageRoots){
  const dir=path.join(prefix,pkg);
  for(const entry of await fs.readdir(dir))if(/^(COPYING|COPYRIGHT|LICENSE|AUTHORS|NOTICE)/i.test(entry)){
    const file=path.join(dir,entry);if(!(await fs.stat(file)).isFile())continue;
    files.set(file,{source:path.relative(prefix,file),destination:'licenses/'+pkg.split('/').slice(1).join('-')+'/'+entry,sha256:await sha(file),data:true});
  }
  for(const entry of ['INSTALL_RECEIPT.json','sbom.spdx.json']){
    const file=path.join(dir,entry);if(!await fs.stat(file).catch(()=>null))continue;
    files.set(file,{source:path.relative(prefix,file),destination:'licenses/'+pkg.split('/').slice(1).join('-')+'/'+entry,sha256:await sha(file),data:true});
  }
}
const input={format:1,platform:'darwin',arch:'arm64',minimumMacOS:'26.0.0',qemu:run(path.join(prefix,'opt/qemu/bin/qemu-img'),['--version']).split('\n')[0],openssl:run(path.join(prefix,'opt/openssl@3/bin/openssl'),['version']),files:[...files.values()].sort((a,b)=>a.destination.localeCompare(b.destination))};
if(update)await fs.writeFile(lockFile,JSON.stringify(input,null,2)+'\n');
else{
  const locked=JSON.parse(await fs.readFile(lockFile,'utf8'));
  if(JSON.stringify(input)!==JSON.stringify(locked))throw Error('Runtime inputs differ from desktop/runtime-lock.json. Install the locked build inputs or explicitly refresh and revalidate the runtime lock.');
}
await fs.rm(out,{recursive:true,force:true});await fs.mkdir(out,{recursive:true});
for(const [file,record] of files){const dest=path.join(out,record.destination);await fs.mkdir(path.dirname(dest),{recursive:true});if(record.destination.endsWith('INSTALL_RECEIPT.json')||record.destination.endsWith('sbom.spdx.json')){
  const metadata=sanitizeBuildMetadata(JSON.parse(await fs.readFile(file,'utf8')));
  await fs.writeFile(dest,JSON.stringify(metadata,null,2)+'\n');
}else await fs.copyFile(file,dest);await fs.chmod(dest,record.data?0o644:0o755);}
for(const [file,record] of files){
  if(record.data)continue;
  const dest=path.join(out,record.destination),args=[];
  if(record.destination.startsWith('lib/'))args.push('-id','@loader_path/'+path.basename(dest));
  for(const dep of dependencies(file))if(!system(dep)){
    const target=files.get(await fs.realpath(dep)).destination;
    const relative=path.posix.relative(path.posix.dirname(record.destination),target);
    args.push('-change',dep,'@loader_path/'+relative);
  }
  if(args.length)run('/usr/bin/install_name_tool',[...args,dest]);
  const sign=['--force','--sign','-','--options','runtime','--timestamp=none'];
  if(record.destination.startsWith('bin/'))sign.push('--entitlements',path.join(root,'desktop/entitlements.qemu.plist'));
  run('/usr/bin/codesign',[...sign,dest]);
  for(const dep of dependencies(dest))if(!system(dep)&&!dep.startsWith('@loader_path/'))throw Error('Nonportable dependency: '+dep);
}
await fs.writeFile(path.join(out,'runtime.json'),JSON.stringify({...input,files:await Promise.all(input.files.map(async record=>({path:record.destination,sha256:await sha(path.join(out,record.destination))})))},null,2)+'\n');
console.log('Portable runtime staged: '+out+' ('+files.size+' locked files)');
