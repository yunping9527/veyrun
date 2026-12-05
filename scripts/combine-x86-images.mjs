import fs from 'node:fs/promises';
import path from 'node:path';
import {validateBundle} from '../lib/image-bundles.mjs';
const out=path.resolve('dist/images');await fs.mkdir(out,{recursive:true});
const combined={format:'veyrun-images-v1',created:new Date().toISOString(),images:[]};
for(const kind of ['debian','kali']){
 const source=path.resolve('dist/x86-images',kind,'parts');
 const bundle=validateBundle(JSON.parse(await fs.readFile(path.join(source,'veyrun-images.json'),'utf8')));
 for(const image of bundle.images){
  combined.images.push(image);
  for(const part of image.parts)await fs.copyFile(path.join(source,part.filename),path.join(out,part.filename));
 }
}
validateBundle(combined);await fs.writeFile(path.join(out,'veyrun-images.json'),JSON.stringify(combined,null,2)+'\n');
