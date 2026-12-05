import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Agent,decodeAction,modelDefaults,validateModel} from '../lib/agent.mjs';
import {openStore} from '../lib/store.mjs';

test('恢复任务时把中断记录交给模型，并保留已用步数',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'robot-test-'));
  const {db}=openStore(dir);
  const received=[];
  const server=http.createServer(async(req,res)=>{
    const body=JSON.parse(Buffer.concat(await Array.fromAsync(req)));
    received.push(body.messages[1].content);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:'{"action":"finish","summary":"已核对。"}'}}]}));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{server.close();db.close();await rm(dir,{recursive:true,force:true});});
  const vm={ready:true,ssh:()=>assert.fail('上次的命令不应该被自动执行')};
  const options={config:()=>({...modelDefaults,model:'test',base:'http://127.0.0.1:'+server.address().port}),
    key:()=>'',state:{owner:()=>''},emit:()=>{}};
  const before=new Agent(db,vm,options);
  before.submit('job','验证工作');
  before.update('job',{status:'running',steps:3,elapsed:75,memo:'前两步已完成'});
  before.event('job','action','{"action":"shell","command":"old action"}');
  const after=new Agent(db,vm,options);
  assert.equal(after.get('job').status,'queued');
  await after.tick();
  const task=after.get('job');
  assert.equal(task.status,'done');
  assert.equal(task.steps,4);
  assert.ok(task.elapsed>=75);
  assert.match(received[0],/控制台重新启动/);
  assert.match(received[0],/前两步已完成/);
  assert.match(received[0],/old action/);
});

test('拒绝不满足动作格式的键鼠参数和不合规模型端点',()=>{
  assert.throws(()=>decodeAction('{"action":"click","x":-2,"y":4}'),/无效动作参数/);
  assert.throws(()=>decodeAction('{"action":"keys","keys":"Return && uptime"}'),/快捷键格式无效/);
  assert.equal(decodeAction('{"action":"keys","keys":"Control+L return alt+f2 enter"}').keys,'ctrl+l Return alt+F2 Return');
  assert.throws(()=>decodeAction('{"action":"drag","fromX":0,"fromY":0,"toX":4096,"toY":0}'),/无效动作参数/);
  assert.throws(()=>decodeAction('{"action":"scroll","direction":"down","ticks":21}'),/无效动作参数/);
  assert.throws(()=>decodeAction('{"action":"open_url","url":"javascript:alert(1)"}'),/浏览器地址/);
  assert.throws(()=>decodeAction('{"action":"open_url","url":"https://person:secret@example.org"}'),/登录信息/);
  assert.equal(decodeAction('{"action":"open_url","url":"http://127.0.0.1:8000"}').url,'http://127.0.0.1:8000/');
  assert.throws(()=>decodeAction('{"action":"browser","op":"scroll","direction":"left"}'),/向上或向下/);
  assert.throws(()=>decodeAction('{"action":"browser","op":"scroll","direction":"down","pages":5}'),/无效动作参数/);
  assert.equal(decodeAction('{"action":"browser","op":"scroll","direction":"up"}').pages,1);
  assert.equal(decodeAction('{"action":"browser","op":"find","query":"  cobalt-[731]  "}').query,'cobalt-[731]');
  assert.throws(()=>validateModel({...modelDefaults,base:'http://10.0.2.2:11434/v1'}),/这台 Mac/);
  assert.throws(()=>validateModel({...modelDefaults,mode:'remote',base:'http://example.com/v1'}),/HTTPS/);
});

async function harness(t,respond,{ready=true,ssh,desktopSnapshot,capture,maxSteps=1,vision=false,model='test',resolution}={}){
  const db=new DatabaseSync(':memory:'),requests=[];
  const server=http.createServer(async(req,res)=>{
    try {
      const body=JSON.parse(Buffer.concat(await Array.fromAsync(req)));
      requests.push(body.messages);
      const action=await respond(requests.length,body.messages);
      if(action.status){res.writeHead(action.status).end();return;}
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(action)}}]}));
    } catch(e) {res.writeHead(400).end(e.message);}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();db.close();});
  const vm={ready,desktopSnapshot,capture,activeConfig:{resolution},ssh:ssh??(()=>assert.fail('unexpected shell action'))};
  const options={config:()=>({...modelDefaults,model,maxSteps,vision,base:'http://127.0.0.1:'+server.address().port}),
    key:()=>'',state:{owner:()=>''},emit:()=>{}};
  return {start:()=>new Agent(db,vm,options),requests};
}

