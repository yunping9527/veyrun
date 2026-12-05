import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {kaliProfile,kaliPayload,preparedKaliName} from '../lib/kali-profile.mjs';
import {VM} from '../lib/vm.mjs';
import {Agent,modelDefaults} from '../lib/agent.mjs';

test('Kali 桌面配置复用控制器，账户路径独立，镜像版本包含初始化程序',async()=>{
  const profile=await kaliProfile(process.cwd());
  assert.match(profile.version,/^[a-f0-9]{64}$/);
  assert.match(preparedKaliName(profile.imageVersion),/^veyrun-kali-arm64-[a-f0-9]{16}\.qcow2$/);
  assert.equal(profile.files['/var/lib/veyrun-debian-profile'],undefined);
  assert.equal(profile.files['/var/lib/veyrun-kali-profile'][0].trim(),profile.version);
  const sources=Object.values(profile.files).map(([s])=>s).join('\n');
  assert.doesNotMatch(sources,/\/home\/robot/);
  assert.match(sources,/autologin-user=veyrun/);
  assert.match(sources,/XAUTHORITY=\/home\/veyrun\/.Xauthority/);
  const payload=kaliPayload(profile,{publicKey:'test-key',resolution:'1280x800'});
  assert.deepEqual(JSON.parse(payload['instance.json']),{publicKey:'test-key',resolution:'1280x800'});
  assert.match(payload['bootstrap.sh'],/blkid -L VEYRUN_KALI/);
  assert.match(payload['setup.sh'],/NOPASSWD:ALL/);
  assert.match(payload['bootstrap.service'],/Before=ssh\.service/);
  assert.match(payload['setup.sh'],/systemctl disable ssh\.socket/);
  assert.match(payload['setup.sh'],/systemctl restart --no-block ssh\.service/);
});

test('Kali SSH 与 root 终端使用该实例的密钥和账户',()=>{
  const vm=new VM('/tmp/kali-instance',process.cwd(),(k,f)=>k==='sshPort'?23456:f,()=>{},{kind:'kali'});
  assert.equal(vm.guestHome,'/home/veyrun');
  assert.equal(vm.outputPath,'/home/veyrun/output');
  assert.ok(vm.sshArgs('true').includes('/tmp/kali-instance/vm-key'));
  assert.equal(vm.sshArgs('true').at(-2),'veyrun@127.0.0.1');
});

test('Kali 两种任务收到完整系统能力和正确目录，终端及 shell 派发到同一实例',async t=>{
  for(const mode of ['chat','auto']){
    const db=new DatabaseSync(':memory:');t.after(()=>db.close());
    const commands=[],messages=[],calls=[];
    const vm={managed:true,kind:'kali',ready:true,guestHome:'/home/veyrun',displayEnv:'DISPLAY=:0 XAUTHORITY=/home/veyrun/.Xauthority',
      ssh:async cmd=>{commands.push(cmd);return {code:0,stdout:Buffer.from('ok'),stderr:''};},
      terminal:async(a,owner)=>{calls.push([a.op,owner]);return {code:0,stdout:Buffer.from('uid=0'),stderr:''};},closeTerminal(){}};
    const actions=[{action:'shell',command:'sudo -n id -u'},{action:'terminal',op:'start'},{action:'finish',summary:'已验证'}];
    const agent=new Agent(db,vm,{config:()=>({...modelDefaults,model:'test'}),key:()=>'',emit(){},state:{owner:()=>''},resolveVM:()=>vm,
      requestModel:async(_c,_k,_p,b)=>{messages.push(b.messages[0].content);return {choices:[{message:{content:JSON.stringify(actions.shift())}}]};}});
    agent.submit('kali-'+mode,'核对系统控制能力',mode,'kali');
    for(let i=0;i<3;i++)await agent.tick();
    assert.equal(agent.get('kali-'+mode).status,'done');
    assert.match(messages[0],/同一台 Kali Linux/);
    assert.match(messages[0],/\/home\/veyrun\/output/);
    assert.doesNotMatch(messages[0],/\/home\/robot/);
    assert.match(commands[0],/cd '\/home\/veyrun'/);
    assert.match(commands[0],/XAUTHORITY=\/home\/veyrun\/.Xauthority/);
    assert.deepEqual(calls,[['start','kali-'+mode]]);
  }
});
