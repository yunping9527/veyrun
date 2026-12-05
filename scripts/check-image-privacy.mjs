// Scan decoded disk bytes, including deleted blocks, before distributing an image.
import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {checked} from '../lib/vm.mjs';

const files=process.argv.slice(2);
if(!files.length)throw Error('Usage: node scripts/check-image-privacy.mjs image.qcow2 [...]');
const markers=[os.userInfo().username,os.homedir(),os.hostname()]
  .filter(value=>value.length>=6).map(value=>Buffer.from(value));
if(!markers.length)throw Error('No usable build-machine privacy markers');
const overlap=Math.max(...markers.map(marker=>marker.length))-1;
const qemu=path.join(process.env.ROBOT_QEMU_DIR??'/opt/homebrew','bin/qemu-img');
for(const file of files){
  const folder=await fs.mkdtemp(path.join(os.tmpdir(),'veyrun-privacy-'));
  try{
    const raw=path.join(folder,'disk.raw');
    await checked(qemu,['convert','-O','raw',path.resolve(file),raw],{timeout:600000});
    let carry=Buffer.alloc(0),bytes=0,found=false;
    for await(const chunk of createReadStream(raw,{highWaterMark:4*1024**2})){
      const buffer=Buffer.concat([carry,chunk]);bytes+=chunk.length;
      if(markers.some(marker=>buffer.includes(marker))){found=true;break;}
      carry=buffer.subarray(Math.max(0,buffer.length-overlap));
    }
    if(found)throw Error('Build-machine identity found in decoded image: '+path.basename(file));
    console.log(JSON.stringify({image:path.basename(file),decodedBytes:bytes,buildIdentityFound:false}));
  }finally{await fs.rm(folder,{recursive:true,force:true});}
}
