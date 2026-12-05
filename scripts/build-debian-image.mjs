// Build a reusable, local Debian image in an isolated VM using the project profile.
import fs from 'node:fs/promises';
import path from 'node:path';
import {once} from 'node:events';
import {VM,defaults,sleep,checked,preparedDebianName} from '../lib/vm.mjs';
import {makeProxy} from '../lib/proxy.mjs';
import {debianProfile} from '../lib/debian-profile.mjs';
import {checkChineseFonts} from '../lib/debian-fonts.mjs';

const root=process.cwd(),work=path.join(root,'.local'),imageDir=path.join(work,'data');
const profile=await debianProfile(root),name=preparedDebianName(profile.imageVersion),output=path.join(imageDir,name);
await fs.mkdir(imageDir,{recursive:true,mode:0o700});
if(await fs.stat(output).catch(()=>null))throw Error('此版本镜像已存在。为保护使用它的虚拟磁盘，构建不会覆盖既有基础镜像。');
const qemuImg=path.join(process.env.ROBOT_QEMU_DIR??'/opt/homebrew','bin/qemu-img');
const config={...defaults,cpus:2,memory:2048,disk:12,network:false};
const seal=String.raw`set -eu
test -x /usr/local/bin/veyrun-desktop
test -f /var/lib/local-robot-ready
systemctl stop lightdm
apt-get clean
# This is a disposable build guest, never a user's live disk.
find /home/robot -mindepth 1 -depth -delete
install -d -m 0755 -o robot -g robot /home/robot/inbox /home/robot/output /home/robot/.config
find /root -maxdepth 1 -type f -name .bash_history -delete
if test -d /tmp/veyrun-accept; then find /tmp/veyrun-accept -depth -delete; fi
find /tmp -maxdepth 1 -type f -name 'veyrun-install.log' -delete
cloud-init clean --logs --machine-id --seed
find /etc/ssh -maxdepth 1 -type f -name 'ssh_host_*' -delete
sync
`;

const reuse=process.argv[2]==='--from-acceptance';
let dir,vm,proxy,disconnect;
try{
  if(reuse){
    dir=path.resolve(process.argv[3]??'');
    if(path.dirname(dir)!==work||!path.basename(dir).startsWith('deb-v1-'))throw Error('只允许使用独立的 Debian 验收虚拟机');
    const report=JSON.parse(await fs.readFile(path.join(dir,'acceptance-results.json'),'utf8'));
    if(!report.includes('overlapping windows match the actual visible desktop'))throw Error('请先通过独立桌面验收');
    const settings=JSON.parse(await fs.readFile(path.join(dir,'ready.json'),'utf8'));
    vm=new VM(dir,root,(k,d)=>settings[k]??d,()=>{},{imageDir,officialBaseOnly:true});
    await vm.qmp('query-status');vm.running=true;
  }else{
    dir=await fs.mkdtemp(path.join(work,'deb-v1-'));
    const settings=new Map();
    vm=new VM(dir,root,(k,d)=>settings.get(k)??d,(k,v)=>settings.set(k,v),{imageDir,officialBaseOnly:true});
    ({proxy,disconnect}=makeProxy(host=>['deb.debian.org','security.debian.org'].includes(host.toLowerCase())));
    proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
    vm.begin(config,proxy.address().port);await vm.bootPromise;if(vm.error)throw Error(vm.error);
    console.log('构建目录：',dir);
    for(let i=0;i<600;i++){
      await vm.poll();if(vm.ready)break;
      if(i%10===0)console.log(vm.phase,vm.setupText.slice(-200));
      await sleep(2500);
    }
    if(!vm.ready)throw Error('Debian 构建超时');
  }
  await vm.ensureDebianProfile();
  if((await vm.ssh(checkChineseFonts,{timeout:5000})).code!==0)throw Error('本次镜像未预装可用的中文字体');
  console.log('清理独立构建环境，移除测试文件、用户密钥和机器身份');
  const clean=await vm.ssh('sudo -n /bin/sh -s',{input:seal,timeout:30_000,max:3000});
  if(clean.code!==0)throw Error(clean.stderr);
  if(reuse){
    await fs.writeFile(path.join(dir,'acceptance-finished'),'sealed\n');
    for(let i=0;i<80;i++){
      const running=await vm.qmp('query-status').then(()=>true,()=>false);
      if(!running){vm.running=false;break;}
      await sleep(500);
    }
  }
  if(vm.running)await vm.stop();
  console.log('正在打包独立 QCOW2 镜像：',output);
  const partial=output+'.partial';
  await checked(qemuImg,['convert','-c','-O','qcow2','-o','compression_type=zstd',vm.overlay,partial],{timeout:600_000});
  await checked(qemuImg,['check','-q',partial],{timeout:120_000});
  const info=JSON.parse((await checked(qemuImg,['info','--output=json',partial])).toString());
  if(info['backing-filename'])throw Error('成品镜像不应依赖其他磁盘');
  await fs.rename(partial,output);
  await fs.writeFile(output+'.json',JSON.stringify({imageVersion:profile.imageVersion,base:'Debian 13 ARM64',format:'qcow2',
    virtualSize:info['virtual-size'],created:new Date().toISOString()},null,2));
  console.log('镜像已构建：',output);
}finally{
  if(vm?.running)await vm.stop().catch(()=>vm.stop(true)).catch(()=>{});
  disconnect?.();proxy?.close();
}
