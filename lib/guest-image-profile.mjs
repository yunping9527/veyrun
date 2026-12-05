import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {debianProfile} from './debian-profile.mjs';
import {kaliProfile} from './kali-profile.mjs';
import {guestArch} from './host-platform.mjs';

export async function guestImageProfile(root,kind,arch=guestArch){
  const profile=await (kind==='kali'?kaliProfile(root):debianProfile(root));
  if(arch==='arm64')return profile;
  if(arch!=='amd64')throw Error('Unsupported guest architecture');
  const hash=createHash('sha256').update(profile.imageVersion).update('amd64-v1');
  for(const name of ['guests/x86/initialize.sh','scripts/build-x86-images.sh','scripts/stage-x86-guest.mjs'])hash.update(await readFile(path.join(root,name)));
  return {...profile,imageVersion:hash.digest('hex')};
}
export const guestImageName=(kind,version,arch=guestArch)=>'veyrun-'+(kind==='debian'?'debian-13':'kali')+'-'+arch+'-'+version.slice(0,16)+'.qcow2';
