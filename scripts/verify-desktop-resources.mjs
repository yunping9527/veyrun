import fs from 'node:fs/promises';
import path from 'node:path';
import {validateBundle,hashFile} from '../lib/image-bundles.mjs';
import {debianProfile} from '../lib/debian-profile.mjs';
import {kaliProfile} from '../lib/kali-profile.mjs';
import {verifyRuntime} from '../lib/desktop-setup.mjs';
const root=path.resolve(import.meta.dirname,'..'),resources=path.join(root,'dist');
const bundle=validateBundle(JSON.parse(await fs.readFile(path.join(resources,'images/veyrun-images.json'),'utf8')));
const versions={debian:(await debianProfile(root)).imageVersion,kali:(await kaliProfile(root)).imageVersion};
if(bundle.images.length!==2||bundle.images.some(image=>image.manifest.imageVersion!==versions[image.kind]))throw Error('Prepare both matching custom images with npm run images:package before building the offline desktop app.');
await verifyRuntime(resources);
for(const image of bundle.images)for(const part of image.parts){
 const file=path.join(resources,'images',part.filename),s=await fs.lstat(file);
 if(!s.isFile()||s.isSymbolicLink()||s.size!==part.bytes||await hashFile(file)!==part.sha256)throw Error('Invalid desktop image resource: '+part.filename);
}
console.log('Verified offline desktop runtime and both custom image resources');
