import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

// Debian 13 package and SHA-256 from its APT Packages index. Download on
// the host so an existing guest's network settings do not have to change.
const packageName='fonts-noto-cjk_20240730+repack1-1_all.deb';
const url='https://deb.debian.org/debian/pool/main/f/fonts-noto-cjk/'+packageName;
const sha256='f5dc28a754e17327d99f0a612134d92c8dd6187314ae967cb77f25df60860139';
const downloads=new Map();
export const checkChineseFonts='dpkg-query -W -f=\'${db:Status-Status}\' fonts-noto-cjk 2>/dev/null | grep -qx installed && fc-list :lang=zh-cn family | grep -q .';

async function verified(file){
  const stat=await fs.stat(file).catch(()=>null);
  if(stat?.size!==56_674_044)return false;
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex')===sha256;
}
export async function chineseFontPackage(imageDir,download){
  const cache=path.join(imageDir,'debian-packages'),file=path.join(cache,packageName);
  if(!downloads.has(file)){
    downloads.set(file,(async()=>{
      if(await verified(file))return file;
      await fs.mkdir(cache,{recursive:true,mode:0o700});
      const temp=file+'.'+randomUUID()+'.partial';
      try{
        await download(url,temp);
        if(!await verified(temp))throw Error('Debian 中文字体下载校验失败');
        await fs.rename(temp,file);
        return file;
      }finally{await fs.rm(temp,{force:true});}
    })().finally(()=>downloads.delete(file)));
  }
  return await downloads.get(file);
}
