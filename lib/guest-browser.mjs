import http from 'node:http';
import {WebSocket} from 'ws';
import {readPage} from './browser-reading.mjs';

const sites=new Set(['en.wikipedia.org','zh.wikipedia.org','developer.mozilla.org','www.debian.org','docs.python.org','example.org']);
const assets=new Set(['upload.wikimedia.org','www.wikimedia.org','static-maps.wikimedia.org']);
export const browserProxyHost=host=>sites.has(host)||assets.has(host);
const publicPage=value=>{
  try{
    const u=new URL(value);
    if(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&sites.has(u.hostname)&&u.href.length<=1800)return u.href;
  }catch{}
  return null;
};
const docSearch=(query,language)=>'https://'+(language==='zh'?'zh':'en')+'.wikipedia.org/w/index.php?'+new URLSearchParams({search:query});
const output=(code,value)=>({code,stdout:Buffer.from(typeof value==='string'?value:JSON.stringify(value)),stderr:'',truncated:false});
export const guestBrowserActions=new Set(['open','search','inspect','click','scroll','find','capture']);
const connection=(socketPath,url,method,signal,timeout)=>new Promise((resolve,reject)=>{
  const request=http.request({socketPath,path:url,method,signal,headers:{host:'localhost',connection:'close'}},res=>{
    res.resume();
    resolve(res.statusCode===204);
  });
  request.on('error',reject);
  request.setTimeout(timeout,()=>request.destroy(Error('应用连接超时')));
  request.end();
});

export async function probeGuestBrowser(socketPath){
  if(!socketPath)return false;
  return connection(socketPath,'/health','GET',undefined,850).catch(()=>false);
}

class FirefoxSession {
  constructor(socketPath,id){
    this.id=0;this.pending=new Map();
    // A 4 MB JPEG needs about 5.34 MB when encoded in a BiDi JSON reply.
    this.ws=new WebSocket('ws+unix:'+socketPath+':/session'+(id?'/'+id:''),{headers:{host:'127.0.0.1:9222'},handshakeTimeout:4000,maxPayload:5_350_000});
    this.opened=new Promise((resolve,reject)=>{
      this.ws.once('open',resolve);
      this.ws.once('error',reject);
      this.ws.once('close',()=>reject(Error('浏览器连接关闭')));
    });
    this.ws.on('message',data=>{
      let message;
      try{message=JSON.parse(data.toString());}catch{this.close();return;}
      const cb=this.pending.get(message.id);
      if(cb)cb(message.type==='success'?null:Object.assign(Error(String(message.message??'Firefox 请求未完成')),{code:message.error}),message.result);
    });
    const ping=setInterval(()=>{if(this.valid())this.ws.ping();},20_000).unref();
    this.ws.on('close',()=>{clearInterval(ping);for(const cb of this.pending.values())cb(Error('浏览器连接关闭'));});
  }
  valid(){return this.ws.readyState===WebSocket.OPEN;}
  close(){this.ws.terminate();}
  call(method,params,signal,timeout=5500){
    return new Promise((resolve,reject)=>{
      if(signal?.aborted){reject(signal.reason);return;}
      const id=++this.id;
      const done=(error,result)=>{
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
        this.pending.delete(id);
        if(error)reject(error);else resolve(result);
      };
      const abort=()=>{done(signal.reason);this.close();};
      const timer=setTimeout(()=>{done(Error('Firefox 动作超时'));this.close();},timeout);
      signal?.addEventListener('abort',abort,{once:true});
      this.pending.set(id,done);
      this.ws.send(JSON.stringify({id,method,params}),e=>{if(e)done(e);});
    });
  }
}

const sessions=new WeakMap();
export function disconnectGuestBrowser(vm){sessions.get(vm)?.close();sessions.delete(vm);}
const stateScript=`(() => {
const content=document.querySelector('#mw-content-text')||document.querySelector('main')||document.body;
return JSON.stringify({
  url:location.href,
  title:document.title,
  text:(content?.innerText||'').trim().slice(0,3300),
  links:Array.from(content?.querySelectorAll('a[href]')||[]).filter(
    a=>a.getClientRects().length && a.innerText.trim() && a.href.startsWith('https://')
  ).slice(0,100).map(a=>({name:a.innerText.trim().slice(0,300),url:a.href}))
});
})()`;

async function connect(vm,signal,allowStart){
  let session=sessions.get(vm);
  if(session?.valid())return session;
  if(allowStart){
    if(!await connection(vm.browserPath,'/start','POST',signal,12_000))throw Error('来宾 Firefox 未启动');
  }
  const sessionID=vm.read('firefoxSessionId','');
  const validID=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id);
  const open=async id=>{
    signal?.throwIfAborted();
    const next=new FirefoxSession(vm.browserPath,id);
    const abort=()=>next.close();
    signal?.addEventListener('abort',abort,{once:true});
    try{
      await next.opened;
      if(id)await next.call('session.status',{},signal);
      else{
        const result=await next.call('session.new',{capabilities:{alwaysMatch:{webSocketUrl:true}}},signal);
        if(!validID(result.sessionId))throw Error('Firefox 未返回有效会话');
        vm.write('firefoxSessionId',result.sessionId);
        vm.write('firefoxContextId','');
      }
      sessions.set(vm,next);
      return next;
    }catch(e){next.close();throw e;}
    finally{signal?.removeEventListener('abort',abort);}
  };
  if(validID(sessionID)){
    try{return await open(sessionID);}
    catch(e){if(signal?.aborted)throw e;}
  }
  if(!allowStart)throw Error('任务 Firefox 还没有可读取的标签页，请先打开网页。');
  try{return await open('');}
  catch(e){
    if(signal?.aborted||!/Maximum number of active sessions/i.test(e.message))throw e;
    if(!await connection(vm.browserPath,'/restart','POST',signal,16_000))throw e;
    return await open('');
  }
}