const finish=summary=>({action:'finish',summary});
const shell=(command,note='核对进度')=>({action:'shell',command,note});
const output=text=>({code:0,stdout:Buffer.from(text),stderr:'',truncated:false});

test('思考过程按执行轮次记录，旧版日志按对应回答定位',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const vm={ready:true},actions=[{action:'remember',summary:'第一次进度'},finish('第一轮回答'),
    {action:'remember',summary:'第二次进度'},finish('第二轮回答')];
  const a=new Agent(db,vm,{config:()=>({...modelDefaults,model:'test'}),key:()=>'',state:{owner:()=>''},emit(){},
    requestModel:async()=>({choices:[{message:{content:JSON.stringify(actions.shift())}}]})});
  a.submit('timeline','第一轮','chat');
  await a.tick();a.followup('timeline','第二轮');await a.tick();await a.tick();await a.tick();
  const task=a.get('timeline'),timeline=a.timeline(task);
  assert.equal(task.turn,2);
  assert.equal(timeline.find(e=>e.detail==='第一轮回答').turn,1);
  assert.equal(timeline.find(e=>e.detail==='第二轮回答').turn,2);
  assert.equal(timeline.filter(e=>e.is_answer).length,2);
  const markers=timeline.filter(e=>e.is_answer).map(e=>e.id);
  db.prepare('UPDATE events SET turn=NULL,is_answer=0 WHERE task=?').run(task.id);
  assert.deepEqual(a.timeline(task).filter(e=>e.is_answer).map(e=>e.id),markers);
  assert.deepEqual(a.timeline(task).map(e=>e.turn),timeline.map(e=>e.turn));
});

test('交互终端的每次操作绑定同一会话，结束时关闭会话的终端',async t=>{
  assert.throws(()=>decodeAction('{"action":"terminal","op":"write","text":"hello","waitMs":9000}'),/无效动作参数/);
  assert.equal(decodeAction(JSON.stringify({action:'terminal',op:'write',text:'id -u\n'})).text,'id -u\n');
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const calls=[],sequence=[{action:'terminal',op:'start'},{action:'terminal',op:'write',text:'id -u\n'},{action:'terminal',op:'read'},finish('完成')];
  const vm={ready:true,terminal:async(action,owner)=>{calls.push([action.op,owner]);return output('root terminal result');},
    closeTerminal:owner=>calls.push(['closed',owner])};
  const agent=new Agent(db,vm,{config:()=>({...modelDefaults,model:'test'}),key:()=>'',state:{owner:()=>''},emit(){},
    requestModel:async()=>({choices:[{message:{content:JSON.stringify(sequence.shift())}}]})});
  agent.submit('pty-job','验证交互终端','chat');
  for(let i=0;i<4;i++)await agent.tick();
  assert.deepEqual(calls,[['start','pty-job'],['write','pty-job'],['read','pty-job'],['closed','pty-job']]);
  assert.equal(agent.get('pty-job').status,'done');
});

test('Debian 桌面动作携带整屏帧状态，拒绝过期输入后刷新画面',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const jpeg=Buffer.from('screen'),calls=[],messages=[];
  const initial={width:1280,height:800,window:'111'},updated={width:1280,height:800,window:'222'};
  const vm={ready:true,desktopSnapshot:async()=>({path:'/home/robot/output/screenshots/test.jpg',jpeg,frame:initial,fingerprint:'frame1'}),
    captureFrame:async()=>({jpeg,frame:updated}),desktopInput:async(action)=>{calls.push(action);return {code:75,stdout:Buffer.alloc(0),stderr:'窗口改变',truncated:false};}};
  const seq=[{action:'screenshot'},{action:'click',x:80,y:100},finish('已观察更新后的画面')];
  const agent=new Agent(db,vm,{config:()=>({...modelDefaults,vision:true,model:'test'}),key:()=>'',state:{owner:()=>''},emit(){},
    requestModel:async(_c,_k,_ep,b)=>{messages.push(b.messages);return {choices:[{message:{content:JSON.stringify(seq.shift())}}]};}});
  agent.submit('stale','打开程序','chat');
  await agent.tick();await agent.tick();
  assert.deepEqual(calls[0].observed,initial);
  assert.deepEqual(agent.photos.get('stale').frame,updated);
  await agent.tick();
  assert.equal(agent.get('stale').status,'done');
});

