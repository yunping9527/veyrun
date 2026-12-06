import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {WebSocketServer,WebSocket} from 'ws';
import {browserImageName,desktopImageName,resolutions,quote} from './lib/vm.mjs';
import {listGuestFiles, downloadGuestFile, guestPath, fileLimit} from './lib/vm-files.mjs';
import {VMPool,defaultVM,maxVMs} from './lib/vm-pool.mjs';
import {openStore} from './lib/store.mjs';
import {Agent, modelDefaults, validateModel, callModel, isSubscriptionMode} from './lib/agent.mjs';
import {modelVision,probeModelImage,visionEnabled,visionPreference} from './lib/model-vision.mjs';
import {subscriptions} from './lib/subscriptions.mjs';
import {hasLibraryOp} from './lib/task-library.mjs';

process.umask(0o077);
const root=path.dirname(fileURLToPath(import.meta.url));
const dir=path.resolve(process.env.ROBOT_DATA_DIR??path.join(root,'.local','data'));
const port=Number(process.env.ROBOT_PORT??4318);
if(!Number.isInteger(port)||port<1024||port>65535) throw Error('ROBOT_PORT 无效');
const host='127.0.0.1', origin='http://'+host+':'+port;
const {db,read,write}=openStore(dir);
fs.chmodSync(path.join(dir,'robot.sqlite'),0o600);
if(fs.existsSync(path.join(dir,'server.log')))fs.chmodSync(path.join(dir,'server.log'),0o600);
let modelConfig=read('modelConfig',modelDefaults);
const profiles=read('modelProfiles',{[modelConfig.mode]:modelConfig});
const subscription=subscriptions(dir);
const pool=new VMPool(dir,root,{read,write}), listeners=new Set();
const keyPath=path.join(dir,'model-key');
function modelKey(c){return c.mode==='remote' && read('keyBase')===c.base && fs.existsSync(keyPath)?fs.readFileSync(keyPath,'utf8'):'';}
function activateModel(config){modelConfig=config;write('modelConfig',config);}
const configuredKey=(config,raw)=>config.mode==='remote'?(String(raw.apiKey??'').trim()||(raw.clearKey===true?'':modelKey(config))):'';
const imageProofs=new Map(Object.entries(read('modelImageProofs',{}))),imageProbes=new Map();
async function detectModelVision(config,key,{retry=false,probe=true}={}){
  const capability=await modelVision(config,{subscription,key});
  if(!capability.transport||capability.status!=='unknown'||!config.model)return capability;
  const signature=createHash('sha256').update(JSON.stringify([config.mode,config.base??'',config.model,capability.build??'',key])).digest('hex');
  const cached=imageProofs.get(signature);
  const isAuto=config.mode==='cursor'&&config.model==='auto'||config.mode==='codex'&&config.model==='默认';
  if(!retry&&cached&&Date.now()-cached.at<(cached.status==='unknown'?30_000:isAuto?24*3600_000:7*24*3600_000))
    return {status:cached.status,transport:true};
  if(!probe)return capability;
  if(!imageProbes.has(signature))imageProbes.set(signature,probeModelImage(config,{key,requestModel})
    .then(answer=>{
      imageProofs.delete(signature);
      if(imageProofs.size>=80)imageProofs.delete(imageProofs.keys().next().value);
      imageProofs.set(signature,{at:Date.now(),status:answer.status});
      write('modelImageProofs',Object.fromEntries([...imageProofs].filter(([,proof])=>proof.status!=='unknown')));
      return answer;
    }).finally(()=>imageProbes.delete(signature)));
  return imageProbes.get(signature);
}
async function bindModelVision(raw,config,{saved=false,probe=true}={}){
  const visionMode=visionPreference(raw,{saved});
  const vision=visionMode!=='off'&&visionEnabled(visionMode,await detectModelVision(config,configuredKey(config,raw),{probe}));
  return {...config,visionMode,vision};
}
function refreshActiveVision(config,key,capability){
  const active=modelConfig;
  if(capability.status==='unknown'||active.visionMode!=='auto'||active.mode!==config.mode||
    active.model!==config.model||active.base!==config.base||modelKey(active)!==key)return;
  const vision=visionEnabled('auto',capability);
  if(vision===active.vision)return;
  const profile=profiles[active.mode];
  if(profile?.visionMode==='auto'&&profile.model===active.model&&profile.base===active.base){
    profiles[active.mode]={...profile,vision};
    write('modelProfiles',profiles);
  }
  activateModel({...active,vision});emit();
}
async function subscriptionReady(mode,signal){
  try{return await subscription.ready(mode,signal);}
  catch(e){if(signal.aborted)throw e;return false;}
}
async function requestModel(c,key,endpoint,body,signal,onProgress){
  if(!isSubscriptionMode(c.mode))return callModel(c,key,endpoint,body,signal,onProgress);
  const content=await subscription.complete(c,body.messages,signal,onProgress);
  return {choices:[{message:{content}}]};
}
let keepAwake=null, pollBusy=false, eventTimer=null, activityTimer=null;
let agent;
function activitySnapshot(){
  return [...(agent?.runs.values()??[])].map(r=>({id:r.id,stage:r.stage,phase:r.phase,startedAt:r.startedAt,
    preview:r.stage==='model'?r.preview:'',note:r.note,tail:r.tail}));
}
function publish(event,data){
  const frame='event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n';
  for(const res of listeners){
    if(res.writableLength>128_000){res.end();continue;}
    res.write(frame);
  }
}
function emit() {
  if(eventTimer)return;
  eventTimer=setTimeout(()=>{
    eventTimer=null;
    publish('update',{});
  },180);
}
function emitActivity(){
  if(activityTimer)return;
  activityTimer=setTimeout(()=>{activityTimer=null;publish('activity',activitySnapshot());},85);
}
function stayAwake() {
  if([...pool.machines.values()].some(e=>(e.vm.running||e.vm.starting)&&e.config.awake)) {
    if(!keepAwake && fs.existsSync('/usr/bin/caffeinate')) {
      keepAwake=spawn('/usr/bin/caffeinate',['-i','-w',String(process.pid)],{stdio:'ignore'});
      keepAwake.once('exit',()=>keepAwake=null);
      keepAwake.once('error',()=>keepAwake=null);
    }
  } else if(keepAwake) keepAwake.kill();
}
const viewers=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:1_500_000});
function closeViewers(entry) {for(const ws of viewers.clients)if(ws.vmId===entry.id)ws.terminate();}
function clearDesktop(entry){entry.textInput?.abort();entry.owner='';closeViewers(entry);entry.disconnect();stayAwake();}
async function poll() {
  if(pollBusy)return;
  pollBusy=true;
  try {
    await Promise.all([...pool.machines.values()].map(async entry=>{
      if(entry.stopping||entry.launching)return;
      const {vm}=entry,before=JSON.stringify(vm.status()),wasRunning=vm.running,wasProvisioned=entry.read('provisioned',false);
      try{
        await vm.poll();
        if(wasRunning&&!vm.running)clearDesktop(entry);
        if(!wasProvisioned&&entry.read('provisioned',false)&&!entry.config.network)entry.disconnect();
        if(before!==JSON.stringify(vm.status()))emit();
      }catch(e){console.error('VM:',e.message);}
    }));
    stayAwake();
  }finally{pollBusy=false;}
}
function send(res,status,x){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(x));
}
async function json(req) {
  if(!String(req.headers['content-type']).startsWith('application/json')) throw Error('请求类型错误');
  let size=0,chunks=[];
  for await(const b of req) {size+=b.length;if(size>128_000)throw Error('请求过大');chunks.push(b);}
  try{return JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw Error('JSON 格式无效');}
}
const mimes={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
async function staticFile(res,filename) {
  const st=await fsp.stat(filename).catch(()=>null);
  if(!st?.isFile()){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':mimes[path.extname(filename)]??'application/octet-stream','Content-Length':st.size});
  fs.createReadStream(filename).on('error',()=>res.destroy()).pipe(res);
}
function safeFilename(name) {
  if(typeof name!=='string'||!name.trim()||name==='.'||name==='..'||name.length>180||/[\x00-\x1f\x7f/\\]/.test(name))
    throw Error('文件名无效');
  return name;
}
function requestSignal(res) {
  const controller=new AbortController();
  res.once('close',()=>{if(!res.writableFinished)controller.abort();});
  return controller.signal;
}
const isClient=id=>typeof id==='string'&&/^[a-z0-9-]{15,64}$/i.test(id);
const server=http.createServer({requestTimeout:60*60_000},async(req,res)=>{
  if(req.headers.host!==host+':'+port || req.headers.origin && req.headers.origin!==origin) {res.writeHead(403).end();return;}
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws://"+host+":"+port+"; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  let u;
  try {u=new URL(req.url,origin);}catch{res.writeHead(400).end();return;}
  const p=u.pathname, m=req.method;
  if(m!=='GET' && m!=='HEAD' && req.headers.origin!==origin){send(res,403,{error:'仅允许本机网页发起操作'});return;}
  try {
    if(m==='GET'&&p==='/')return await staticFile(res,path.join(root,'web','index.html'));
    if(m==='GET'&&['/ui.js','/theme.js','/desktop-ime.js','/i18n.js','/locales/en.js','/style.css','/favicon.svg'].includes(p))return await staticFile(res,path.join(root,'web',p.slice(1)));
    if(m==='GET'&&p==='/api/health')return send(res,200,{app:'veyrun',protocol:1,version:'0.2.0',dataDirectory:dir});
    if(m==='GET'&&/^\/novnc\/(core|vendor)\/[a-zA-Z0-9._/-]+$/.test(p)) {
      const viewer=fs.existsSync(path.join(root,'node_modules/@novnc/novnc/core/rfb.js'))?path.join(root,'node_modules/@novnc/novnc'):path.join(dir,'novnc');
      const actual=path.resolve(viewer,p.slice('/novnc/'.length));
      if(!actual.startsWith(viewer+'/')){res.writeHead(404).end();return;}
      return await staticFile(res,actual);
    }
    if(m==='GET'&&p==='/api/events') {
      res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive','X-Accel-Buffering':'no'});
      res.write('event: update\ndata: {}\n\n');
      res.write('event: activity\ndata: '+JSON.stringify(activitySnapshot())+'\n\n');
      listeners.add(res);
      const ping=setInterval(()=>res.write(': keepalive\n\n'),20_000);
      res.on('close',()=>{clearInterval(ping);listeners.delete(res);});
      return;
    }
    if(m==='GET'&&p==='/api/state'){
      const reservations=agent.reservations(),vms=pool.snapshot(agent,reservations),primary=vms[0],activity=activitySnapshot();
      return send(res,200,{
        vm:primary.status,vmConfig:primary.config,owner:primary.owner,
        vms,defaultVM,maxVMs,vmTemplates:await pool.templates(),reserved:reservations.length,
        model:{...modelConfig,hasKey:Boolean(modelKey(modelConfig))},profiles,tasks:agent.list(),taskGroups:agent.library.groups(),
        activeTask:agent.activeId(),liveOutput:activity[0]?.tail??'',activity:activity[0]??null,activities:activity,
        host:{maxCPU:os.availableParallelism(),maxMemory:Math.floor(os.totalmem()/1048576)-3072,totalMemory:Math.floor(os.totalmem()/1048576),
          vmMemoryUsed:pool.memoryUsed(),resolutions,diskSize:primary.diskSize}
      });
    }
    if(m==='GET'&&p==='/api/subscription'){
      const provider=u.searchParams.get('provider'),signal=requestSignal(res),status=await subscription.status(provider,signal);
      const taskReady=provider==='cursor'?status.state==='connected'&&await subscriptionReady(provider,signal):status.state==='chatgpt';
      return send(res,200,{...status,taskReady,login:subscription.authState(provider).state});
    }
    if(m==='GET'&&p==='/api/subscription/models')return send(res,200,{models:await subscription.models(u.searchParams.get('provider')??'codex',requestSignal(res))});
    if(p==='/api/subscription/login'){
      if(m==='GET')return send(res,200,subscription.authState(u.searchParams.get('provider')));
      if(m==='POST'){
        const {provider,op}=await json(req);
        return send(res,200,op==='cancel'?subscription.cancelLogin(provider):await subscription.startLogin(provider));
      }
    }
    if(m==='POST'&&p==='/api/model') {
      const b=await json(req);
      if(b.op==='activate'){
        if(!['local','remote','codex','cursor'].includes(b.mode))throw Error('此来源暂不能用于任务。');
        if(agent.activeId())throw Error('先暂停正在执行的任务，再切换模型。');
        if(isSubscriptionMode(b.mode)&&!await subscription.ready(b.mode,requestSignal(res)))
          throw Error(b.mode==='codex'?'请先登录 ChatGPT，再切换到 Codex。':'请先登录 Cursor CLI，再切换到 Cursor。');
        if(agent.activeId())throw Error('先暂停正在执行的任务，再切换模型。');
        const profile=profiles[b.mode]??(modelConfig.mode===b.mode?modelConfig:isSubscriptionMode(b.mode)?{mode:b.mode}:null);
        if(!isSubscriptionMode(b.mode)&&!profile?.model)throw Error('请先在模型设置中保存该来源。');
        const next=await bindModelVision(profile,validateModel(profile),{saved:true});
        if(agent.activeId())throw Error('先暂停正在执行的任务，再切换模型。');
        profiles[b.mode]=next;write('modelProfiles',profiles);activateModel(next);emit();
        return send(res,200,{ok:true,active:true});
      }
      const parsed=validateModel(b),signal=requestSignal(res);
      const cfg=await bindModelVision(b,parsed);
      if(isSubscriptionMode(cfg.mode)){
        const companionMode=cfg.mode==='cursor'?'codex':'cursor';
        const companion=b.companion??(cfg.mode==='codex'&&b.cursorModel!==undefined?{...profiles.cursor,model:b.cursorModel}:null);
        const other=companion?await bindModelVision(companion,validateModel({...companion,mode:companionMode}),{probe:false}):null;
        const ready=!agent.activeId()&&await subscriptionReady(cfg.mode,signal);
        const active=ready&&!agent.activeId();
        profiles[cfg.mode]=cfg;
        if(other)profiles[companionMode]=other;
        write('modelProfiles',profiles);
        if(active)activateModel(cfg);
        emit();
        return send(res,200,{ok:true,active});
      }
      if(agent.activeId())throw Error('先暂停正在执行的任务，再切换模型。');
      if(typeof b.apiKey==='string') {
        const key=b.apiKey.trim();
        if(key.length>8000||/[\x00-\x1f\x7f]/.test(key))throw Error('API 密钥无效');
        if(key&&cfg.mode==='remote') {
          fs.writeFileSync(keyPath+'.new',key,{mode:0o600});fs.renameSync(keyPath+'.new',keyPath);
          write('keyBase',cfg.base);
        } else if(b.clearKey===true && cfg.mode==='remote') {fs.rmSync(keyPath,{force:true});write('keyBase',null);}
      }
      activateModel(cfg);profiles[cfg.mode]=cfg;write('modelProfiles',profiles);emit();
      return send(res,200,{ok:true,active:true});
    }
    if(m==='POST'&&p==='/api/model/vision'){
      const b=await json(req),config=validateModel(b);
      const key=configuredKey(config,b),capability=await detectModelVision(config,key,{retry:b.retry===true});
      refreshActiveVision(config,key,capability);
      return send(res,200,{...capability,enabled:visionEnabled(visionPreference(b),capability)});
    }
    if(m==='POST'&&p==='/api/model/test') {
      const b=await json(req), cfg=validateModel(b);
      const key=cfg.mode==='remote'?(String(b.apiKey??'').trim()||modelKey(cfg)):'';
      if(cfg.model) {
        const data=await requestModel(cfg,key,'chat/completions',{model:cfg.model,stream:false,messages:[{role:'user',content:'回复 OK，不需要任何其他信息。'}]},requestSignal(res));
        if(typeof data.choices?.[0]?.message?.content!=='string')throw Error('模型没有返回兼容的文本响应');
        return send(res,200,{message:'模型调用成功',output:data.choices[0].message.content.slice(0,120)});
      }
      const data=await callModel(cfg,key,'models');
      return send(res,200,{message:'可以连接模型服务',models:(Array.isArray(data.data)?data.data:[]).map(x=>x.id).filter(x=>typeof x==='string').slice(0,70)});
    }
    if(m==='POST'&&p==='/api/vm/import'){
      throw Error('请使用内置的 Debian 或 Kali Linux；镜像导入入口已关闭');
    }
    if(m==='POST'&&p==='/api/vm') {
      const b=await json(req);
      if(b.op==='create'){
        const vmId=await pool.create(b.name,b.kind);
        emit();return send(res,200,{ok:true,vmId});
      }
      const entry=pool.need(b.vmId),{vm}=entry;
      switch(b.op) {
        case 'configure':
          pool.configure(entry,b.config??entry.config);
          break;
        case 'start':
        case 'install':
          if(b.op==='install'&&!vm.installer)throw Error('这台虚拟机没有内置安装镜像');
          await pool.start(entry,b.config??entry.config,{installer:b.op==='install'});
          vm.bootPromise.then(()=>{stayAwake();emit();});
          break;
        case 'stop':
        case 'force': {
          if(entry.stopping||entry.launching||vm.starting)throw Error('请等待虚拟机切换状态完成');
          const hasSession=agent.reservations().some(t=>t.vm_id===entry.id);
          if(hasSession&&b.op==='stop')throw Error('请先暂停绑定这台虚拟机的会话，再关机。');
          if(hasSession)agent.pauseForDesktop(entry.id);
          entry.stopping=true;emit();
          try{
            await vm.stop(b.op==='force');
            entry.write('autoboot',false);
            clearDesktop(entry);
          }finally{entry.stopping=false;emit();}
          break;
        }
        case 'network':
          if(!vm.managed&&!vm.browserBridge)throw Error('此虚拟机没有联网适配器');
          entry.config={...entry.config,network:b.enabled===true};entry.write('vmConfig',entry.config);
          if(!entry.config.network&&(vm.browserBridge||entry.read('provisioned',false)))entry.disconnect();
          break;
        case 'awake':
          entry.config={...entry.config,awake:b.enabled===true};entry.write('vmConfig',entry.config);stayAwake();
          break;
        case 'remove':
          pool.remove(entry,agent);
          break;
        default:throw Error('未知虚拟机操作');
      }
      emit();return send(res,200,{ok:true});
    }
    if(m==='POST'&&p==='/api/desktop') {
      const b=await json(req),entry=pool.need(b.vmId);
      if(!isClient(b.client))throw Error('当前页面标识无效');
      if(b.op==='take') {
        if(!entry.vm.running||entry.stopping)throw Error('虚拟机没有运行');
        if(entry.owner&&entry.owner!==b.client)throw Error('其他页面已接管这台虚拟机');
        entry.owner=b.client;entry.expires=Date.now()+33_000;agent.pauseForDesktop(entry.id);
      } else if(b.op==='release') {
        if(entry.owner!==b.client)throw Error('本页面没有接管');
        entry.textInput?.abort();
        entry.owner='';
      } else if(b.op==='ping') {
        if(entry.owner===b.client)entry.expires=Date.now()+33_000;
        return send(res,200,{ok:true});
      } else if(b.op==='text') {
        const allowed=()=>{
          if(entry.owner!==b.client||entry.expires<=Date.now())throw Error('请先接管这台虚拟机');
          if(!entry.vm.ready||entry.stopping||agent.activeId(entry.id))throw Error('请等待虚拟机完成接管');
          if(!entry.vm.managed)throw Error('这台虚拟机尚未连接文字输入接口');
        };
        allowed();
        if(typeof b.text!=='string'||!b.text||b.text.length>12000||b.text.includes('\0'))throw Error('文字长度须为 1–12000 字符');
        if(entry.textInput)throw Error('上一段文字还在输入，请稍后再试');
        const controller=new AbortController();
        entry.textInput=controller;
        const signal=AbortSignal.any([requestSignal(res),controller.signal]);
        try{
          const observed=await entry.vm.desktopState(signal);
          allowed();
          const r=await entry.vm.desktopInput({action:'type',text:b.text,observed},signal);
          if(r.code!==0)throw Error(r.stderr?.trim()||'虚拟机文字输入失败');
        }finally{if(entry.textInput===controller)entry.textInput=null;}
        return send(res,200,{ok:true});
      } else throw Error('未知桌面操作');
      emit();return send(res,200,{ok:true});
    }
    if(m==='POST'&&p==='/api/task-groups'){
      const b=await json(req);
      if(b.op==='create'&&!b.vmId)throw Error('请先选择虚拟机');
      if(b.vmId!==undefined)pool.need(b.vmId);
      return send(res,200,agent.library.grouping(b));
    }
    if(m==='POST'&&p==='/api/tasks/batch')return send(res,200,agent.library.manageBatch(await json(req)));
    if(m==='POST'&&p==='/api/tasks') {
      const b=await json(req);
      if(typeof b.vmId!=='string'||!b.vmId)throw Error('请先选择虚拟机');
      const entry=pool.need(b.vmId);
      const goal=String(b.goal??'').trim();
      if(!goal||goal.length>6000)throw Error('请输入 1–6000 字的任务');
      if(!modelConfig.model)throw Error('请先保存模型设置');
      if(entry.owner||entry.stopping)throw Error('请先交还虚拟机或等待关机完成');
      const id=randomUUID();
      agent.submit(id,goal,b.mode??'chat',entry.id);
      return send(res,201,{id});
    }
    const task=/^\/api\/tasks\/([a-z0-9-]{36})$/.exec(p);
    if(task&&m==='GET') {
      const row=agent.get(task[1]);
      if(!row)return send(res,404,{error:'找不到任务'});
      const {context_observation,context_route,wake_observation,...publicTask}=row;
      return send(res,200,{task:publicTask,context:agent.contextStatus(row),events:agent.timeline(row),...agent.messages(task[1])});
    }
    const receipts=/^\/api\/tasks\/([a-z0-9-]{36})\/receipts$/.exec(p);
    if(receipts&&m==='GET'){
      if(!agent.get(receipts[1]))return send(res,404,{error:'找不到任务'});
      const query=u.searchParams.get('query')??'',before=Number(u.searchParams.get('before')??Number.MAX_SAFE_INTEGER);
      const receipt=u.searchParams.has('receipt')?Number(u.searchParams.get('receipt')):undefined;
      if(query.length>180||!Number.isSafeInteger(before)||before<1||receipt!==undefined&&(!Number.isSafeInteger(receipt)||receipt<1))
        throw Error('回执筛选条件无效');
      const items=agent.context.recall(receipts[1],{query,before,receipt});
      return send(res,200,{items,nextBefore:items.length===5?items.at(-1).id:null});
    }
    const messages=/^\/api\/tasks\/([a-z0-9-]{36})\/messages$/.exec(p);
    if(messages&&m==='GET') {
      if(!agent.get(messages[1]))return send(res,404,{error:'找不到任务'});
      const before=Number(u.searchParams.get('before')??Number.MAX_SAFE_INTEGER);
      if(!Number.isSafeInteger(before)||before<1)throw Error('消息页码无效');
      return send(res,200,agent.messages(messages[1],before));
    }
    if(messages&&m==='POST') {
      const b=await json(req),text=typeof b.text==='string'?b.text.trim():'';
      if(!text||text.length>6000)throw Error('请输入 1–6000 字的消息');
      agent.followup(messages[1],text);
      return send(res,201,{ok:true});
    }
    if(task&&m==='POST') {
      const b=await json(req);
      if(Object.hasOwn(b,'vmId')||Object.hasOwn(b,'vm_id'))throw Error('会话已创建，绑定的虚拟机不能更换');
      if(hasLibraryOp(b.op)){agent.library.manage(task[1],b);return send(res,200,{ok:true});}
      if(b.op==='review'){
        if(!Number.isSafeInteger(b.receipt)||b.receipt<1)throw Error('动作回执无效');
        agent.reviewAction(task[1],b.receipt,b.outcome);
        return send(res,200,{ok:true});
      }
      if(b.extra!=null&&(typeof b.extra!=='string'||b.extra.length>5500))throw Error('补充说明过长');
      agent.control(task[1],b.op,b.extra?.trim());
      return send(res,200,{ok:true});
    }
    if(p==='/api/files'&&m==='GET') {
      const {vm}=pool.need(u.searchParams.get('vm')??defaultVM);
      if(!vm.ready)throw Error('虚拟机尚未就绪');
      const target=guestPath(u.searchParams.get('path')??vm.outputPath);
      const offset=Number(u.searchParams.get('offset')??0);
      if(!Number.isSafeInteger(offset)||offset<0)throw Error('无效的目录页');
      return send(res,200,await listGuestFiles(vm,target,offset,requestSignal(res)));
    }
    if(p==='/api/files/upload'&&m==='POST') {
      const {vm}=pool.need(u.searchParams.get('vm')??defaultVM);
      if(!vm.ready)throw Error('虚拟机尚未就绪');
      const name=safeFilename(u.searchParams.get('name'));
      const length=Number(req.headers['content-length']);
      if(!Number.isInteger(length)||length<0||length>fileLimit)throw Error('单个上传文件不得超过 100 MB');
      const r=await vm.ssh(`umask 077; f=$(mktemp) || exit 1; trap 'rm -f "$f"' EXIT; cat > "$f" && mv -T -- "$f" ${quote(vm.inboxPath+'/'+name)}`,{input:req,timeout:120_000});
      if(r.code!==0)throw Error(r.stderr||'上传失败');
      return send(res,200,{ok:true});
    }
    if(p==='/api/files/download'&&m==='GET') {
      const {vm}=pool.need(u.searchParams.get('vm')??defaultVM);
      if(!vm.ready)throw Error('虚拟机尚未就绪');
      const requested=u.searchParams.get('path');
      const target=requested===null?vm.outputPath+'/'+safeFilename(u.searchParams.get('name')):guestPath(requested);
      const filename=encodeURIComponent(path.posix.basename(target)).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
      const data=await downloadGuestFile(vm,target,requestSignal(res));
      if(res.destroyed)return;
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':data.length,
        'Content-Disposition':"attachment; filename*=UTF-8''"+filename}).end(data);
      return;
    }
    if(m==='GET'&&p==='/api/desktop/screenshot'){
      const {vm}=pool.need(u.searchParams.get('vm')??defaultVM),name=u.searchParams.get('name');
      if(!browserImageName.test(name)&&!desktopImageName.test(name))throw Error('无效的截图');
      const data=await fsp.readFile(path.join(vm.dir,'desktop-screenshots',name));
      res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':data.length,'Content-Disposition':'attachment; filename="'+name+'"'});
      res.end(data);return;
    }
    const picture=/^\/api\/tasks\/([a-z0-9-]{36})\/screenshot$/.exec(p);
    if(m==='GET'&&picture){
      const eventId=Number(u.searchParams.get('event'));
      if(!Number.isSafeInteger(eventId)||eventId<1)throw Error('截图回执无效');
      const row=db.prepare(`SELECT t.vm_id,e.detail FROM events e JOIN tasks t ON t.id=e.task
        WHERE t.id=? AND e.id=? AND e.kind='screenshot'`).get(picture[1],eventId);
      if(!row)return send(res,404,{error:'找不到这条截图回执'});
      const {vm}=pool.need(row.vm_id),location=JSON.parse(row.detail).path,max=4_000_000;
      const name=typeof location==='string'?path.posix.basename(location):'';
      let data;
      if(vm.managed&&location===vm.outputPath+'/screenshots/'+name&&/^desktop-[A-Za-z0-9-]+\.jpg$/.test(name)){
        if(!vm.ready)throw Error('启动虚拟机后可以查看这张截图');
        data=await downloadGuestFile(vm,location,requestSignal(res),max);
      }else if(location==='desktop-screenshots/'+name&&(browserImageName.test(name)||desktopImageName.test(name))){
        const shot=path.join(vm.dir,'desktop-screenshots',name);
        if((await fsp.stat(shot)).size>max)throw Error('截图超出读取上限');
        data=await fsp.readFile(shot);
      }else throw Error('截图路径无效');
      if(data.length>max||data[0]!==255||data[1]!==216||data.at(-2)!==255||data.at(-1)!==217)throw Error('截图格式无效或已损坏');
      if(!res.destroyed)res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':data.length,
        'Content-Disposition':'inline; filename="'+name+'"'}).end(data);
      return;
    }
    send(res,404,{error:'找不到页面'});
  } catch(e){if(!res.headersSent&&!res.destroyed)send(res,400,{error:e.message});else if(!res.destroyed)res.destroy();}
});
server.on('upgrade',(req,socket,head)=>{
  let entry;
  try{
    const u=new URL(req.url,origin);
    if(req.headers.host===host+':'+port&&req.headers.origin===origin&&u.pathname==='/vnc')entry=pool.need(u.searchParams.get('vm')??defaultVM);
  }catch{}
  if(!entry?.vm.running||entry.stopping){
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');return;
  }
  const {vm}=entry;
  viewers.handleUpgrade(req,socket,head,ws=>{
    ws.vmId=entry.id;
    const peer=net.createConnection(vm.vncEndpoint);
    const close=()=>{peer.destroy();if(ws.readyState<2)ws.close();};
    ws.on('error',close);ws.on('close',close);
    peer.on('error',close);peer.on('close',close);
    peer.on('data',data=>{
      if(ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<12_000_000)ws.send(data,{binary:true},e=>{if(e)close();});
      else close();
    });
    ws.on('message',(data,binary)=>{
      if(!binary||peer.writableLength>4_000_000){close();return;}
      peer.write(data);
    });
  });
});
agent=new Agent(db,pool.need().vm,{config:()=>modelConfig,key:modelKey,state:{owner:id=>pool.machines.get(id)?.owner},
  emit,requestModel,emitActivity,resolveVM:id=>{const e=pool.machines.get(id);return e&&!e.stopping?e.vm:null;}});
