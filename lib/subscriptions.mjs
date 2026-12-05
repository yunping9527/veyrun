import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import {StringDecoder} from 'node:string_decoder';
import {run} from './vm.mjs';
import {actionPreview} from './model-stream.mjs';
import {isContextOverflow,providerError} from './task-errors.mjs';

const home=os.homedir();
const appCodex='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
const safePath='/usr/bin:/bin:/usr/sbin:/sbin';
const cliEnv=()=>({HOME:home,PATH:safePath,LANG:'en_US.UTF-8'});
const cursorEnv=()=>({...cliEnv(),PATH:'/opt/homebrew/bin:/usr/local/bin:'+safePath,NO_COLOR:'1'});
const loginTimeout=300_000;
const authOptions=['-c','cli_auth_credentials_store="file"','-c','forced_login_method="chatgpt"'];
const isolationOptions=['-c','web_search="disabled"','-c','mcp_servers={}','-c','project_doc_max_bytes=0','--disable','shell_tool','--disable','hooks',
  '--disable','plugins','--disable','apps','--disable','browser_use','--disable','browser_use_external'];
const seatbelt='/usr/bin/sandbox-exec';

async function attachImage(cwd,config,messages){
  if(!config.vision)return [];
  for(const {content} of messages){
    if(!Array.isArray(content))continue;
    for(const block of content){
      if(block.type!=='image_url')continue;
      const data=block.image_url?.url?.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/)?.[1];
      if(!data||data.length>5_333_336)continue;
      const bytes=Buffer.from(data,'base64');
      if(bytes.length>4_000_000||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)continue;
      const file=path.join(cwd,'virtual-desktop.jpg');
      await fs.writeFile(file,bytes,{mode:0o600,flag:'wx'});
      return ['--image',file];
    }
  }
  return [];
}