test('两种任务均能截图，只有视觉开关打开时才给模型发送图片',async t=>{
  for(const mode of ['auto','chat'])for(const vision of [false,true]){
    const requested=[];
    const screenshot='/home/robot/output/screenshots/test.jpg';
    const h=await harness(t,n=>n===1?{action:'screenshot'}:finish('截图已保存'),{
      vision,maxSteps:2,desktopSnapshot:async(_signal,options)=>{
        requested.push(options);
        return {path:screenshot,fingerprint:'desktop-test',jpeg:options.includeImage?Buffer.from('jpeg'):null};
      }
    });
    const agent=h.start();agent.submit('job','截取虚拟机桌面',mode);
    await agent.tick();await agent.tick();
    assert.equal(agent.get('job').status,'done');
    assert.deepEqual(requested,[{save:true,includeImage:vision}]);
    const record=agent.events('job').find(event=>event.kind==='screenshot');
    assert.deepEqual(JSON.parse(record.detail),{path:screenshot,availableToModel:vision});
    assert.match(h.requests[0][0].content,/权限相同[^\n]+sudo -n/);
    const responseContext=h.requests[1].at(-1).content;
    if(vision)assert.match(responseContext[1].image_url.url,/^data:image\/jpeg;base64,/);
    else assert.equal(typeof responseContext,'string');
    assert.match(typeof responseContext==='string'?responseContext:responseContext[0].text,/\/output\/screenshots\/test\.jpg/);
  }
});

test('结构化浏览器动作把新画面交给视觉模型，正文查找保留同一帧',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const calls=[],jpeg=Buffer.from([255,216,255,217]),config={...modelDefaults,model:'vision-test',vision:true};
  const vm={managed:false,browserBridge:true,browserReady:true,running:true,capture:async()=>jpeg};
  const sequence=[{action:'browser',op:'scroll',direction:'down'},{action:'browser',op:'find',query:'marker'},finish('已读到正文')];
  const agent=new Agent(db,vm,{config:()=>config,key:()=>'',state:{owner:()=>''},emit(){},
    requestModel:async(_c,_k,_endpoint,{messages})=>{
      calls.push(messages.at(-1).content);
      return {choices:[{message:{content:JSON.stringify(sequence.shift())}}]};
    }});
  agent.execute=async action=>action.op==='capture'?{code:0,jpeg}:output('网页正文 marker');
  agent.submit('browser','按屏滚动后找到正文','chat','kali');
  await agent.tick();await agent.tick();await agent.tick();
  assert.equal(typeof calls[0],'string');
  for(const content of calls.slice(1))
    assert.equal(content.find(block=>block.type==='image_url').image_url.url,'data:image/jpeg;base64,'+jpeg.toString('base64'));
  assert.equal(agent.get('browser').status,'done');
});

test('网页截图进入视觉模型和截图回执，但不能作为桌面点击的依据',async t=>{
  const jpeg=Buffer.from([255,216,255,217]),paths=[],terminal=[];
  const shot='desktop-screenshots/browser-test.jpg';
  const h=await harness(t,n=>n===1?{action:'browser',op:'capture'}:n<4?{action:'click',x:12,y:30}:finish('完成'),{
    vision:true,maxSteps:4,
    desktopSnapshot:async()=>({path:'/home/robot/output/screenshots/desktop-test.jpg',fingerprint:'desktop-test',jpeg}),
    capture:async()=>jpeg,ssh:cmd=>{terminal.push(cmd);return output('');}
  });
  const a=h.start(),execute=a.execute.bind(a);
  a.vm.storeBrowserShot=async(bytes,opts)=>{
    assert.equal(bytes,jpeg);paths.push(opts);
    return {path:shot,fingerprint:'browser-test',jpeg};
  };
  a.execute=(action,...args)=>action.op==='capture'?{code:0,jpeg}:execute(action,...args);
  a.submit('browser','先截图再点','chat');
  await a.tick();await a.tick();
  assert.deepEqual(paths,[{save:true,includeImage:true}]);
  assert.deepEqual(terminal,[]);
  assert.deepEqual(a.events('browser').filter(e=>e.kind==='screenshot').map(e=>JSON.parse(e.detail)),[
    {path:shot,availableToModel:true,source:'browser'},
    {path:'/home/robot/output/screenshots/desktop-test.jpg',availableToModel:true}
  ]);
  assert.match(h.requests[1][0].content,/当前网页的可见区域/);
  assert.equal(h.requests[1].at(-1).content[1].image_url.url,'data:image/jpeg;base64,'+jpeg.toString('base64'));
  await a.tick();await a.tick();
  assert.match(terminal[0],/xdotool mousemove 12 30 click/);
  assert.equal(a.get('browser').status,'done');
});

