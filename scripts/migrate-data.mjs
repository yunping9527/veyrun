import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {checked,run} from '../lib/vm.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const [from=path.join(os.homedir(),'Library/Application Support/Local Robot Workbench/data'),
  to=path.join(root,'.local','data')]=process.argv.slice(2);
const source=await fs.realpath(from),destination=path.resolve(to);
const isWithin=(base,file)=>file===base||file.startsWith(base+path.sep);
const oldLabel='com.localrobot.workbench.'+createHash('sha256').update(source).digest('hex').slice(0,13);
const exists=file=>fs.lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
const isLive=file=>new Promise((resolve,reject)=>{
  const socket=net.createConnection(file);
  socket.setTimeout(1500,()=>{socket.destroy();reject(Error('无法确认虚拟机已关闭：'+file));});
  socket.once('connect',()=>{socket.destroy();resolve(true);});
  socket.once('error',e=>['ECONNREFUSED','ENOENT'].includes(e.code)?resolve(false):reject(e));
});
if(isWithin(source,destination)||isWithin(destination,source)||await exists(destination))throw Error('迁移目标必须是不存在的独立目录');
if(!await exists(path.join(source,'robot.sqlite')))throw Error('旧数据目录没有会话数据库');
if(process.platform==='darwin'){
  const job=await run('/bin/launchctl',['print',`gui/${process.getuid()}/${oldLabel}`]);
  const database=await run('/usr/sbin/lsof',['-t',path.join(source,'robot.sqlite')]);
  if(job.code===0||database.code===0)throw Error('请先关闭旧版后台服务及其虚拟机，再迁移数据');
}
const sockets=(await fs.readdir(source,{withFileTypes:true})).filter(e=>e.isSocket());
if((await Promise.all(sockets.map(e=>isLive(path.join(source,e.name))))).some(Boolean))
  throw Error('旧目录还有虚拟机在运行，请先关机');
const qemuImg=path.join(process.env.ROBOT_QEMU_DIR??'/opt/homebrew','bin','qemu-img');
async function copyTree(fromDir,toDir){
  const files=[];
  for(const entry of await fs.readdir(fromDir,{withFileTypes:true})){
    if(/^(qemu\.pid|backend\.version|com\.localrobot\.workbench\..+\.plist)$/.test(entry.name))continue;
    const from=path.join(fromDir,entry.name),to=path.join(toDir,entry.name);
    if(entry.isDirectory()){
      await fs.mkdir(to,{mode:0o700});
      await copyTree(from,to);
    }else if(entry.isFile())files.push(from);
    else if(entry.isSymbolicLink())await fs.symlink(await fs.readlink(from),to);
  }
  for(let i=0;i<files.length;i+=128)await checked('/bin/cp',['-cp',...files.slice(i,i+128),toDir],{timeout:600_000});
}
await fs.mkdir(path.dirname(destination),{recursive:true,mode:0o700});
const stage=await fs.mkdtemp(path.join(path.dirname(destination),'veyrun-move-'));
try{
  // APFS copy-on-write retains the source as a rollback without rewriting large images.
  await copyTree(source,stage);
  for(const file of await fs.readdir(stage,{recursive:true})){
    if(path.basename(file)!=='robot.qcow2')continue;
    const copied=path.join(stage,file);
    if(!(await fs.lstat(copied)).isFile())continue;
    const old=path.join(source,file);
    const info=JSON.parse((await checked(qemuImg,['info','--output=json',old])).toString());
    const backing=info['full-backing-filename'];
    if(!backing)continue;
    const canonical=await fs.realpath(backing);
    if(!isWithin(source,canonical))throw Error('虚拟磁盘引用旧目录之外的镜像：'+file);
    const newBacking=path.relative(path.dirname(copied),path.join(stage,path.relative(source,canonical)));
    if(!(await exists(path.resolve(path.dirname(copied),newBacking)))?.isFile())throw Error('迁移后找不到基础镜像：'+file);
    await checked(qemuImg,['rebase','-u','-f','qcow2','-F',info['backing-filename-format']??'qcow2','-b',newBacking,copied]);
    await checked(qemuImg,['info','--backing-chain','--output=json',copied]);
  }
  if(await exists(destination))throw Error('迁移期间创建了目标目录，请检查后重试');
  await fs.rename(stage,destination);
  console.log('数据已复制到 '+destination+'；原数据保留。');
}finally{await fs.rm(stage,{recursive:true,force:true});}
