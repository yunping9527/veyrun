import path from 'node:path';
import {installImages} from '../lib/image-bundles.mjs';
import {checked} from '../lib/vm.mjs';
import fs from 'node:fs/promises';
import {debianProfile} from '../lib/debian-profile.mjs';
import {kaliProfile} from '../lib/kali-profile.mjs';
if(!process.argv[2])throw Error('Usage: npm run images:install -- /path/to/veyrun-images.json');
const dir=path.resolve(process.env.ROBOT_DATA_DIR??'.local/data');
const img=path.join(process.env.ROBOT_QEMU_DIR??'/opt/homebrew','bin/qemu-img');
const bundle=JSON.parse(await fs.readFile(process.argv[2],'utf8'));
for(const image of bundle.images??[]){
  const profile=await (image.kind==='kali'?kaliProfile:debianProfile)(path.resolve(import.meta.dirname,'..'));
  if(profile.imageVersion!==image.manifest?.imageVersion)throw Error('System image does not match this Veyrun version');
}
await installImages(path.resolve(process.argv[2]),dir,{progress:console.log,verifyDisk:async(file,manifest)=>{
  const info=JSON.parse((await checked(img,['info','--output=json',file])).toString());
  if(info.format!=='qcow2'||info['backing-filename']||info['virtual-size']!==manifest.virtualSize)throw Error('Not a standalone custom image');
  await checked(img,['check','-q',file],{timeout:120000});
}});
console.log('Custom system images installed in '+dir);
