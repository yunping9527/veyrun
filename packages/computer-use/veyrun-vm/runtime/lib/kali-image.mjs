// The release, expected size and checksum are pinned to Kali's ARM64 Installer.
import fs from 'node:fs/promises';
import path from 'node:path';
import {checked} from './vm.mjs';

export const kaliInstaller={
  filename:'kali-linux-2026.3-installer-arm64.iso',
  url:'https://kali.download/base-images/kali-2026.3/kali-linux-2026.3-installer-arm64.iso',
  sha256:'c4a7f9bf3a0ff07c8263fe9e9b0edba0cc3d9b408f1d8f06c066df0afce23072',
  size:4051513344
};
export async function prepareKaliImage(dir,progress,signal){
  const cache=path.join(dir,'images'),image=path.join(cache,kaliInstaller.filename),part=image+'.partial';
  await fs.mkdir(cache,{recursive:true,mode:0o700});
  const size=async file=>(await fs.stat(file).catch(e=>{if(e.code!=='ENOENT')throw e;}))?.size??0;
  const verify=async file=>{
    progress('正在校验官方安装镜像…');
    const actual=(await checked('/usr/bin/shasum',['-a','256',file],{timeout:180_000,signal})).toString().split(/\s/)[0];
    return actual===kaliInstaller.sha256;
  };
  if(await size(image)===kaliInstaller.size&&await verify(image))return image;
  await fs.rm(image,{force:true});
  let existing=await size(part);
  if(existing>kaliInstaller.size){await fs.rm(part,{force:true});existing=0;}
  const space=await fs.statfs(cache,{bigint:true});
  if(space.bavail*space.bsize<BigInt(kaliInstaller.size-existing)+1024n**3n)
    throw Error('下载 Kali 安装镜像需要约 3.8 GiB 磁盘空间');
  if(existing<kaliInstaller.size){
    progress('正在下载官方 ARM64 安装镜像（约 3.8 GiB），可在此查看进度。');
    let lastPercent='';
    await checked('/usr/bin/curl',['--fail','--show-error','--location','--proto','=https','--progress-bar',
      '--retry','3','--connect-timeout','20','--max-time','7200','--continue-at','-','--output',part,kaliInstaller.url],
      {timeout:7_450_000,signal,onOutput:(b,stream)=>{
        if(stream!=='stderr')return;
        const p=b.toString().match(/(?:\d{1,3}\.)?\d{1,3}%/g)?.at(-1);
        if(p&&p!==lastPercent){lastPercent=p;progress('正在下载 Kali 安装镜像 · '+p);}
      }});
  }
  if(await size(part)!==kaliInstaller.size||!await verify(part)){
    await fs.rm(part,{force:true});
    throw Error('Kali 安装镜像校验失败，请重新下载');
  }
  await fs.rename(part,image);
  return image;
}
