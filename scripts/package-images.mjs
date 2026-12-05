import path from 'node:path';
import {VMPool} from '../lib/vm-pool.mjs';
import {packageImages} from '../lib/image-bundles.mjs';
const root=process.cwd(),dir=path.resolve(process.env.ROBOT_DATA_DIR??'.local/data');
const pool=new VMPool(dir,root,{read:(_key,fallback)=>fallback,write(){}});
const images=[];
for(const [id,kind] of [['default','debian'],['kali','kali']]){
  const {file,manifest}=await pool.need(id).vm.preparedBase({required:true});images.push({kind,file,manifest});
}
console.log(await packageImages(images,path.resolve(process.argv[2]??'dist/images'),{progress:console.log}));