function unavailable(message,status=401){
  const error=Error(message);
  error.status=status;
  return error;
}
async function find(candidates){
  for(const item of candidates){
    const bin=await fs.realpath(item).catch(()=>null);
    if(bin&&await fs.access(bin,constants.X_OK).then(()=>true,()=>false))return bin;
  }
  return null;
}
function profileRules(bin,privateDir,cwd,{readFiles=[],readTrees=[],executables=[]}={}){
  const literal=v=>'(literal '+JSON.stringify(v)+')';
  const tree=v=>'(subpath '+JSON.stringify(v)+')';
  return `(version 1)
 (allow default)
 (deny process-exec (with no-log))
 (allow process-exec ${[bin,...executables].map(literal).join(' ')})
 (deny file-read-data ${[...new Set([home,'/Users','/Volumes','/private/tmp','/private/var/folders'])].map(tree).join(' ')} (with no-log))
 (allow file-read-data ${[bin,...readFiles].map(literal).join(' ')} ${[privateDir,cwd,...readTrees].map(tree).join(' ')})
 (deny file-write* (with no-log))
 (allow file-write* ${tree(privateDir)} ${tree(cwd)} ${literal('/dev/null')})`;
}
function codexOutput(stdout){
  let result='';
  for(const line of stdout.toString().split('\n')){
    let entry;
    try{entry=JSON.parse(line);}catch{continue;}
    if(entry.type==='turn.failed'){
      const error=String(entry.error?.message??'');
      if(isContextOverflow(entry.error?.code,error))throw providerError(400,{code:'context_length_exceeded'});
      if(/quota|usage limit|rate limit|too many requests/i.test(error))
        throw unavailable('Codex 暂时达到订阅用量限制。',429);
      if(/unauthoriz|401|403|authenticat|expired token/i.test(error))
        throw unavailable('Codex 订阅登录已失效，请重新登录。');
      throw Error('Codex 没有完成推理，请检查订阅、网络或模型配置。');
    }
    if(entry.type==='item.completed'&&entry.item?.type==='agent_message')result=entry.item.text;
  }
  return result;
}
function jsonEvents(handle){
  const decoder=new StringDecoder('utf8');
  let carry='';
  return (chunk,channel)=>{
    if(channel!=='stdout')return;
    const lines=(carry+decoder.write(chunk)).split('\n');carry=lines.pop().slice(-1_000_000);
    for(const line of lines){
      let entry;
      try{entry=JSON.parse(line);}catch{continue;}
      handle(entry);
    }
  };
}
function codexApp(invoke,{signal,timeout,onEntry}){
  const input=new PassThrough(),decoder=new StringDecoder('utf8');
  const send=(id,method,params)=>input.write(JSON.stringify({id,method,params})+'\n');
  let pending='',finished=false;
  const finish=()=>{if(!finished){finished=true;input.end();}};
  send(1,'initialize',{clientInfo:{name:'veyrun',version:'0.1.0'}});
  return invoke([...isolationOptions,...authOptions,'app-server','--listen','stdio://'],{
    input,signal,timeout,max:1_500_000,
    onOutput(chunk,channel){
      if(channel!=='stdout'||finished)return;
      pending+=decoder.write(chunk);
      if(pending.length>1_500_000){finish();return;}
      for(let i;!finished&&(i=pending.indexOf('\n'))>=0;){
        const line=pending.slice(0,i);pending=pending.slice(i+1);
        let entry;
        try{entry=JSON.parse(line);}catch{continue;}
        if(entry.id===1){
          if(!entry.result){finish();continue;}
          send(undefined,'initialized');
        }
        onEntry(entry,send,finish);
      }
    }
  });
}
async function codexCatalog(invoke,signal){
  let result;
  const response=await codexApp(invoke,{signal,timeout:12_000,onEntry(entry,send,finish){
    if(entry.id===1)send(2,'model/list',{includeHidden:false,limit:70});
    if(entry.id===2){result=entry.result;finish();}
  }});
  if(response.code!==0||response.truncated||!Array.isArray(result?.data))throw Error('暂时无法读取 Codex 模型列表');
  const models=new Map();
  for(const entry of result.data.slice(0,70)){
    const id=entry?.model;
    if(typeof id!=='string'||!(/^[a-z0-9][a-z0-9_.-]{0,100}$/i.test(id))||entry?.hidden)continue;
    const efforts=Array.isArray(entry.supportedReasoningEfforts)?entry.supportedReasoningEfforts.flatMap(option=>{
      const effort=option?.reasoningEffort;
      return typeof effort==='string'&&/^[a-z][a-z0-9_-]{0,30}$/.test(effort)?[effort]:[];
    }):[];
    const defaultEffort=efforts.includes(entry.defaultReasoningEffort)?entry.defaultReasoningEffort:undefined;
    models.set(id,{id,label:typeof entry.displayName==='string'?(entry.displayName.trim().slice(0,100)||id):id,efforts,defaultEffort,
      default:entry.isDefault===true,
      ...(Array.isArray(entry.inputModalities)?{vision:entry.inputModalities.includes('image')}:{})});
  }
  return [...models.values()];
}
function authLink(value,host,pathname){
  try{
    const url=new URL(value);
    if(url.origin===`https://${host}`&&url.pathname===pathname&&!url.username&&!url.password&&!url.hash)return url.href;
  }catch{}
  return null;
}
async function codexLogin(invoke,publish,signal){
  let id,success=false;
  const r=await codexApp(invoke,{signal,timeout:loginTimeout,onEntry(entry,send,finish){
    if(entry.id===1)send(2,'account/login/start',{type:'chatgpt'});
    if(entry.id===2){
      const data=entry.result,url=authLink(data?.authUrl,'auth.openai.com','/oauth/authorize');
      if(data?.type!=='chatgpt'||typeof data.loginId!=='string'||!url){finish();return;}
      id=data.loginId;publish(url);
    }
    if(id&&entry.method==='account/login/completed'&&entry.params?.loginId===id){
      success=entry.params.success===true;finish();
    }
  }});
  return !r.truncated&&success;
}
async function cursorCommand(invoke,exe,args,options={}){
  const cwd=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'veyrun-cursor-'));
  const {env,...rest}=options;
  try{return await invoke(exe,args,{timeout:8000,max:12_000,...rest,cwd,env:{...cursorEnv(),...env}});}
  finally{await fs.rm(cwd,{recursive:true,force:true});}
}
const isCursorTool=entry=>entry?.type==='tool_call'||entry?.type==='assistant'&&Array.isArray(entry.message?.content)&&entry.message.content.some(x=>x?.type==='tool_use');
const cursorToolError=()=>unavailable('Cursor 尝试调用自身工具。任务只接受由虚拟机执行的动作。',422);
function cursorResponse(result,observed){
  let final=observed;
  for(const line of observed?[]:result.stdout.toString().split('\n')){
    let entry;
    try{entry=JSON.parse(line);}catch{continue;}
    if(isCursorTool(entry))throw cursorToolError();
    if(entry?.type==='result')final=entry;
  }
  if(result.code!==0||result.truncated&&!observed||final?.is_error||final?.subtype!=='success'||typeof final.result!=='string'||!final.result.trim()){
    const feedback=[result.stderr,final?.result,final?.error?.message,final?.error].filter(x=>typeof x==='string').join('\n');
    if(isContextOverflow(final?.error?.code??final?.code,feedback))throw providerError(400,{code:'context_length_exceeded'});
    if(/quota|usage limit|rate limit|too many requests|429/i.test(feedback))throw unavailable('Cursor 暂时达到订阅用量限制。',429);
    if(/not (?:logged|signed) in|unauthori[sz]ed|expired token|authentication required|401/i.test(feedback))throw unavailable('请先在订阅工具里登录 Cursor。');
    if(/image|vision|unknown option.*--image/i.test(feedback))throw providerError(422,{message:feedback});
    throw Error('Cursor 未返回可用的回复，请检查模型、登录或网络。');
  }
  return final.result;
}
export function parseCursorModels(output){
  const models=new Map();
  for(const line of output.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').split(/\r?\n/)){
    const match=line.match(/^([a-z0-9][a-z0-9_.-]{0,100})[ \t]+-[ \t]+([^\x00-\x1f]+)$/i);
    if(!match)continue;
    const [,id,label]=match;
    models.set(id,{id,label:label.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g,'').trim().slice(0,120)||id});
  }
  return [...models.values()].slice(0,1000);
}
async function cursorLogin(invoke,exe,publish,signal){
  let pending='',sent=false;
  const r=await cursorCommand(invoke,exe,['login'],{signal,timeout:loginTimeout,max:24_000,env:{NO_OPEN_BROWSER:'1'},onOutput(chunk){
    if(sent)return;
    pending+=chunk.toString();
    for(const raw of pending.match(/https:\/\/[^\s\u001b]+(?=\s|\u001b)/g)??[]){
      const url=authLink(raw,'cursor.com','/loginDeepControl');
      if(url){sent=true;publish(url);return;}
    }
    pending=pending.slice(-8192);
  }});
  return r.code===0&&!r.truncated;
}
export function subscriptions(dataDir,{invokeCli=run}={}){
  const bin=()=>find([appCodex,'/opt/homebrew/bin/codex','/usr/local/bin/codex',path.join(home,'.local/bin/codex')]);
  const cursorBin=()=>find([path.join(home,'.local/bin/cursor-agent'),'/opt/homebrew/bin/cursor-agent','/usr/local/bin/cursor-agent']);
  const privateDir=path.join(dataDir,'subscription-codex');
  const logins=new Map();
  let codexModels,codexModelsAt=0,codexModelsRequest;
  async function codexWorkspace(fn){
    const exe=await bin();
    if(!exe)throw unavailable('未检测到本机 Codex CLI。');
    if(process.platform!=='darwin'||!await find([seatbelt]))throw unavailable('此电脑无法启用 Codex 的本机隔离。');
    await fs.mkdir(privateDir,{mode:0o700,recursive:true});
    const account=await fs.realpath(privateDir);
    const cwd=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'veyrun-provider-'));
    const invoke=(args,opts)=>invokeCli(seatbelt,['-p',profileRules(exe,account,cwd),exe,...args],{...opts,cwd,
      env:{...cliEnv(),CODEX_HOME:account,TMPDIR:cwd}});
    try{return await fn(invoke,cwd);}finally{await fs.rm(cwd,{recursive:true,force:true});}
  }
  async function codexAuth(invoke,signal){
    const result=await invoke(['login',...authOptions,'status'],{signal,timeout:8000,max:4000});
    const output=result.stdout.toString()+'\n'+result.stderr;
    if(result.code===0&&/logged in using chatgpt/i.test(output))return 'chatgpt';
    if(/\bAPI key\b/i.test(output))return 'api';
    return /not logged in/i.test(output)?'login':'unavailable';
  }
  async function cursorWorkspace(fn){
    const exe=await cursorBin();
    if(!exe)throw unavailable('未检测到 Cursor CLI。');
    if(process.platform!=='darwin'||!await find([seatbelt]))throw unavailable('此电脑无法启用 Cursor 的本机隔离。');
    const bundle=path.dirname(exe),node=path.join(bundle,'node'),entry=path.join(bundle,'index.js');
    if(!await find([node])||!await fs.access(entry,constants.R_OK).then(()=>true,()=>false))
      throw unavailable('此 Cursor CLI 安装格式暂不支持隔离运行。');
    const cwd=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'veyrun-cursor-task-'));
    try{
      const keychain=path.join(home,'Library/Keychains/login.keychain-db');
      await fs.writeFile(path.join(cwd,'cli-config.json'),JSON.stringify({permissions:{allow:[],deny:['Read(*)','Read(**)','Read('+keychain+')','Write(*)','Shell(*)']}}),{mode:0o600});
      await fs.writeFile(path.join(cwd,'mcp.json'),'{"mcpServers":{}}',{mode:0o600});
      // Cursor's own login reads macOS Keychain through the system helper. It keeps that session;
      // Veyrun never copies tokens, and neither its normal config nor the user's workspace is exposed.
      const rules=profileRules(node,cwd,cwd,{executables:['/usr/bin/security'],readTrees:[bundle],
        readFiles:[keychain]});
      const invoke=(args,opts)=>invokeCli(seatbelt,['-p',rules,node,'--use-system-ca',entry,...args],{
        ...opts,cwd,env:{...cliEnv(),CURSOR_CONFIG_DIR:cwd,CURSOR_DATA_DIR:cwd,NODE_DISABLE_COMPILE_CACHE:'1',CI:'1',NO_COLOR:'1',TMPDIR:cwd}
      });
      return await fn(invoke,cwd);
    }finally{await fs.rm(cwd,{recursive:true,force:true});}
  }
  async function cursorAuth(invoke,signal){
    const r=await invoke(['status','--format','json'],{signal,timeout:8000,max:12_000});
    try{return r.code===0&&JSON.parse(r.stdout.toString()).isAuthenticated===true;}catch{return false;}
  }
  async function status(provider,signal){
    if(process.platform==='win32')return {state:'unsupported',taskReady:false};
    if(provider==='codex'){
      if(!await bin())return {state:'missing'};
      return {state:await codexWorkspace(invoke=>codexAuth(invoke,signal))};
    }
    if(provider!=='cursor')throw Error('未知订阅工具');
    const exe=await cursorBin();
    if(!exe)return {state:'missing'};
    const r=await cursorCommand(invokeCli,exe,['status','--format','json'],{signal});
    let account;
    try{account=JSON.parse(r.stdout.toString());}catch{}
    return {state:account?.isAuthenticated===true?'connected':account?.isAuthenticated===false?'login':'unavailable'};
  }
  async function performLogin(provider,publish,signal){
    if(provider==='codex')return codexWorkspace(async invoke=>{
      return await codexAuth(invoke,signal)==='chatgpt'||await codexLogin(invoke,publish,signal);
    });
    const exe=await cursorBin();
    if(!exe)throw Error('未检测到 Cursor CLI。');
    return (await status(provider,signal)).state==='connected'||await cursorLogin(invokeCli,exe,publish,signal);
  }
  function checkProvider(provider){if(!['codex','cursor'].includes(provider))throw Error('未知订阅工具');}
  return {
    status,
    async ready(provider,signal){
      if(provider==='cursor')return cursorWorkspace(invoke=>cursorAuth(invoke,signal));
      if(provider==='codex')return (await status(provider,signal)).state==='chatgpt';
      return false;
    },
    authState(provider){
      checkProvider(provider);
      return {state:logins.get(provider)?.state??'idle'};
    },
    cancelLogin(provider){
      checkProvider(provider);
      const flow=logins.get(provider);
      if(flow?.state==='pending'){flow.state='canceled';flow.controller.abort();}
      return {state:flow?.state??'idle'};
    },
    startLogin(provider){
      checkProvider(provider);
      const current=logins.get(provider);
      if(current?.state==='pending')return current.ready;
      const controller=new AbortController(),flow={state:'pending',controller};
      const {promise,resolve,reject}=Promise.withResolvers();
      flow.ready=promise;logins.set(provider,flow);
      const startup=setTimeout(()=>{
        controller.abort();reject(Error('未能及时打开授权页，请重试。'));
      },15_000);
      const publish=url=>{if(flow.state==='pending'){clearTimeout(startup);resolve({state:'pending',url});}};
      void performLogin(provider,publish,controller.signal).then(ok=>{
        if(flow.state==='canceled'){reject(Error('登录已取消。'));return;}
        flow.state=ok?'success':'failed';
        if(ok)resolve({state:'success'});
        else reject(Error('未能启动登录，请检查 CLI 与网络后重试。'));
      },()=>{
        if(flow.state==='canceled'){reject(Error('登录已取消。'));return;}
        flow.state='failed';reject(Error('未能启动登录，请检查 CLI 与网络后重试。'));
      }).finally(()=>{
        clearTimeout(startup);
        flow.ready=null;
      });
      return flow.ready;
    },
    async models(provider,signal){
      if(provider==='codex'){
        if(codexModels&&Date.now()-codexModelsAt<60_000)return codexModels;
        if(!codexModelsRequest)codexModelsRequest=codexWorkspace(invoke=>codexCatalog(invoke,signal)).then(models=>{
          codexModels=models;codexModelsAt=Date.now();return models;
        }).finally(()=>{codexModelsRequest=null;});
        return codexModelsRequest;
      }
      checkProvider(provider);
      const exe=await cursorBin();
      if(!exe)throw Error('未检测到 Cursor CLI。');
      const r=await cursorCommand(invokeCli,exe,['models'],{signal,timeout:12_000,max:400_000});
      const models=parseCursorModels(r.stdout.toString());
      if(r.code!==0||r.truncated||!models.length)throw Error('未能读取 Cursor 模型，请确认 CLI 已登录后重试。');
      return models;
    },
    async cursorImageSupport(){
      const exe=await cursorBin();
      if(!exe)return {transport:false};
      const build=path.basename(path.dirname(exe));
      // Some builds omit --image from --help. Trust the actual image
      // round-trip for capability and invalidate its cache on CLI upgrades.
      const {size,mtimeMs}=await fs.stat(exe);
      return {transport:true,build:JSON.stringify([build,size,mtimeMs])};
    },
    async complete(config,messages,signal,onProgress){
      if(config.mode==='cursor')return cursorWorkspace(async(invoke,cwd)=>{
        const images=await attachImage(cwd,config,messages);
        const text=messages.map(({role,content})=>role.toUpperCase()+':\n'+(Array.isArray(content)?content.filter(b=>b.type==='text').map(b=>b.text).join('\n'):content)).join('\n\n');
        const prompt='你是 Veyrun 的推理模型。不要调用自己的工具。只返回一条供 Veyrun 执行的 JSON 动作。\n\n'+text;
        const stop=new AbortController();let output='',phase,preview='',final;
        const report=(next,visible='')=>{
          if(phase!==next||preview!==visible){phase=next;preview=visible;onProgress?.({phase,preview});}
        };
        try{
          const onOutput=jsonEvents(entry=>{
            if(stop.signal.aborted)return;
            if(isCursorTool(entry)){stop.abort();return;}
            if(!onProgress)return;
            if(entry?.type==='result')final=entry;
            if(entry?.type==='thinking'&&phase!=='output')report('thinking');
            if(entry?.type==='assistant'&&Array.isArray(entry.message?.content)){
              const text=entry.message.content.filter(b=>b?.type==='text'&&typeof b.text==='string').map(b=>b.text).join('');
              if(text){
                output=(typeof entry.timestamp_ms==='number'?output+text:text).slice(0,48_000);
                report('output',actionPreview(output));
              }
            }
          });
          const result=await invoke(['--print','--mode','ask','--output-format','stream-json',...(onProgress?['--stream-partial-output']:[]),
            '--model',config.model||'auto','--workspace',cwd,'--trust',...images],{
            input:prompt,signal:signal?AbortSignal.any([signal,stop.signal]):stop.signal,timeout:120_000,max:onProgress?0:1_000_000,onOutput
          });
          onOutput(Buffer.from('\n'),'stdout');
          if(stop.signal.aborted)throw cursorToolError();
          return cursorResponse(result,final);
        }catch(e){if(stop.signal.aborted)throw cursorToolError();throw e;}
      });
      return codexWorkspace(async(invoke,cwd)=>{
        if(await codexAuth(invoke,signal)!=='chatgpt')throw unavailable('请先在订阅工具里登录 ChatGPT 后再使用 Codex。');
        const lines=[],images=await attachImage(cwd,config,messages);
        for(const {role,content} of messages){
          const blocks=Array.isArray(content)?content:[{type:'text',text:content}];
          const texts=[];
          for(const block of blocks){
            if(block.type==='text')texts.push(block.text);
          }
          lines.push(role.toUpperCase()+':\n'+texts.join('\n'));
        }
        const effort=config.model!=='默认'&&config.reasoningEffort?['-c','model_reasoning_effort='+JSON.stringify(config.reasoningEffort)]:[];
        const args=['-a','never',...isolationOptions,...authOptions,...effort,'exec','--ignore-user-config','--ignore-rules','--ephemeral',
          '--skip-git-repo-check','--sandbox','read-only','--json',...images,
          ...(config.model==='默认'?[]:['--model',config.model]),'--','-'];
        const prompt='你是 Veyrun 的远程推理模型。不要调用自己的工具。只返回一个给 Veyrun 的动作或回复。\n\n'+lines.join('\n\n');
        const r=await invoke(args,{input:prompt,signal,timeout:120_000,max:1_000_000,
          onOutput:onProgress?jsonEvents(entry=>{
            if(!['item.started','item.updated','item.completed'].includes(entry?.type))return;
            const item=entry.item;
            if(item?.type==='reasoning')onProgress({phase:'thinking',preview:typeof item.text==='string'?item.text.slice(0,1800):'',
              publicSummary:entry.type==='item.completed'});
            if(item?.type==='agent_message')onProgress({phase:'output',preview:typeof item.text==='string'?actionPreview(item.text):''});
          }):undefined});
        const response=codexOutput(r.stdout);
        if(r.code!==0||r.truncated||!response)throw Error('Codex 没有返回可用的回复。可在订阅工具中重新测试。');
        return response;
      });
    }
  };
}
