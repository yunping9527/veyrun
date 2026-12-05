import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

const safeName=name=>typeof name==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,180}$/.test(name)&&!name.includes('..');
const digest=()=>createHash('sha256');
export async function hashFile(file,signal){
  const hash=digest();for await(const chunk of createReadStream(file)){signal?.throwIfAborted();hash.update(chunk);}return hash.digest('hex');
}
export function validateBundle(bundle){
  if(bundle?.format!=='veyrun-images-v1'||!Array.isArray(bundle.images)||!bundle.images.length||bundle.images.length>2)throw Error('Invalid Veyrun image bundle');
  const kinds=new Set();
  for(const image of bundle.images){
    if(!['debian','kali'].includes(image.kind)||kinds.has(image.kind))throw Error('Invalid or duplicate system');
    kinds.add(image.kind);
    const pattern=new RegExp('^veyrun-'+(image.kind==='debian'?'debian-13':'kali')+'-(?:arm64|amd64)-[a-f0-9]{16}\\.qcow2$');
    if(!safeName(image.filename)||!pattern.test(image.filename)||!Number.isSafeInteger(image.bytes)||image.bytes<1||image.bytes>64*1024**3||!/^[a-f0-9]{64}$/.test(image.sha256))throw Error('Invalid image metadata');
    if(image.manifest?.format!=='qcow2'||!/^[a-f0-9]{64}$/.test(image.manifest.imageVersion)||!image.filename.includes(image.manifest.imageVersion.slice(0,16))||!Number.isSafeInteger(image.manifest.virtualSize)||image.manifest.virtualSize<1||image.manifest.virtualSize>512*1024**3)throw Error('Invalid custom image manifest');
    if(!Array.isArray(image.parts)||!image.parts.length||image.parts.length>100||new Set(image.parts.map(p=>p.filename)).size!==image.parts.length)throw Error('Invalid image parts');
    let total=0;
    for(const part of image.parts){
      if(!safeName(part.filename)||!part.filename.startsWith(image.filename)||!Number.isSafeInteger(part.bytes)||part.bytes<1||part.bytes>=2*1024**3||!/^[a-f0-9]{64}$/.test(part.sha256))throw Error('Invalid image part');
      total+=part.bytes;
    }
    if(total!==image.bytes)throw Error('Image parts have an invalid total size');
  }
  return bundle;
}
export async function packageImages(images,output,{partBytes=64*1024**2,progress=()=>{}}={}){
  if(!Number.isSafeInteger(partBytes)||partBytes<1||partBytes>=2*1024**3)throw Error('Invalid part size');
  await fs.mkdir(output,{recursive:true});
  const bundle={format:'veyrun-images-v1',created:new Date().toISOString(),images:[]},created=[];
  try{
    for(const {kind,file,manifest} of images){
      const bytes=(await fs.stat(file)).size,filename=path.basename(file),full=digest(),parts=[];
      const source=await fs.open(file,'r');
      try{
        let offset=0,index=0;
        while(offset<bytes){
          const count=Math.min(partBytes,bytes-offset),name=filename+(bytes>partBytes?'.part'+String(++index).padStart(2,'0'):''),dest=path.join(output,name);
          const target=await fs.open(dest,'wx',0o644);created.push(dest);
          const hash=digest(),buffer=Buffer.alloc(4*1024**2);let copied=0;
          try{
            while(copied<count){
              const {bytesRead}=await source.read(buffer,0,Math.min(buffer.length,count-copied),offset+copied);
              if(!bytesRead)throw Error('Image changed during packaging');
              const chunk=buffer.subarray(0,bytesRead);hash.update(chunk);full.update(chunk);
              let written=0;while(written<chunk.length)written+=(await target.write(chunk,written,chunk.length-written)).bytesWritten;
              copied+=bytesRead;
            }
          }finally{await target.close();}
          parts.push({filename:name,bytes:count,sha256:hash.digest('hex')});offset+=count;progress(name);
        }
      }finally{await source.close();}
      bundle.images.push({kind,filename,bytes,sha256:full.digest('hex'),manifest,parts});
    }
    validateBundle(bundle);
    const file=path.join(output,'veyrun-images.json');await fs.writeFile(file,JSON.stringify(bundle,null,2)+'\n',{flag:'wx'});
    return file;
  }catch(error){await Promise.all(created.map(file=>fs.rm(file,{force:true})));throw error;}
}
export async function installImages(bundleFile,dataDir,{verifyDisk,progress=()=>{},signal}={}){
  signal?.throwIfAborted();
  const bundle=validateBundle(JSON.parse(await fs.readFile(bundleFile,'utf8'))),source=path.dirname(path.resolve(bundleFile));
  await fs.mkdir(dataDir,{recursive:true,mode:0o700});
  const installed=[];
  for(const image of bundle.images){
    signal?.throwIfAborted();
    const dest=path.join(dataDir,image.filename);
    if(await fs.stat(dest).catch(()=>null)){
      if(await hashFile(dest,signal)!==image.sha256)throw Error('Existing custom image differs; it was not replaced: '+image.filename);
      const manifest=JSON.parse(await fs.readFile(dest+'.json','utf8').catch(()=>'null'));
      if(JSON.stringify(manifest)!==JSON.stringify(image.manifest))await fs.writeFile(dest+'.json',JSON.stringify(image.manifest,null,2)+'\n');
      installed.push(dest);continue;
    }
    const space=await fs.statfs(dataDir,{bigint:true});
    if(space.bavail*space.bsize<BigInt(image.bytes)+1024n**3n)throw Error('Not enough disk space to install system image');
    const partial=dest+'.'+randomUUID()+'.partial',target=await fs.open(partial,'wx',0o600),hash=digest();
    try{
      for(const part of image.parts){
        const file=path.join(source,part.filename),stat=await fs.lstat(file);
        if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==part.bytes)throw Error('Missing or invalid image part: '+part.filename);
        const partHash=digest();let bytes=0;
        for await(const chunk of createReadStream(file)){
          signal?.throwIfAborted();
          bytes+=chunk.length;if(bytes>part.bytes)throw Error('Image part size changed');hash.update(chunk);partHash.update(chunk);
          let n=0;while(n<chunk.length)n+=(await target.write(chunk,n,chunk.length-n)).bytesWritten;
        }
        if(bytes!==part.bytes||partHash.digest('hex')!==part.sha256)throw Error('Image part checksum failed: '+part.filename);
        progress(part.filename);
      }
      if(hash.digest('hex')!==image.sha256)throw Error('Image checksum failed');
      await target.sync();await target.close();
      if(verifyDisk)await verifyDisk(partial,image.manifest);
      signal?.throwIfAborted();
      // link() fails if another installation already published this filename.
      await fs.link(partial,dest);
      await fs.writeFile(dest+'.json',JSON.stringify(image.manifest,null,2)+'\n',{flag:'wx',mode:0o600});
      installed.push(dest);
    }finally{await target.close().catch(()=>{});await fs.rm(partial,{force:true});}
  }
  return installed;
}
