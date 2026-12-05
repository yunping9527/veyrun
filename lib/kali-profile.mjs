import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {debianProfile,profileInstallScript} from './debian-profile.mjs';

export const preparedKaliName=version=>'veyrun-kali-arm64-'+version.slice(0,16)+'.qcow2';
export async function kaliProfile(root){
  const shared=await debianProfile(root),files={};
  for(const [file,[content,mode]] of Object.entries(shared.files)){
    if(file==='/var/lib/veyrun-debian-profile')continue;
    files[file]=[content.replaceAll('/home/robot','/home/veyrun').replace('autologin-user=robot','autologin-user=veyrun'),mode];
  }
  files['/usr/local/bin/local-robot-display'][0]+=`
xfconf-query -c xfce4-screensaver -p /lock/enabled -n -t bool -s false >/dev/null 2>&1 || :
xfconf-query -c xfce4-screensaver -p /saver/enabled -n -t bool -s false >/dev/null 2>&1 || :
xfce4-screensaver-command --exit >/dev/null 2>&1 || :
`;
  const setup=await readFile(path.join(root,'guests/kali/setup.sh'),'utf8');
  const bootstrap=await readFile(path.join(root,'guests/kali/bootstrap.sh'),'utf8');
  const service=await readFile(path.join(root,'guests/kali/bootstrap.service'),'utf8');
  const version=createHash('sha256').update(JSON.stringify([files,setup,bootstrap,service])).digest('hex');
  files['/var/lib/veyrun-kali-profile']=[version+'\n','0644'];
  const sealer=await readFile(path.join(root,'scripts/build-kali-image.mjs'),'utf8');
  const imageVersion=createHash('sha256').update(version).update(sealer).digest('hex');
  return {version,imageVersion,files,setup,bootstrap,service};
}
export function kaliPayload(profile,instance){
  return {
    'setup.sh':profile.setup,'bootstrap.sh':profile.bootstrap,'bootstrap.service':profile.service,
    'profile-install.sh':profileInstallScript(profile),'instance.json':JSON.stringify(instance)+'\n',
  };
}