const previousModel=modelConfig;
let preparingVision=true;
void bindModelVision(previousModel,validateModel(previousModel),{saved:true}).then(startupModel=>{
  if(modelConfig!==previousModel)return;
  if(startupModel.vision!==previousModel.vision||startupModel.visionMode!==previousModel.visionMode){
    profiles[startupModel.mode]=startupModel;write('modelProfiles',profiles);activateModel(startupModel);emit();
  }
}).catch(e=>console.error('Image input check:',e.message)).finally(()=>{preparingVision=false;});
await poll();
for(const entry of pool.machines.values()){
  if((entry.vm.managed||entry.vm.browserBridge)&&entry.vm.running)await pool.proxyPort(entry).catch(e=>console.error('VM proxy:',e.message));
  else if(!entry.vm.running&&entry.read('autoboot',false)){
    await pool.start(entry,entry.config).catch(e=>{entry.vm.error=e.message;});
    entry.vm.bootPromise?.then(()=>{stayAwake();emit();});
  }
}
await new Promise((resolve,reject)=>server.once('error',reject).listen(port,host,resolve));
console.log('Local Robot:',origin);
setInterval(()=>void poll(),3200);
setInterval(()=>{if(!preparingVision)void agent.tick().catch(e=>console.error('Agent:',e.message));},850);
setInterval(()=>{
  for(const e of pool.machines.values())if(e.owner&&Date.now()>e.expires){e.textInput?.abort();e.owner='';emit();}
},2000);
let shuttingDown=false;
async function shutdown(){
  if(shuttingDown)return;
  shuttingDown=true;
  const kali=pool.need('kali').vm;
  pool.installerDownload.abort();
  for(const entry of pool.machines.values())entry.vm.closeTerminal();
  if(keepAwake)keepAwake.kill();
  for(const provider of ['codex','cursor'])subscription.cancelLogin(provider);
  if(kali.starting)await Promise.race([kali.bootPromise,new Promise(resolve=>setTimeout(resolve,1500))]);
  if(process.platform==='win32')await Promise.all([...pool.machines.values()].filter(e=>e.vm.running).map(e=>e.vm.stop().catch(()=>e.vm.stop(true)).catch(()=>{})));
  process.exit(0);
}
for(const sig of ['SIGTERM','SIGINT'])process.once(sig,shutdown);
if(process.platform==='win32'){process.stdin.setEncoding('utf8');let control='';process.stdin.on('data',data=>{control+=data;if(control.includes('shutdown\n'))void shutdown();});}
