/** Own one VM pool without opening a second writer on its disks. */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {VMPool} from './lib/vm-pool.mjs';
import {openStore} from './lib/store.mjs';
import {acquireBackend} from './lib/backend-ownership.mjs';
import {quote} from './lib/vm.mjs';
import {guestDirectory,transferGuest} from './lib/vm-transfer.mjs';
import {runBrowser,runDesktop} from './lib/computer.mjs';

export class GuestEngine {
  constructor(dataDir,workspaceDir,transferLimits={maxBytes:33554432,maxEntries:2000}){
    this.transferLimits=transferLimits;
    this.release=acquireBackend(dataDir);
    try {
      this.store=openStore(dataDir);
      this.pool=new VMPool(dataDir,path.dirname(fileURLToPath(import.meta.url)),this.store);
    } catch(error){this.store?.db.close();this.release();throw error;}
    this.workspaceDir=workspaceDir;this.bindings=new Map();this.queues=new Map();this.closed=false;
  }
  checkpoint(id,value){this.store.write('dsh:autonomy:'+id,value);}
  state(id){return this.store.read('dsh:autonomy:'+id);}
  pending(){return this.store.db.prepare("SELECT name,value FROM settings WHERE name LIKE 'dsh:autonomy:%'").all().filter(row=>['running','waiting'].includes(JSON.parse(row.value).phase)).map(row=>row.name.slice('dsh:autonomy:'.length));}
  async initialize(registry){
    for(const entry of this.pool.machines.values()){
      const marker=path.join(this.workspaceDir,entry.id);
      fs.mkdirSync(marker,{recursive:true,mode:0o700});
      const workspace=await registry.create(marker,entry.name);
      this.bindings.set(entry.id,{workspaceId:workspace.id,path:fs.realpathSync(marker)});
      await entry.vm.poll();
      if(entry.vm.running)await this.pool.proxyPort(entry);
    }
  }
  bound(cwd){
    for(const [id,binding] of this.bindings)if(cwd===binding.path)return id;
    throw Error('Select a Veyrun virtual machine before starting a task. Host folders are not execution workspaces.');
  }
  list(){return [...this.pool.machines.values()].map(entry=>({
    id:entry.id,name:entry.name,kind:entry.kind,workspaceId:this.bindings.get(entry.id)?.workspaceId??'',
    running:entry.vm.running,ready:entry.vm.ready,phase:entry.vm.phase??'',error:entry.vm.error??'',config:entry.config
  }));}
  async serial(id,action){
    if(this.closed)throw Error('VM service is shutting down');
    const previous=this.queues.get(id)??Promise.resolve();
    const task=previous.catch(()=>{}).then(action);
    this.queues.set(id,task);
    try{return await task;}finally{if(this.queues.get(id)===task)this.queues.delete(id);}
  }
  async ready(id,signal){
    signal?.throwIfAborted();
    const entry=this.pool.need(id),vm=entry.vm;
    if(!vm.running){await vm.poll();if(!vm.running)await this.pool.start(entry,entry.config);}
    if(vm.bootPromise)await vm.bootPromise;
    if(!vm.ready)await vm.poll();
    signal?.throwIfAborted();
    if(!vm.ready)throw Error(vm.error||vm.setupText||vm.phase||'The virtual machine is not ready');
    return entry;
  }
  async start(id){return this.serial(id,async()=>{await this.ready(id);return this.list();});}
  async stop(id){return this.serial(id,async()=>{await this.pool.need(id).vm.stop();return this.list();});}
  async configure(id,config){return this.serial(id,()=>{this.pool.configure(this.pool.need(id),config);return this.list();});}
  async create(name,kind,registry){
    const id=await this.pool.create(name,kind),entry=this.pool.need(id),marker=path.join(this.workspaceDir,id);
    fs.mkdirSync(marker,{recursive:true,mode:0o700});
    const workspace=await registry.create(marker,entry.name);
    this.bindings.set(id,{workspaceId:workspace.id,path:fs.realpathSync(marker)});return this.list();
  }
  async files(id,target,offset,signal){return this.serial(id,async()=>{const {vm}=await this.ready(id,signal);return guestDirectory(vm,target,offset,signal,this.transferLimits);});}
  async upload(id,target,tree,signal){return this.serial(id,async()=>{const {vm}=await this.ready(id,signal);await transferGuest(vm,'import',target,tree,signal,this.transferLimits);});}
  async download(id,target,signal){return this.serial(id,async()=>{const {vm}=await this.ready(id,signal);return transferGuest(vm,'export',target,undefined,signal,this.transferLimits);});}
  async frame(id,signal){return this.serial(id,async()=>{
    const {vm}=await this.ready(id,signal),snapshot=await vm.desktopSnapshot(signal);
    return {dataURL:'data:image/jpeg;base64,'+snapshot.jpeg.toString('base64'),observed:JSON.stringify(snapshot.frame)};
  });}
  async execute(id,owner,operation,input,signal,timeoutMs){return this.serial(id,async()=>{
    signal?.throwIfAborted();const {vm}=await this.ready(id,signal);
    let result;
    if(operation==='shell')result=await vm.ssh('sudo -n /bin/bash -lc '+quote(input.command),{signal,timeout:timeoutMs,max:100000});
    else if(operation==='screenshot'){
      const shot=await vm.desktopSnapshot(signal);
      return {code:0,text:JSON.stringify({frame:shot.frame,observed:shot.frame}),image:shot.jpeg.toString('base64')};
    }else if(operation==='input')result=await vm.desktopInput(input,signal);
    else if(operation==='browser')result=await runBrowser(vm,{...input,action:'browser'},signal);
    else if(operation==='desktop')result=await runDesktop(vm,{...input,action:'desktop'},signal);
    else if(operation==='terminal')result=await vm.terminal(input,owner,signal);
    else throw Error('Unknown guest operation');
    return {code:result.code??0,text:[result.stdout?.toString(),result.stderr?.toString()].filter(Boolean).join('\n'),...(result.jpeg?{image:result.jpeg.toString('base64')}: {})};
  });}
  signature(operation,input,result){return createHash('sha256').update(JSON.stringify([operation,input,result.code,result.text,result.image])).digest('hex');}
  async close(){
    this.closed=true;this.pool.installerDownload.abort();
    await Promise.allSettled(this.queues.values());
    for(const {vm,proxy,disconnect} of this.pool.machines.values()){
      vm.closeTerminal();vm.closeProxyTunnel();disconnect();
      if(proxy.listening)await new Promise(resolve=>proxy.close(resolve));
    }
    this.store.db.close();this.release();
  }
}
