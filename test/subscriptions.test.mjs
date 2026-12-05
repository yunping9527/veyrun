import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {validateModel} from '../lib/agent.mjs';
import {parseCursorModels,subscriptions} from '../lib/subscriptions.mjs';
import {modelFault} from '../lib/task-errors.mjs';

test('Codex 订阅配置不依赖 API 地址或密钥',()=>{
  assert.deepEqual(validateModel({mode:'codex',model:'',apiKey:'ignored',vision:true,maxSteps:42}),
    {mode:'codex',model:'默认',vision:true,maxSteps:42});
  assert.throws(()=>validateModel({mode:'codex',model:'--dangerously-bypass-approvals-and-sandbox'}),/模型名称无效/);
});

test('Codex 只接受 ChatGPT 登录，并把任务文本和启用的截图交给隔离进程',async t=>{
  if(process.platform!=='darwin')return t.skip('Codex 本机隔离使用 macOS');
  const dir=await mkdtemp(path.join(os.tmpdir(),'veyrun-subscription-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let account='Logged in using an API key',calls=0,image,overflow=false;
  const sub=subscriptions(dir,{invokeCli:async(exe,args,options)=>{
    assert.equal(exe,'/usr/bin/sandbox-exec');
    assert.match(args[1],/deny process-exec/);
    assert.match(args[1],/deny file-write\*/);
    assert.equal(options.env.OPENAI_API_KEY,undefined);
    if(args.includes('login'))return {code:0,stdout:Buffer.from(account),stderr:''};
    calls++;
    assert.ok(args.includes('--ignore-user-config'));
    assert.ok(args.includes('--ephemeral'));
    assert.equal(args[args.indexOf('--sandbox')+1],'read-only');
    assert.match(options.input,/虚拟机截图测试/);
    if(args.includes('--image')){
      image=args[args.indexOf('--image')+1];
      assert.deepEqual(await readFile(image),Buffer.from([255,216,255,217]));
    }
    if(overflow)return {code:1,stdout:Buffer.from('{"type":"turn.failed","error":{"message":"Your input exceeds the context window of this model."}}\n'),stderr:''};
    return {code:0,stdout:Buffer.from('{"type":"item.completed","item":{"type":"agent_message","text":"OK"}}\n'),stderr:''};
  }});
  if((await sub.status('codex')).state==='missing')return t.skip('未安装 Codex CLI');
  const messages=[{role:'user',content:[{type:'text',text:'虚拟机截图测试'},{type:'image_url',image_url:{url:'data:image/jpeg;base64,/9j/2Q=='}}]}];
  const config={mode:'codex',model:'默认',vision:false};
  await assert.rejects(sub.complete(config,messages),{status:401});
  assert.equal(calls,0);
  account='Logged in using ChatGPT';
  assert.equal(await sub.complete(config,messages),'OK');
  assert.equal(image,undefined);
  assert.equal(await sub.complete({...config,vision:true},messages),'OK');
  assert.ok(image);
  await assert.rejects(readFile(image),{code:'ENOENT'});
  overflow=true;
  await assert.rejects(sub.complete(config,messages),error=>modelFault(error).code==='MODEL_CONTEXT_OVERFLOW');
});

test('Cursor 目录只保留模型条目，并清理终端格式字符',()=>{
  assert.deepEqual(parseCursorModels('Available models\n\n\u001b[1mauto - Auto (default)\u001b[0m\ngpt-6-low - GPT 6 Low\u200b\n\nTip: use --model <id>\n'),[
    {id:'auto',label:'Auto (default)'},{id:'gpt-6-low',label:'GPT 6 Low'}
  ]);
});

test('Cursor 在隔离工作区使用 Auto，图片通过临时附件传递，停止宿主工具调用',async t=>{
  if(process.platform!=='darwin')return t.skip('Cursor 本机隔离使用 macOS');
  const dir=await mkdtemp(path.join(os.tmpdir(),'veyrun-subscription-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const cfg=validateModel({mode:'cursor',model:'',vision:false});
  assert.deepEqual(cfg,{mode:'cursor',model:'auto',vision:false,maxSteps:150});
  let useTool=false,overflow=false,image;
  const sub=subscriptions(dir,{invokeCli:async(exe,args,opts)=>{
    assert.equal(exe,'/usr/bin/sandbox-exec');
    assert.match(args[1],/deny process-exec/);
    if(args.includes('status'))return {code:0,stdout:Buffer.from('{"isAuthenticated":true}'),stderr:''};
    assert.equal(args[args.indexOf('--mode')+1],'ask');
    assert.equal(args[args.indexOf('--model')+1],'auto');
    assert.equal(opts.env.CURSOR_CONFIG_DIR,opts.cwd);
    assert.match(opts.input,/测试文字/);
    assert.doesNotMatch(opts.input,/image\/jpeg/);
    if(args.includes('--image')){
      image=args[args.indexOf('--image')+1];
      assert.equal(path.dirname(image),opts.cwd);
      assert.deepEqual(await readFile(image),Buffer.from([255,216,255,217]));
    }
    const config=JSON.parse(await readFile(path.join(opts.cwd,'cli-config.json'),'utf8'));
    assert.ok(config.permissions.deny.includes('Shell(*)'));
    if(useTool){
      opts.onOutput(Buffer.from('{"type":"tool_call","subtype":"started"}\n'),'stdout');
      assert.equal(opts.signal.aborted,true);throw Error('操作已暂停');
    }
    if(overflow){
      opts.onOutput(Buffer.from('{"type":"result","subtype":"error","is_error":true,"error":{"code":"context_length_exceeded"}}\n'),'stdout');
      return {code:1,stdout:Buffer.alloc(0),stderr:'',truncated:true};
    }
    return {code:0,stdout:Buffer.from('{"type":"result","subtype":"success","result":"OK"}'),stderr:''};
  }});
  let ready;
  try{ready=await sub.ready('cursor');}catch(e){if(/未检测到 Cursor CLI|安装格式/.test(e.message))return t.skip(e.message);throw e;}
  assert.equal(ready,true);
  const messages=[{role:'user',content:[{type:'text',text:'测试文字'},{type:'image_url',image_url:{url:'data:image/jpeg;base64,/9j/2Q=='}}]}];
  assert.equal(await sub.complete(cfg,messages),'OK');
  assert.equal(image,undefined);
  if((await sub.cursorImageSupport()).transport){
    assert.equal(await sub.complete({...cfg,vision:true},messages),'OK');
    await assert.rejects(readFile(image),{code:'ENOENT'});
  }
  overflow=true;
  await assert.rejects(sub.complete(cfg,messages,undefined,()=>{}),error=>modelFault(error).code==='MODEL_CONTEXT_OVERFLOW');
  useTool=true;
  await assert.rejects(sub.complete(cfg,messages),{status:422});
});

test('Codex 浏览器登录等待对应的官方回调，并复用仍有效的授权请求',async t=>{
  if(process.platform!=='darwin')return t.skip('Codex 本机隔离使用 macOS');
  const dir=await mkdtemp(path.join(os.tmpdir(),'veyrun-subscription-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const output=(entry,options)=>options.onOutput(Buffer.from(JSON.stringify(entry)+'\n'),'stdout');
  let finish,calls=0;
  const sub=subscriptions(dir,{invokeCli:async(_exe,args,options)=>{
    if(args.includes('status'))return {code:1,stdout:Buffer.from('Not logged in'),stderr:''};
    calls++;
    output({id:1,result:{}},options);
    output({id:2,result:{type:'chatgpt',loginId:'login-a',authUrl:'https://auth.openai.com/oauth/authorize?state=example'}},options);
    await new Promise(resolve=>{finish=()=>{
      output({method:'account/login/completed',params:{loginId:'login-a',success:true}},options);
      resolve();
    };});
    return {code:0,truncated:false};
  }});
  if((await sub.status('codex')).state==='missing')return t.skip('未安装 Codex CLI');
  const a=await sub.startLogin('codex');
  assert.equal(a.url,'https://auth.openai.com/oauth/authorize?state=example');
  assert.deepEqual(await sub.startLogin('codex'),a);
  assert.equal(calls,1);
  assert.equal(sub.authState('codex').state,'pending');
  finish();
  for(let i=0;i<50&&sub.authState('codex').state==='pending';i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(sub.authState('codex').state,'success');
});
