// Build from an idle, dedicated Kali disk; all sealing happens on its private clone.
import fs from 'node:fs/promises';
import path from 'node:path';
import {once} from 'node:events';
import {VM,defaults,sleep,checked} from '../lib/vm.mjs';
import {kaliProfile,preparedKaliName} from '../lib/kali-profile.mjs';
import {prepareKaliImage} from '../lib/kali-image.mjs';
import {provisionKali} from '../lib/kali-provision.mjs';
import {makeProxy} from '../lib/proxy.mjs';

const root=process.cwd(),work=path.join(root,'.local'),imageDir=path.join(work,'data');
const profile=await kaliProfile(root),output=path.join(imageDir,preparedKaliName(profile.imageVersion));
const source=process.argv[2]?path.resolve(process.argv[2]):null;
if(source&&(!source.startsWith(work+path.sep)||path.basename(source)!=='robot.qcow2'))throw Error('只能从项目内、已关机的独立 Kali 构建盘生成镜像');
if(await fs.stat(output).catch(()=>null))throw Error('此版本 Kali 成品镜像已存在，不会覆盖已有镜像');
await fs.mkdir(imageDir,{recursive:true,mode:0o700});
const dir=await fs.mkdtemp(path.join(work,'kali-build-')),settings={};
const save=()=>fs.writeFile(path.join(dir,'settings.json'),JSON.stringify(settings,null,2),{mode:0o600});
const img=path.join(process.env.ROBOT_QEMU_DIR??'/opt/homebrew','bin/qemu-img');
const config={...defaults,cpus:2,memory:3072,disk:32,network:true};
const {proxy,disconnect}=makeProxy(()=>true);
const vm=new VM(dir,root,(k,f)=>settings[k]??f,(k,v)=>{settings[k]=v;},{kind:'kali',imageDir,officialBaseOnly:true,
  installer:p=>prepareKaliImage(imageDir,p),provision:provisionKali});
const seal=String.raw`set -eu
test -f /var/lib/local-robot-ready
test -x /usr/local/bin/veyrun-desktop
systemctl stop lightdm
apt-get clean
find /home/veyrun -mindepth 1 -depth -delete
install -d -m 0755 -o veyrun -g veyrun /home/veyrun/inbox /home/veyrun/output /home/veyrun/.config
find /root -mindepth 1 -depth -delete
find /tmp -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
find /var/tmp -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
find /etc/ssh -maxdepth 1 -type f -name 'ssh_host_*' -delete
rm -f /var/lib/veyrun-instance /var/lib/veyrun-seed/instance.json /var/lib/systemd/random-seed
truncate -s 0 /etc/machine-id
rm -f /var/lib/dbus/machine-id
ln -s /etc/machine-id /var/lib/dbus/machine-id
usermod -p '!' veyrun
usermod -p '!' root
cp /etc/shadow /etc/shadow-
journalctl --rotate || true
journalctl --vacuum-time=1s || true
find /var/log -type f -exec truncate -s 0 {} +
fstrim -av || true
sync
nohup /bin/sh -c 'sleep 2; systemctl poweroff' >/dev/null 2>&1 </dev/null &
`;
try{
  if(source){
    // qemu-img refuses an active writer; never clone a running guest filesystem.
    const info=JSON.parse((await checked(img,['info','--output=json',source])).toString());
    if(info['backing-filename'])throw Error('Kali 构建源盘必须是独立磁盘');
    await checked('/bin/cp',['-c',source,vm.overlay],{timeout:120_000});
  }
  proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
  console.log('Kali 独立构建目录：',dir);
  vm.begin(config,proxy.address().port);await vm.bootPromise;await save();
  if(vm.error)throw Error(vm.error);
  for(let i=0;i<480;i++){
    await vm.poll();
    if(vm.ready&&vm.chineseFonts==='ready')break;
    if(i%12===0)console.log(vm.phase,vm.setupText.slice(-240));
    await sleep(2500);
  }
  if(!vm.ready||vm.chineseFonts!=='ready')throw Error('Kali 构建初始化未完成');
  const identity=await vm.ssh('sudo -n id -u; cat /etc/machine-id',{timeout:6000});
  if(identity.code!==0||!identity.stdout.toString().startsWith('0\n'))throw Error('Kali 构建机没有 root 控制能力');
  console.log('清理独立构建机内的账户数据、密钥、历史和机器身份');
  const clean=await vm.ssh('sudo -n /bin/bash -s',{input:seal,timeout:60_000,max:2500});
  if(clean.code!==0)throw Error(clean.stderr);
  for(let i=0;i<100;i++){
    if(!await vm.qmp('query-status').then(()=>true,()=>false)){vm.running=false;break;}
    await sleep(350);
  }
  if(vm.running)throw Error('构建机尚未完全关机，未生成成品镜像');
  console.log('压缩并检查 Kali 独立镜像');
  const partial=output+'.partial';
  await checked(img,['convert','-c','-O','qcow2','-o','compression_type=zstd',vm.overlay,partial],{timeout:900_000});
  await checked(img,['check','-q',partial],{timeout:120_000});
  const info=JSON.parse((await checked(img,['info','--output=json',partial])).toString());
  if(info['backing-filename'])throw Error('成品镜像不得依赖构建目录');
  await fs.rename(partial,output);
  await fs.writeFile(output+'.json',JSON.stringify({imageVersion:profile.imageVersion,base:'Kali Linux ARM64',format:'qcow2',
    virtualSize:info['virtual-size'],sealed:true,created:new Date().toISOString()},null,2));
  await fs.writeFile(path.join(dir,'sealed'),'complete\n');
  console.log('Kali 镜像已构建：',output);
}finally{
  await save();
  if(vm.running)await vm.stop().catch(()=>vm.stop(true)).catch(()=>{});
  disconnect();proxy.close();
}
