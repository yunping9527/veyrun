import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import http from 'node:http';
import {once} from 'node:events';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import {Agent,modelDefaults} from '../lib/agent.mjs';
import {openStore} from '../lib/store.mjs';

const finish={action:'finish',summary:'处理完毕'};
const reply=action=>({choices:[{message:{content:typeof action==='string'?action:JSON.stringify(action)}}]});
const output=(text,code=0)=>({code,stdout:Buffer.from(text),stderr:'',truncated:false});
const shell={action:'shell',note:'生成报表',command:'generate report',verifyAfter:{path:'/home/robot/output/report.txt',expect:'exists'}};

async function setup(t,{respond,ssh,config={},useHTTP=false}={}){
  const dir=await mkdtemp(path.join(os.tmpdir(),'veyrun-context-'));
  let {db}=openStore(dir);
  let cfg={...modelDefaults,model:'test',...config},requests=[];
  const vm={ready:true,ssh:ssh??(()=>assert.fail('此任务不应派发虚拟机命令'))};
  t.after(async()=>{db.close();await rm(dir,{recursive:true,force:true});});
  const options={config:()=>cfg,key:()=>'',state:{owner:()=>''},emit:()=>{},...(useHTTP?{}:{requestModel:async(_c,_k,_e,body)=>{
    requests.push(body.messages);return reply(await respond(requests.length,body.messages));
  }})};
  return {start:()=>new Agent(db,vm,options),restart:()=>{db.close();({db}=openStore(dir));return new Agent(db,vm,options);},
    configure:value=>{cfg={...cfg,...value};},requests};
}

test('跨数据库重开：长任务保留可查询的早期证据，模型收到逐步归并的历史',async t=>{
  let work=0;
  const run=await setup(t,{respond(n){
    if(n<=330)return {action:'shell',command:'process one item'};
    if(n===331)return {action:'recall',query:'first-item-evidence'};
    return finish;
  },ssh:()=>output(++work===1?'first-item-evidence':'completed item '+work)});
  let agent=run.start();agent.submit('sequence','处理文件；不得覆盖已有文件','auto');
  for(let i=0;i<330;i++)await agent.tick();
  assert.equal(agent.context.checkpoint('sequence').actions,320);
  assert.equal(work,330);
  assert.ok(!agent.events('sequence',400).some(e=>e.detail.includes('first-item-evidence')));
  run.configure({model:'small',contextWindow:4096});
  agent=run.restart();
  await agent.tick();await agent.tick();
  assert.equal(work,330);
  assert.match(run.requests[330].at(-1).content,/不得覆盖已有文件/);
  assert.match(run.requests[330].at(-1).content,/shell \[process one item\]（工具已返回）：退出代码 0\ncompleted item 330/);
  assert.match(run.requests[331].at(-1).content,/first-item-evidence/);
  assert.equal(agent.get('sequence').status,'done');
  assert.ok(agent.get('sequence').context_tokens<=agent.get('sequence').context_budget);
  assert.deepEqual(agent.context.recall('other',{receipt:1}),[]);
});

test('恢复区分未开始和结果未知，未知动作的照抄被拦截，核对条件变化后才继续',async t=>{
  let probes=0;
  const run=await setup(t,{respond(n){
    if(n===1)return shell;
    if(n===2)return {action:'verify',receipt:2};
    return finish;
  },ssh:command=>{
    assert.match(command,/\/usr\/bin\/python3.*report\.txt/s);
    probes++;return output('{"observed":"exists"}');
  }});
  let agent=run.start();agent.submit('job','生成报表','auto');
  const planned=agent.context.plan(agent.get('job'),shell);
  const started=agent.context.plan(agent.get('job'),shell);
  agent.context.transition('job',started,'planned','started',{baseline:{observed:'absent',match:false}});
  agent.update('job',{status:'running',steps:2});
  agent=run.restart();
  assert.equal(agent.context.get('job',planned).state,'unstarted');
  assert.equal(agent.context.get('job',started).state,'unknown');
  await agent.tick();assert.equal(probes,0);
  await agent.tick();assert.equal(probes,1);
  assert.equal(agent.context.get('job',started).state,'reviewed');
  await agent.tick();assert.equal(agent.get('job').status,'done');
  assert.match(run.requests[2].at(-1).content,/不要重做/);
});

test('文件早就存在时不能自动确认结果；手动核对后同一轮继续',async t=>{
  let executed=0;
  const run=await setup(t,{respond(n){
    if(n===1)return shell;
    if(n<=4)return {action:'verify',receipt:1};
    return finish;
  },ssh:command=>{
    if(command.includes('/usr/bin/python3'))return output('{"observed":"exists"}');
    executed++;throw Error('操作超时');
  }});
  const agent=run.start();agent.submit('one','生成报表','chat');
  await agent.tick();
  assert.equal(agent.get('one').fault_code,'TOOL_OUTCOME_UNKNOWN');
  for(let i=0;i<3;i++)await agent.tick();
  assert.equal(agent.get('one').status,'blocked');
  assert.equal(agent.context.get('one',1).state,'unknown');
  assert.equal(executed,1);
  agent.reviewAction('one',1,'applied');
  agent.control('one','resume');await agent.tick();
  assert.equal(agent.get('one').status,'done');
  assert.equal(agent.get('one').turn,1);
  assert.equal(executed,1);
});

test('HTTP 上下文溢出只有在减少实际历史后重试，服务限流遵守 Retry-After，授权错误停下',async t=>{
  let hit=0,prior;
  const server=http.createServer(async(req,res)=>{
    const {messages}=JSON.parse(Buffer.concat(await Array.fromAsync(req)));
    const size=messages.reduce((n,m)=>n+m.content.length,0);
    res.setHeader('Content-Type','application/json');
    switch(++hit){
      case 1:prior=size;res.writeHead(400).end(JSON.stringify({error:{code:'context_length_exceeded'}}));break;
      case 2:assert.ok(size<prior);res.writeHead(429,{'Retry-After':'73'}).end('{}');break;
      default:res.writeHead(401).end(JSON.stringify({error:{message:'PRIVATE PROVIDER TEXT'}}));
    }
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const run=await setup(t,{useHTTP:true,config:{base:'http://127.0.0.1:'+server.address().port}});
  const agent=run.start();agent.submit('overflow','验证服务恢复','chat');
  for(let turn=2;turn<14;turn++){
    agent.message('overflow',turn,'user','u'.repeat(1250));agent.message('overflow',turn,'assistant','a'.repeat(1250));
  }
  agent.update('overflow',{turn:14,memo:'说明'.repeat(4500)});
  for(let n=0;n<10;n++)agent.event('overflow','result','工具输出'.repeat(250));
  await agent.tick();assert.equal(agent.get('overflow').context_retries,1);
  assert.equal(agent.get('overflow').fault_code,'MODEL_CONTEXT_OVERFLOW');
  await agent.tick();assert.equal(agent.get('overflow').fault_code,'MODEL_RATE_LIMIT');
  assert.ok(agent.get('overflow').wake_at-Date.now()>=72_000);
  agent.update('overflow',{wake_at:0});await agent.tick();
  assert.equal(agent.get('overflow').fault_code,'MODEL_AUTH_REQUIRED');
  assert.equal(agent.get('overflow').status,'blocked');
  assert.doesNotMatch(agent.get('overflow').summary,/PRIVATE/);
});