test('自主模式可以超出聊天步数，重复命令有新结果时继续',async t=>{
  let count=0;
  const h=await harness(t,n=>n<=6?shell('printf test'):finish('六项已验证'),{ssh:()=>output('已完成 '+ ++count)});
  const agent=h.start();agent.submit('auto','处理六项','auto');
  for(let i=0;i<7;i++)await agent.tick();
  assert.equal(agent.get('auto').status,'done');
  assert.equal(agent.get('auto').steps,7);
  assert.equal(count,6);
  assert.throws(()=>agent.followup('auto','再做一项'),/只有聊天任务/);
});

test('视觉任务猜测鼠标坐标时先截图，收到图像后才实际点击',async t=>{
  const actions=[],image=Buffer.from('image-from-guest');
  const h=await harness(t,n=>n<=2?{action:'click',x:120,y:240}:finish('点击已完成'),{
    vision:true,ssh:command=>{actions.push(command);return output('');},
    desktopSnapshot:async()=>({path:'/home/robot/output/screenshots/initial.jpg',fingerprint:'initial',jpeg:image}),
    capture:async()=>image,
  });
  const agent=h.start();agent.submit('vision','在虚拟机点目标按钮','auto');
  await agent.tick();
  assert.deepEqual(actions,[]);
  assert.equal(agent.context.recall('vision')[0].action.action,'screenshot');
  await agent.tick();
  assert.match(h.requests[1].at(-1).content[1].image_url.url,/^data:image\/jpeg;base64,/);
  assert.match(actions[0],/xdotool mousemove 120 240 click/);
  await agent.tick();
  assert.equal(agent.get('vision').status,'done');
});

test('Qwen3-VL 执行时换算成像素，模型读回的历史坐标保持原格式',async t=>{
  const image=Buffer.from('actual-frame');
  const h=await harness(t,n=>n===1?{action:'screenshot'}:n===2?{action:'click',x:190,y:515}:finish('点击完成'),{
    vision:true,model:'qwen3-vl:4b-instruct',resolution:'1280x800',
    ssh:command=>{assert.match(command,/xdotool mousemove 243 412 click/);return output('');},
    desktopSnapshot:async()=>({path:'/home/robot/output/screenshots/frame.jpg',fingerprint:'frame',jpeg:image}),
    capture:async()=>image,
  });
  const agent=h.start();agent.submit('target','点击输入框','auto');
  await agent.tick();await agent.tick();await agent.tick();
  assert.match(h.requests[1][0].content,/0–1000 的相对坐标/);
  const item=agent.context.recall('target')[0];
  assert.deepEqual(item.evidence.pointerPixels,{x:243,y:412});
  assert.equal(item.action.x,190);
  assert.equal(item.action.y,515);
  assert.match(h.requests[2].at(-1).content[0].text,/"x":190,"y":515.*relative1000/);
});

test('交替动作的无进展循环跨服务重启仍能识别',async t=>{
  let count=0;
  const h=await harness(t,n=>shell(n%2?'printf A':'printf B','第 '+n+' 次解释'),{
    ssh:()=>output('2026-12-04T12:00:0'+ ++count+'Z 同样的结果')
  });
  let agent=h.start();agent.submit('cycle','验证是否有新进展','auto');
  for(let i=0;i<5;i++)await agent.tick();
  assert.equal(agent.get('cycle').status,'running');
  agent=h.start();
  for(let i=0;i<3;i++)await agent.tick();
  assert.equal(agent.get('cycle').status,'stalled');
  assert.match(agent.get('cycle').summary,/一组动作/);
  await agent.tick();assert.equal(count,8);
});

