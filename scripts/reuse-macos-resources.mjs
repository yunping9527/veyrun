// Reuse immutable, checksum-pinned resources on disposable remote macOS runners.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {hashFile,validateBundle} from '../lib/image-bundles.mjs';
const exec=promisify(execFile),digest=/^[a-f0-9]{64}$/;

export function validateDownload(value,base){
  const url=new URL(base);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('/'))throw Error('Unsafe resource URL');
  if(value?.format!==1||!/^Veyrun-[A-Za-z0-9._-]+\.dmg$/.test(value.filename)||!digest.test(value.sha256)||!Number.isSafeInteger(value.bytes)||value.bytes<1||!Array.isArray(value.parts)||!value.parts.length||value.parts.length>999)throw Error('Invalid resource manifest');
  if(value.assetBase!==base)throw Error('Resource URL does not match pinned release');
  let total=0;
  for(const [i,part] of value.parts.entries()){
    if(part.filename!==value.filename+'.part'+String(i+1).padStart(2,'0')||!Number.isSafeInteger(part.bytes)||part.bytes<1||part.bytes>=2*1024**3||!digest.test(part.sha256))throw Error('Invalid resource part');
    total+=part.bytes;
  }
  if(total!==value.bytes)throw Error('Resource lengths do not match');
  return value;
}
export function imageIdentity(value){
  const bundle=validateBundle(value);
  if(bundle.images.length!==2)throw Error('Both custom images are required');
  return JSON.stringify(bundle.images.map(image=>({kind:image.kind,filename:image.filename,bytes:image.bytes,sha256:image.sha256,imageVersion:image.manifest.imageVersion,format:image.manifest.format,virtualSize:image.manifest.virtualSize})).sort((a,b)=>a.kind.localeCompare(b.kind)));
}
export async function verifiedFile(file,entry){
  const stat=await fs.lstat(file).catch(()=>null);
  return Boolean(stat?.isFile()&&!stat.isSymbolicLink()&&stat.size===entry.bytes&&await hashFile(file)===entry.sha256);
}
export async function assembleParts(manifest,dir){
  const output=path.join(dir,manifest.filename),pending=output+'.partial';
  if(await verifiedFile(output,manifest))return output;
  const handle=await fs.open(pending,'wx');
  try{
    for(const part of manifest.parts){
      const file=path.join(dir,part.filename);
      if(!await verifiedFile(file,part))throw Error('Corrupt resource part: '+part.filename);
      for await(const chunk of createReadStream(file)){
        let offset=0;
        while(offset<chunk.length){const {bytesWritten}=await handle.write(chunk,offset,chunk.length-offset);if(!bytesWritten)throw Error('Short resource write');offset+=bytesWritten;}
      }
    }
    await handle.close();
    if(!await verifiedFile(pending,manifest))throw Error('Assembled resource checksum differs');
    await fs.rename(pending,output);return output;
  }catch(error){await handle.close().catch(()=>{});await fs.rm(pending,{force:true});throw error;}
}
async function download(url,file,entry){
  if(await verifiedFile(file,entry))return;
  const pending=file+'.download';await fs.rm(pending,{force:true});
  try{
    await exec('/usr/bin/curl',['--fail','--location','--silent','--show-error','--retry','4','--connect-timeout','20','--max-time','240','--output',pending,url],{timeout:300000});
    if(!await verifiedFile(pending,entry))throw Error('Download checksum differs: '+path.basename(file));
    await fs.rename(pending,file);
  }finally{await fs.rm(pending,{force:true});}
}
async function main(){
  if(!process.env.CI||process.platform!=='darwin'||process.arch!=='arm64')throw Error('Resource bootstrap runs only on remote macOS ARM64 CI');
  const root=path.resolve(import.meta.dirname,'..'),config=JSON.parse(await fs.readFile(path.join(root,'desktop/macos-bootstrap.json'),'utf8'));
  const dir=path.join(root,'.local/macos-bootstrap');await fs.mkdir(dir,{recursive:true});
  const file=path.join(dir,'desktop-download.json');
  await exec('/usr/bin/curl',['--fail','--location','--silent','--show-error','--retry','4','--max-time','120','--output',file,config.assetBase+'desktop-download.json'],{timeout:150000});
  if(await hashFile(file)!==config.manifestSha256)throw Error('Pinned resource manifest checksum differs');
  const manifest=validateDownload(JSON.parse(await fs.readFile(file,'utf8')),config.assetBase);
  if(manifest.sha256!==config.installerSha256)throw Error('Pinned installer checksum differs');
  let next=0,complete=0;
  await Promise.all(Array.from({length:4},async()=>{
    while(next<manifest.parts.length){const part=manifest.parts[next++];await download(config.assetBase+part.filename,path.join(dir,part.filename),part);console.log('Verified resource part',++complete,'/',manifest.parts.length);}
  }));
  const dmg=await assembleParts(manifest,dir);
  // Free download parts before extracting; keep only one complete DMG temporarily.
  for(const part of manifest.parts)await fs.unlink(path.join(dir,part.filename));
  const mount=path.join(dir,'mount');await fs.mkdir(mount,{recursive:true});
  await exec('/usr/bin/hdiutil',['attach',dmg,'-mountpoint',mount,'-nobrowse','-readonly','-noverify'],{timeout:120000});
  try{
    const resources=path.join(mount,'Veyrun.app/Contents/Resources');
    const publicImages=path.join(dir,'veyrun-images.json');
    await exec('/usr/bin/curl',['--fail','--location','--silent','--show-error','--retry','4','--max-time','120','--output',publicImages,config.assetBase+'veyrun-images.json'],{timeout:150000});
    if(await hashFile(publicImages)!==config.imageManifestSha256)throw Error('Pinned public image manifest checksum differs');
    const embedded=path.join(resources,'images/veyrun-images.json');
    // Bundling timestamps and part boundaries may differ; image content and profile must be identical.
    console.log('Embedded image manifest SHA-256:',await hashFile(embedded));
    if(imageIdentity(JSON.parse(await fs.readFile(embedded,'utf8')))!==imageIdentity(JSON.parse(await fs.readFile(publicImages,'utf8'))))throw Error('Embedded images differ from pinned public image content');
    console.log('Both embedded image hashes, lengths and guest profiles match the pinned public release');
    for(const name of ['runtime','images']){
      const dest=path.join(root,'dist',name);
      if(await fs.lstat(dest).catch(()=>null))throw Error('Refusing to overwrite resource directory: '+name);
      await fs.cp(path.join(resources,name),dest,{recursive:true,dereference:false,errorOnExist:true,force:false});
    }
  }finally{await exec('/usr/bin/hdiutil',['detach',mount],{timeout:120000});}
  await fs.rm(dir,{recursive:true,force:true});
  console.log('Reused pinned runtime and images from',config.release,'; current profiles must pass resource verification next');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
