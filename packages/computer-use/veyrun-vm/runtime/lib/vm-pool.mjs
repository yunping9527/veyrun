import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {VM,checked,defaults,validateVM} from './vm.mjs';
import {makeProxy} from './proxy.mjs';
import {prepareKaliImage} from './kali-image.mjs';
import {provisionKali} from './kali-provision.mjs';
import {windows,runtimeTool} from './host-platform.mjs';
import {browserProxyHost} from './guest-browser.mjs';

export const defaultVM='default', kaliVM='kali', maxVMs=5;
export const imageLimit=64*1024**3;
const gib=1024**3;
const builtinRecords=[{id:defaultVM,name:'Debian · 默认虚拟机',kind:'debian',builtin:true},
  {id:kaliVM,name:'Kali Linux',kind:'kali',builtin:true}];
const memoryBudget=()=>Math.max(0,Math.floor(os.totalmem()/1048576)-3072);
export function imageFormat(filename){
  if(typeof filename!=='string'||filename.length>180||/[\/\\\x00-\x1f\x7f]/.test(filename))throw Error('镜像文件名无效');
  const ext=path.extname(filename).toLowerCase();
  if(ext==='.qcow2')return 'qcow2';
  if(ext==='.img'||ext==='.raw')return 'raw';
  throw Error('请选择 ARM64 磁盘镜像（.qcow2、.img 或 .raw）');
}
async function checkQCOW(file){
  const handle=await fsp.open(file,'r');
  try{
    const h=Buffer.alloc(104),{bytesRead}=await handle.read(h,0,h.length,0),version=h.readUInt32BE(4);
    if(bytesRead<72||h.readUInt32BE(0)!==0x514649fb||![2,3].includes(version)||version===3&&bytesRead<h.length)
      throw Error('不是有效的 QCOW2 镜像');
    if(h.readBigUInt64BE(8)!==0n||h.readUInt32BE(16)!==0||version===3&&(h.readBigUInt64BE(72)&4n)!==0n)
      throw Error('只支持独立磁盘镜像，不支持引用其他文件的 QCOW2');
  }finally{await handle.close();}
}
export class VMPool {
  constructor(dir,root,{read,write}){
    Object.assign(this,{dir,root,read,write});
    this.machines=new Map();this.importing=false;this.imageRequest=null;
    this.installerDownload=new AbortController();
    const retired=read('retiredBuiltinVMs',[]);
    for(const record of builtinRecords)if(!retired.includes(record.id))this.add(record);
    for(const record of read('vmInstances',[]))this.add(record);
    // Retain a usable workspace if an old or hand-edited preference removes all instances.
    if(!this.machines.size)this.add(builtinRecords[1]);
  }
  add(record){
    const {id,kind}=record,legacy=id===defaultVM;
    const scoped=k=>legacy?k:'vm:'+id+':'+k;
    const read=(key,fallback)=>this.read(scoped(key),fallback),write=(key,value)=>this.write(scoped(key),value);
    const dir=legacy?this.dir:path.join(this.dir,'vms',id);
    const socketPrefix=legacy?undefined:path.join(this.dir,'v'+id);
    const kali=kind==='kali';
    const managed=kind==='debian'||kali;
    const {proxy,disconnect}=makeProxy((domain,request)=>entry.vm.running&&(!managed?
      entry.config.network&&request==='connect'&&browserProxyHost(domain.toLowerCase()):
      entry.config.network||(!read('provisioned',false)&&(kali?['http.kali.org','kali.download','archive.kali.org','deb.debian.org']:['deb.debian.org','security.debian.org']).includes(domain.toLowerCase()))));
    proxy.on('error',e=>console.error('VM proxy:',e.message));
    const vm=new VM(dir,this.root,read,write,{socketPrefix,imageDir:this.dir,ensureImage:output=>this.ensureImage(output),managed,kind,customImage:windows||record.customImage===true,
      browserBridge:!managed,
      installer:kali?progress=>prepareKaliImage(this.dir,progress,this.installerDownload.signal):undefined,
      provision:kali?options=>provisionKali({...options,signal:this.installerDownload.signal}):undefined});
    const entry={...record,customImage:windows||record.customImage===true,vm,read,write,proxy,disconnect,config:read('vmConfig',legacy||kind==='kali'?defaults:{...defaults,cpus:2}),owner:'',expires:0,stopping:false};
    this.machines.set(id,entry);
    return entry;
  }
  save(){this.write('vmInstances',[...this.machines.values()].filter(m=>!m.builtin).map(({id,name,kind,filename,customImage,minDisk})=>({id,name,kind,filename,customImage,minDisk})));}
  get primaryId(){return this.machines.has(defaultVM)?defaultVM:this.machines.has(kaliVM)?kaliVM:this.machines.keys().next().value;}
  need(id=this.primaryId){
    const entry=this.machines.get(id);
    if(!entry)throw Error('找不到这台虚拟机');
    return entry;
  }
  ensureImage(output){
    if(!this.imageRequest)this.imageRequest=checked(path.join(this.root,'scripts','download-image.sh'),[this.dir],{
      timeout:1_240_000,onOutput:output
    }).finally(()=>this.imageRequest=null);
    return this.imageRequest;
  }
  hasSpace(){
    if(this.machines.size+Number(this.importing)>=maxVMs)throw Error(`最多可创建 ${maxVMs} 台虚拟机（含现有虚拟机）`);
  }
  async templates(){
    return await Promise.all([['debian',defaultVM,'Debian'],['kali',kaliVM,'Kali Linux']].map(async([kind,id,name])=>{
      const image=await this.templateVM(kind).preparedBase({required:false});
      return {kind,name,ready:Boolean(image),minDisk:image?Math.ceil(image.manifest.virtualSize/gib):kind==='kali'?32:12};
    }));
  }
  templateVM(kind){
    const id=kind==='kali'?kaliVM:defaultVM;
    // An image template is independent of a user's deletable instance.
    return this.machines.get(id)?.vm??new VM(id===defaultVM?this.dir:path.join(this.dir,'vms',id),this.root,
      (key,fallback)=>this.read(id===defaultVM?key:'vm:'+id+':'+key,fallback),()=>{},
      {kind,imageDir:this.dir,customImage:true});
  }
  makeRecord(name,kind,filename){
    name=typeof name==='string'?name.trim():'';
    if(!name||Array.from(name).length>40||/[\x00-\x1f\x7f]/.test(name))throw Error('请输入 1–40 个字符的虚拟机名称');
    if([...this.machines.values()].some(m=>m.name.toLowerCase()===name.toLowerCase()))throw Error('已有同名虚拟机');
    let id;
    do{id=randomBytes(4).toString('hex');}while(this.machines.has(id)||fs.existsSync(path.join(this.dir,'vms',id)));
    return {id,name,kind,filename};
  }
  async create(name,kind){
    this.hasSpace();
    if(!['debian','kali'].includes(kind))throw Error('请选择定制 Debian 或 Kali Linux 镜像');
    const image=await this.templateVM(kind).preparedBase({required:true});
    this.hasSpace();
    const minDisk=Math.ceil(image.manifest.virtualSize/gib);
    const item=this.add({...this.makeRecord(name,kind),customImage:true,minDisk});
    item.config={...item.config,disk:Math.max(item.config.disk,minDisk)};
    item.write('vmConfig',item.config);
    this.save();
    return item.id;
  }
  async importImage(name,filename,length,body,signal){
    this.hasSpace();
    if(this.importing)throw Error('请等待正在导入的镜像');
    const format=imageFormat(filename),record=this.makeRecord(name,'imported',filename);
    if(!Number.isSafeInteger(length)||length<512||length>imageLimit)throw Error('镜像大小必须在 512 字节至 64 GiB 之间');
    const folder=path.join(this.dir,'vms',record.id),source=path.join(folder,'upload'),disk=path.join(folder,'robot.qcow2');
    const img=runtimeTool('qemu-img');
    if(!fs.existsSync(img))throw Error('未找到 qemu-img，请先安装 QEMU');
    this.importing=true;
    let added=false;
    try{
      const space=await fsp.statfs(this.dir,{bigint:true});
      if(space.bavail*space.bsize<BigInt(length)*(format==='raw'?2n:1n)+BigInt(gib))throw Error('本机剩余磁盘空间不足，导入镜像需要可用空间');
      await fsp.mkdir(folder,{recursive:true,mode:0o700});
      let bytes=0;
      const meter=new Transform({transform(chunk,_encoding,done){
        bytes+=chunk.length;done(bytes<=length?null:Error('镜像大小与声明不一致'),chunk);
      }});
      await pipeline(body,meter,fs.createWriteStream(source,{flags:'wx',mode:0o600}),{signal});
      if(bytes!==length)throw Error('镜像上传不完整');
      if(format==='qcow2')await checkQCOW(source);
      const info=JSON.parse((await checked(img,['info','--output=json','-f',format,source],{signal})).toString());
      const size=info['virtual-size'];
      if(!Number.isSafeInteger(size)||size<=0||size>512*gib||info['backing-filename']||info.encrypted)throw Error('镜像磁盘无效或超过 512 GiB');
      if(format==='qcow2'){
        await checked(img,['check','-q','-f','qcow2',source],{timeout:3_600_000,signal});
        await fsp.rename(source,disk);
      }else{
        await checked(img,['convert','-f','raw','-O','qcow2','-S','4k',source,disk],{timeout:3_600_000,signal});
        await fsp.rm(source);
      }
      if([...this.machines.values()].some(m=>m.name.toLowerCase()===record.name.toLowerCase()))throw Error('已有同名虚拟机');
      const entry=this.add(record);
      entry.config={...entry.config,disk:Math.max(12,Math.ceil(size/gib)),network:false};
      entry.write('vmConfig',entry.config);
      entry.write('diskSize',Math.ceil(size/gib));
      this.save();added=true;
      return entry.id;
    }finally{
      this.importing=false;
      if(!added){this.machines.delete(record.id);await fsp.rm(folder,{recursive:true,force:true});}
    }
  }
  remove(entry,agent){
    if(this.machines.size<=1)throw Error('至少保留一台虚拟机');
    if(entry.vm.running||entry.vm.starting||entry.launching||entry.stopping)throw Error('请先关闭虚拟机');
    if(agent.db.prepare('SELECT 1 FROM tasks WHERE vm_id=? LIMIT 1').get(entry.id))throw Error('还有会话绑定这台虚拟机，不能删除');
    if(entry.id===defaultVM){
      // Legacy Debian lives beside the shared database, credentials and image
      // templates. Never recursively remove that data directory.
      const files=['robot.qcow2','robot.qcow2.new','seed.iso','seed.img','seed-src','vm-key','vm-key.pub',
        'known_hosts','qemu.pid','qemu.log','vm-serial.log','desktop-screenshots'];
      for(const file of files)fs.rmSync(path.join(this.dir,file),{recursive:true,force:true});
    }else fs.rmSync(entry.vm.dir,{recursive:true,force:true});
    for(const file of [entry.vm.qmpPath,entry.vm.vncPath,entry.vm.browserPath].filter(Boolean))fs.rmSync(file,{force:true});
    entry.disconnect();if(entry.proxy.listening)entry.proxy.close();
    entry.write('autoboot',false);
    if(entry.builtin)this.write('retiredBuiltinVMs',[...new Set([...this.read('retiredBuiltinVMs',[]),entry.id])]);
    agent.db.prepare('DELETE FROM task_groups WHERE vm_id=?').run(entry.id);
    this.machines.delete(entry.id);this.save();
  }
  async proxyPort(entry){
    if(entry.proxy.listening){entry.vm.proxyPort=entry.proxy.address().port;return entry.vm.proxyPort;}
    if(!entry.proxyStart){
      const listen=port=>new Promise((resolve,reject)=>{
        const fail=e=>{entry.proxy.removeListener('listening',ready);reject(e);};
        const ready=()=>{entry.proxy.removeListener('error',fail);const port=entry.proxy.address().port;entry.vm.proxyPort=port;entry.write('proxyPort',port);resolve(port);};
        entry.proxy.once('error',fail);entry.proxy.once('listening',ready);
        entry.proxy.listen(port,'127.0.0.1');
      });
      entry.proxyStart=listen(entry.read('proxyPort',0)||0).catch(e=>{
        if(e.code==='EADDRINUSE'&&!entry.vm.running)return listen(0);
        throw e;
      }).finally(()=>entry.proxyStart=null);
    }
    return entry.proxyStart;
  }
  memoryUsed(exclude){
    return [...this.machines.values()].reduce((total,e)=>total+(e!==exclude&&(e.vm.running||e.vm.starting||e.launching)?
      (e.vm.running?(e.vm.activeConfig??e.read('activeConfig',e.config)).memory:e.config.memory):0),0);
  }
  configure(entry,settings){
    const {vm}=entry;
    if(vm.running||vm.starting||entry.launching||entry.stopping)throw Error('虚拟机正在运行或切换状态');
    const config=validateVM({...settings,network:(vm.managed||vm.browserBridge)&&settings.network===true});
    if(config.disk<(entry.minDisk??0))throw Error(`虚拟硬盘不能小于定制镜像的 ${entry.minDisk} GiB`);
    if(config.disk<entry.read('diskSize',0))throw Error('现有虚拟磁盘不能缩小');
    entry.config=config;entry.write('vmConfig',config);
    return config;
  }
  async start(entry,settings,{installer=false}={}){
    const {vm}=entry;
    if(installer&&entry.customImage)throw Error('此虚拟机仅使用 Veyrun 定制镜像');
    const available=memoryBudget()-this.memoryUsed(entry);
    if(Number(settings.memory)>available)throw Error(`本机可再分配约 ${Math.max(0,available)} MiB 内存。请降低内存配置或关闭其他虚拟机。`);
    const config=this.configure(entry,settings);
    entry.launching=true;
    try{
      fs.mkdirSync(vm.dir,{recursive:true,mode:0o700});
      const proxyPort=vm.managed||vm.browserBridge?await this.proxyPort(entry):0;
      vm.begin(config,proxyPort,{installer});
      entry.write('autoboot',entry.id===this.primaryId);
    }finally{entry.launching=false;}
  }
  snapshot(agent,reservations){
    return [...this.machines.values()].map(e=>({
      id:e.id,name:e.name,kind:e.kind,builtin:Boolean(e.builtin),filename:e.filename,customImage:Boolean(e.customImage),minDisk:e.minDisk??0,
      sessionAccess:e.vm.managed?'control':e.vm.browserBridge?'browser':'observe',
      guestHome:e.vm.guestHome,outputPath:e.vm.outputPath,inboxPath:e.vm.inboxPath,
      status:{...e.vm.status(),starting:e.vm.starting||Boolean(e.launching),stopping:e.stopping},
      config:e.config,owner:e.owner,activeTask:agent.activeId(e.id),
      reserved:reservations.filter(t=>t.vm_id===e.id).length,diskSize:e.read('diskSize',0)
    }));
  }
}