test('聊天一轮达到预算后处理排队消息，下一轮重新计步并携带对话',async t=>{
  let enter,release;
  const inFlight=new Promise(resolve=>{enter=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});
  const h=await harness(t,async n=>{
    if(n===1){enter();await gate;return shell('printf first');}
    return finish('第二轮完成');
  },{ssh:()=>output('第一轮工作已记录')});
  const agent=h.start();agent.submit('chat','第一条用户消息','chat');
  const first=agent.tick();await inFlight;
  agent.followup('chat','我继续发第二条');
  assert.equal(agent.get('chat').turn,1);
  release();await first;await agent.tick();
  assert.equal(agent.get('chat').status,'limit');
  await agent.tick();
  assert.equal(agent.get('chat').status,'done');
  assert.equal(agent.get('chat').turn,2);
  assert.equal(agent.get('chat').round_steps,1);
  assert.equal(agent.get('chat').steps,2);
  assert.match(h.requests[1][1].content,/第一条用户消息/);
  assert.match(h.requests[1][2].content,/步数上限/);
  assert.match(h.requests[1].at(-1).content,/我继续发第二条/);
  assert.equal(agent.messages('chat').messages.filter(m=>m.role==='assistant').length,2);
});

test('计划等待跨重启保留，唤醒状态与工具回执一起交给模型，重试后仍可见',async t=>{
  const h=await harness(t,n=>[null,shell('printf first'),{action:'wait',seconds:300,note:'下次检查库存'},
    finish('其他任务已核对'),{status:503},finish('唤醒后已核对')][n],{ssh:()=>output('第一次检查已完成')});
  let agent=h.start();agent.submit('wait','持续检查','auto');
  await agent.tick();
  await agent.tick();
  const due=agent.get('wait').wake_at;
  assert(due>Date.now()+290_000);
  agent=h.start();assert.equal(agent.get('wait').status,'sleeping');
  await agent.tick();assert.equal(h.requests.length,2);
  assert.throws(()=>agent.submit('same','同一台虚拟机上的新会话'),/这台虚拟机已有会话/);
  agent.submit('other','回答问题','chat','other-vm');await agent.tick();assert.equal(agent.get('other').status,'done');
  assert.equal(agent.get('wait').wake_at,due);
  agent.update('wait',{wake_at:Date.now()-1});await agent.tick();
  assert.equal(agent.get('wait').status,'retrying');
  agent=h.start();agent.update('wait',{wake_at:Date.now()-1});await agent.tick();
  for(const request of h.requests.slice(3)){
    const input=request.at(-1).content;
    assert.match(input,/上一条 wait 已到期/);
    assert.match(input,/下次检查库存/);
    assert.match(input,/第一次检查已完成/);
  }
  assert.equal(agent.get('wait').status,'done');
});

test('自主任务把人工协助单独标记，完成协助后同一个任务可以继续',async t=>{
  const h=await harness(t,n=>n===1?{action:'ask',summary:'请在浏览器确认身份'}:finish('登录已确认'));
  const agent=h.start();agent.submit('login','继续需要人工确认的任务','auto');
  await agent.tick();
  assert.equal(agent.get('login').status,'blocked');
  assert.equal(agent.get('login').fault_code,'USER_ACTION_REQUIRED');
  assert.equal(agent.list()[0].fault_code,'USER_ACTION_REQUIRED');
  await agent.tick();assert.equal(h.requests.length,1);
  agent.control('login','resume');await agent.tick();
  assert.equal(agent.get('login').turn,1);
  assert.equal(agent.get('login').status,'done');
  assert.match(h.requests[1].at(-1).content,/请在浏览器确认身份/);
});

test('自主任务在模型服务多次暂时不可用后仍自动恢复',async t=>{
  const h=await harness(t,n=>n<=9?{status:503}:finish('服务恢复，工作完成'));
  let agent=h.start();agent.submit('retry','验证重试','auto');
  for(let i=0;i<9;i++){
    await agent.tick();
    assert.equal(agent.get('retry').status,'retrying');
    assert(agent.get('retry').wake_at>Date.now());
    if(i===4)agent=h.start();
    agent.update('retry',{wake_at:Date.now()-1});
  }
  await agent.tick();
  assert.equal(agent.get('retry').status,'done');
  assert.equal(agent.get('retry').steps,1);
});