async function page(session,context,signal){
  const result=await session.call('script.evaluate',{expression:stateScript,target:{context,sandbox:'VeyrunReader'},awaitPromise:false},signal);
  if(result.type!=='success'||result.result?.type!=='string')throw Error('无法读取当前页面');
  const info=JSON.parse(result.result.value);
  if(info.url!=='about:blank'&&!publicPage(info.url))throw Error('当前页面跳到了未接入的站点');
  return {...info,links:info.links.filter(link=>publicPage(link.url)).slice(0,35)};
}
async function readCurrent(session,context,signal,action){
  const options=action.op==='find'?{find:action.query}:{scroll:action.pages*(action.direction==='up'?-1:1)};
  const sitesJSON=JSON.stringify([...sites]);
  const command=`(() => {
    if(location.protocol!=='https:'||location.port||location.username||location.password||!${sitesJSON}.includes(location.hostname))return '';
    return JSON.stringify({url:location.href,title:document.title,operation:${JSON.stringify(action.op)},...(${readPage.toString()})(${JSON.stringify(options)})});
  })()`;
  const result=await session.call('script.evaluate',{expression:command,target:{context,sandbox:'VeyrunReader'},awaitPromise:false},signal);
  if(result.type!=='success'||!result.result?.value)throw Error('请先在任务 Firefox 中打开受支持的资料网页。');
  return JSON.parse(result.result.value);
}

export async function captureGuestBrowser(vm,signal){
  const context=vm.read('firefoxContextId','');
  if(!context)throw Error('任务 Firefox 还没有打开网页');
  const session=await connect(vm,signal,false);
  const getPageUrl=async()=>publicPage((await session.call('browsingContext.getTree',{root:context,maxDepth:0},signal)).contexts[0]?.url);
  const url=await getPageUrl();
  if(!url)throw Error('请先打开受支持的资料网页');
  const result=await session.call('browsingContext.captureScreenshot',
    {context,origin:'viewport',format:{type:'image/jpeg',quality:0.65}},signal,8500);
  if(await getPageUrl()!==url)throw Error('截图时页面发生了跳转，请重试');
  if(typeof result.data!=='string'||result.data.length>5_333_336)throw Error('网页截图超出读取上限');
  return Buffer.from(result.data,'base64');
}

export async function runGuestBrowser(vm,action,signal){
  let dispatched=false;
  try{
    if(action.op==='capture')return {code:0,jpeg:await captureGuestBrowser(vm,signal)};
    let target=action.op==='open'?publicPage(action.url):action.op==='search'?docSearch(action.query,action.language):null;
    if(action.op==='open'&&!target)return output(1,'可打开维基百科、MDN、Debian 官网、Python 文档或 example.org 的 HTTPS 页面。');
    if(!guestBrowserActions.has(action.op)||action.op==='click'&&(action.role!=='link'||!action.name))
      return output(1,'Firefox 支持打开、搜索、查看页面、滚动、查找文字、截取网页和按名称打开链接。');
    const network=vm.read('vmConfig',{}).network;
    if(['open','search','click'].includes(action.op)&&!network)return output(1,'此虚拟机的浏览器联网已关闭。');
    const session=await connect(vm,signal,Boolean(target));
    let context=vm.read('firefoxContextId','');
    if(!context&&target){
      ({context}=await session.call('browsingContext.create',{type:'tab'},signal));
      vm.write('firefoxContextId',context);
    }
    if(!context)return output(1,'任务 Firefox 还没有打开网页。');
    if(action.op==='scroll'||action.op==='find'){
      if(action.op==='scroll')await session.call('browsingContext.activate',{context},signal);
      dispatched=action.op==='scroll';
      return output(0,await readCurrent(session,context,signal,action));
    }
    if(action.op==='click'){
      const current=await page(session,context,signal),links=current.links.filter(l=>l.name===action.name);
      if(links.length!==1&&action.index==null)return output(1,{...current,notice:'找不到唯一匹配的链接，请检查名称或指定 index。'});
      target=publicPage(links[(action.index??1)-1]?.url);
      if(!target)return output(1,{...current,notice:'未找到匹配的链接。'});
    }
    if(target){
      await session.call('browsingContext.activate',{context},signal);
      dispatched=true;
      await session.call('browsingContext.navigate',{context,url:target,wait:'interactive'},signal,20_000);
    }
    return output(0,await page(session,context,signal));
  }catch(e){
    if(e.code==='no such frame'){
      vm.write('firefoxContextId','');
      return output(1,'任务标签页已关闭。请用打开或搜索重新建立标签页。');
    }
    return output(dispatched?null:1,String(e.message??e).slice(0,400));
  }
}
