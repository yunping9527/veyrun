import {spawn} from 'node:child_process';
import jpegEncoder from 'jpeg-js';
import {windows,guestArch,runtimeTool,sshExecutable,nullDevice,qemuBinary,machineOptions} from './host-platform.mjs';
import {guestImageProfile,guestImageName} from './guest-image-profile.mjs';
import {writeSeedDisk} from './seed-disk.mjs';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {disconnectGuestBrowser,probeGuestBrowser} from './guest-browser.mjs';
import {inspectQemuFrame,jpegSize} from './desktop-frame.mjs';
import {debianProfile,profileInstallScript} from './debian-profile.mjs';
import {GuestTerminal} from './guest-terminal.mjs';
import {applyInterfaceMode} from './interface-mode.mjs';
import {checkChineseFonts,chineseFontPackage} from './debian-fonts.mjs';
import {kaliProfile,kaliPayload,preparedKaliName} from './kali-profile.mjs';

export const sleep = ms => new Promise(r => setTimeout(r,ms));
export const quote = v => "'" + String(v).replaceAll("'", "'\\''") + "'";
export const proxyURL = 'http://10.0.2.100:3128';
export const displayEnv='DISPLAY=:0 XAUTHORITY=/home/robot/.Xauthority';
export const desktopImageName=/^desktop-[0-9a-f-]{36}\.jpg$/;
export const browserImageName=/^browser-[0-9a-f-]{36}\.jpg$/;
export const defaults = {cpus:4, memory:4096, disk:32, resolution:'1280x800', network:false, awake:true};
export const resolutions = ['1024x768','1280x800','1440x900','1600x900','1920x1080'];
export function validateVM(o) {
  const limits = {cpus:[1,os.availableParallelism()],memory:[2048,Math.floor(os.totalmem()/1048576)-3072],disk:[12,512]};
  const out = {};
  for (const [key,[min,max]] of Object.entries(limits)) {
    const val = Number(o[key]);
    if (!Number.isInteger(val) || val < min || val > max) throw Error(`${key} 范围：${min}–${max}`);
    out[key] = val;
  }
  if (!resolutions.includes(o.resolution)) throw Error('不支持的桌面分辨率');
  return {...out,resolution:o.resolution,network:o.network === true,awake:o.awake !== false};
}
export function run(exe,args,{timeout=30_000,input,signal,max=100_000,cwd,env,onOutput}={}) {
  return new Promise((resolve,reject) => {
    if (signal?.aborted) return reject(new Error('操作已暂停'));
    const p = spawn(exe,args,{cwd,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
    let started = true, reason = '', bytes = 0, output = [], stderr = '';
    const term = why => { if (started && !reason) { reason = why; p.kill('SIGKILL'); } };
    const abort = () => term('操作已暂停');
    const timer = setTimeout(() => term('操作超时'),timeout);
    signal?.addEventListener('abort',abort,{once:true});
    p.stdin.on('error',() => {});
    if (input && typeof input.pipe === 'function') {
      input.on('error', () => term('读取文件失败'));
      input.pipe(p.stdin);
      p.on('close', () => input.destroy());
    } else p.stdin.end(input);
    p.stdout.on('data', b => {
      if (bytes < max) output.push(b.subarray(0,max-bytes));
      bytes += b.length;
      onOutput?.(b,'stdout');
    });
    p.stderr.on('data', b => { stderr = (stderr + b.toString()).slice(-45_000); onOutput?.(b,'stderr'); });
    p.on('error', reject);
    p.on('close',(code) => {
      started = false;
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      if (reason) reject(new Error(reason));
      else resolve({code, stdout:Buffer.concat(output), stderr, truncated:bytes>max});
    });
  });
}
export async function checked(exe,args,options) {
  const r = await run(exe,args,options);
  if (r.code !== 0) throw Error((r.stderr.trim() || r.stdout.toString().trim() || `${exe} 退出代码 ${r.code}`).slice(-4000));
  return r.stdout;
}
export function freePort() {
  return new Promise((resolve,reject) => {
    const s=net.createServer();
    s.once('error',reject).listen(0,'127.0.0.1',() => {const {port}=s.address();s.close(e=>e?reject(e):resolve(port));});
  });
}
const baseName = 'debian-13-generic-arm64.qcow2';
export const preparedDebianName=version=>'veyrun-debian-13-arm64-'+version.slice(0,16)+'.qcow2';
export class VM {
  constructor(dir,root,read,write,{socketPrefix,imageDir=dir,ensureImage,managed=true,installer,provision,browserBridge=false,officialBaseOnly=false,customImage=false,kind='debian'}={}) {
    Object.assign(this,{dir,root,read,write,imageDir,ensureImage,managed,installer,provision,browserBridge,officialBaseOnly,customImage,kind});
    this.guestUser=kind==='kali'?'veyrun':'robot';
    this.guestHome='/home/'+this.guestUser;
    this.outputPath=this.guestHome+'/output';this.inboxPath=this.guestHome+'/inbox';
    this.displayEnv='DISPLAY=:0 XAUTHORITY='+this.guestHome+'/.Xauthority';
    this.profileMarker='/var/lib/veyrun-'+kind+'-profile';
    this.qmpPath=socketPrefix?socketPrefix+'.q':path.join(dir,'qmp.sock');
    this.vncPath=socketPrefix?socketPrefix+'.v':path.join(dir,'vnc.sock');
    this.browserPath=browserBridge?socketPrefix+'.b':null;
    this.key=path.join(dir,'vm-key');
    this.sshExecutable=sshExecutable();
    if(windows){
      this.qmpPort=read('qmpPort',null);this.vncPort=read('vncPort',null);
      this.proxyPort=read('proxyPort',0);
    }
    this.overlay=path.join(dir,'robot.qcow2');
    this.ready=false; this.sshUp=false; this.running=false; this.starting=false; this.error=''; this.phase=''; this.setupText='';this.geometry='';this.profileInstalled=false;
    this.chineseFonts=null;
    this.interfaceMode=read('interfaceMode','desktop');
    if(!['desktop','terminal'].includes(this.interfaceMode))throw Error('Invalid persisted guest interface mode');
  }
  status() {
    return {running:this.running,ready:this.ready,sshUp:this.sshUp,starting:this.starting,phase:this.phase,
      error:this.error,setupText:this.setupText||this.accelerationNotice||'',hasDisk:fs.existsSync(this.overlay),activeConfig:this.activeConfig ?? this.read('activeConfig',null),
      installMediaMounted:this.running&&this.read('installMediaMounted',false),browserReady:Boolean(this.browserReady),
      acceleration:this.acceleration??null,desktopProfile:this.managed&&this.profileInstalled?this.kind+'-v1':null,chineseFonts:this.chineseFonts};
  }
  get qmpEndpoint(){return windows?{host:'127.0.0.1',port:this.qmpPort||1}:this.qmpPath;}
  get vncEndpoint(){return windows?{host:'127.0.0.1',port:this.vncPort||1}:this.vncPath;}
  async qmp(execute,args) {
    return await new Promise((resolve,reject) => {
      const socket=net.createConnection(this.qmpEndpoint);
      let buf='';
      const fail = e => {socket.destroy();reject(e);};
      socket.setTimeout(1500,()=>fail(Error('虚拟机控制接口未响应')));
      socket.on('error',fail);
      socket.on('end',()=>fail(Error('虚拟机控制接口已关闭')));
      socket.setEncoding('utf8');
      socket.on('data',data=>{
        buf+=data;
        let i;
        while ((i=buf.indexOf('\n'))>=0) {
          const line=buf.slice(0,i);buf=buf.slice(i+1);
          let m;try{m=JSON.parse(line);}catch{continue;}
          if (m.QMP) socket.write(JSON.stringify({execute:'qmp_capabilities',id:'hello'})+'\n');
          else if(m.id==='hello'){
            if(m.error) return fail(Error(m.error.desc));
            socket.write(JSON.stringify({execute,arguments:args??{},id:'cmd'})+'\n');
          } else if (m.id==='cmd') {
            socket.end();
            if(m.error) reject(Error(m.error.desc));else resolve(m.return);
          }
        }
      });
    });
  }
  sshArgs(command) {
    const port=this.read('sshPort',null);
    if (!port) throw Error('虚拟机尚未初始化');
    return ['-F',windows?'none':nullDevice,'-p',String(port),'-i',this.key,'-o','BatchMode=yes','-o','ConnectTimeout=3',
      '-o','ServerAliveInterval=5','-o','ServerAliveCountMax=2','-o','IdentitiesOnly=yes',
      '-o','StrictHostKeyChecking=accept-new','-o',`UserKnownHostsFile="${path.join(this.dir,'known_hosts').replaceAll('\\','/').replaceAll('"','\\"')}"`,
      '-o','LogLevel=ERROR','-T',this.guestUser+'@127.0.0.1',command];
  }
  async ssh(command,options) { return await run(this.sshExecutable,this.sshArgs(command),options); }
  closeProxyTunnel(){
    const child=this.proxyTunnel;this.proxyTunnel=null;this.proxyTunnelReady=false;
    if(child){child.stdin.destroy();child.kill();}
  }
  async ensureWindowsProxy(){
    if(!windows)return;
    if(!Number.isInteger(this.proxyPort)||this.proxyPort<1||this.proxyPort>65535)throw Error('The local VM proxy is not listening.');
    if(this.proxyTunnelReady&&this.proxyTunnel?.exitCode===null&&!this.proxyTunnel.killed)return;
    if(this.proxyTunnelStart)return this.proxyTunnelStart;
    this.proxyTunnelStart=(async()=>{
      if(!this.proxyGuestConfigured){
        const setup=await this.ssh('sudo -n /bin/sh -s',{input:`set -eu
ip address replace 10.0.2.100/32 dev lo
printf 'GatewayPorts clientspecified\\n' > /etc/ssh/sshd_config.d/01-veyrun-proxy.conf
/usr/sbin/sshd -t
systemctl reload ssh
` ,timeout:10000});
        if(setup.code!==0)throw Error('Could not prepare the guest proxy tunnel: '+setup.stderr.slice(-400));
        this.proxyGuestConfigured=true;
      }
      this.closeProxyTunnel();
      const args=['-o','ExitOnForwardFailure=yes','-R',`10.0.2.100:3128:127.0.0.1:${this.proxyPort}`,
        ...this.sshArgs("printf '__VEYRUN_PROXY_READY__\\n'; cat")];
      const child=spawn(this.sshExecutable,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});
      this.proxyTunnel=child;let stderr='',stdout='';
      child.stdin.on('error',()=>{});
      child.stderr.on('data',chunk=>stderr=(stderr+chunk.toString()).slice(-2000));
      child.once('close',()=>{if(this.proxyTunnel===child){this.proxyTunnel=null;this.proxyTunnelReady=false;}});
      await new Promise((resolve,reject)=>{
        const finish=error=>{clearTimeout(timer);child.removeListener('error',failed);child.removeListener('exit',exited);child.stdout.removeListener('data',read);error?reject(error):resolve();};
        const failed=error=>finish(error),exited=()=>finish(Error('Guest proxy tunnel closed: '+stderr));
        const read=chunk=>{stdout+=chunk.toString();if(stdout.includes('__VEYRUN_PROXY_READY__'))finish();};
        const timer=setTimeout(()=>{finish(Error('Guest proxy tunnel startup timed out: '+stderr));child.kill();},12000);
        child.once('error',failed);child.once('exit',exited);child.stdout.on('data',read);
      });
      this.proxyTunnelReady=true;
    })().catch(error=>{this.closeProxyTunnel();throw error;}).finally(()=>this.proxyTunnelStart=null);
    return this.proxyTunnelStart;
  }
  profile(){
    return this.profilePromise??=guestImageProfile(this.root,this.kind);
  }
  async preparedBase({required=this.customImage}={}){
    try{
      const profile=await this.profile();
      const file=path.join(this.imageDir,guestImageName(this.kind,profile.imageVersion));
      const manifest=JSON.parse(await fsp.readFile(file+'.json','utf8'));
      if(manifest.imageVersion!==profile.imageVersion||manifest.arch&&manifest.arch!==guestArch||manifest.format!=='qcow2'||
        !Number.isSafeInteger(manifest.virtualSize)||manifest.virtualSize<=0||manifest.virtualSize>512*1073741824||
        !(await fsp.stat(file)).isFile())throw Error('镜像不可用');
      return {file,manifest};
    }catch{
      if(required)throw Error((this.kind==='kali'?'Kali Linux':'Debian')+' 定制镜像尚未就绪');
      return null;
    }
  }
  async debianBase(){
    if(!this.officialBaseOnly){
      const prepared=await this.preparedBase();
      if(prepared)return prepared.file;
    }
    return path.join(this.imageDir,baseName);
  }
  async ensureDebianProfile(){
    if(!this.managed)throw Error('当前虚拟机没有系统控制接口');
    if(this.profileInstalled)return;
    const profile=await this.profile();
    const check=await this.ssh('cat '+this.profileMarker+' 2>/dev/null && test -x /usr/local/bin/veyrun-desktop && test -x /usr/local/sbin/veyrun-terminal',{timeout:4500,max:128});
    if(check.code!==0||check.stdout.toString().trim()!==profile.version){
      const result=await this.ssh('sudo -n /bin/sh -s',{input:profileInstallScript(profile),timeout:15000,max:3000});
      if(result.code!==0)throw Error('Linux 桌面配置升级失败：'+result.stderr.slice(-350));
      const config=this.activeConfig??this.read('activeConfig',defaults);
      if(this.interfaceMode==='desktop')await this.ssh(`printf '%s\\n' ${quote(config.resolution)} | sudo -n tee /etc/local-robot-resolution >/dev/null; ${this.displayEnv} /usr/local/bin/local-robot-display`,{timeout:4500});
    }
    this.profileInstalled=true;
  }
  async ensureDebianChineseFonts(){
    if(!this.managed)throw Error('当前虚拟机没有 Debian 中文字体配置');
    if((await this.ssh(checkChineseFonts,{timeout:5000})).code===0)return;
    const file=await chineseFontPackage(this.imageDir,(url,dest)=>checked('/usr/bin/curl',
      ['--fail','--silent','--show-error','--retry','2','--connect-timeout','12','--max-time','180','--output',dest,url],
      {timeout:200_000,max:2000}));
    const install="set -eu; f=$(mktemp --suffix=.deb); trap 'unlink \"$f\"' EXIT; cat > \"$f\"; dpkg -i \"$f\"; fc-cache -f";
    const r=await this.ssh('sudo -n /bin/bash -c '+quote(install),{input:fs.createReadStream(file),timeout:120_000,max:4000});
    if(r.code!==0||(await this.ssh(checkChineseFonts,{timeout:5000})).code!==0)
      throw Error('Debian 中文字体安装失败：'+r.stderr.slice(-450));
  }
  refreshDebianChineseFonts(){
    if(this.chineseFonts==='ready'||this.chineseFonts==='checking'||Date.now()<(this.chineseFontsRetryAt??0))return;
    this.chineseFonts='checking';
    void this.ensureDebianChineseFonts().then(()=>{this.chineseFonts='ready';}).catch(e=>{
      this.chineseFonts='retrying';
      this.chineseFontsRetryAt=Date.now()+60_000;
      console.error('Debian 中文字体:',e.message);
    });
  }
  async desktopState(signal){
    const r=await this.ssh('/usr/local/bin/veyrun-desktop status',{signal,timeout:4000,max:1024});
    let state;
    if(r.code===0)try{state=JSON.parse(r.stdout.toString());}catch{}
    if(!state||!Number.isInteger(state.width)||!Number.isInteger(state.height)||state.width<1||state.height<1||!/^\d{1,12}$/.test(state.window))
      throw Object.assign(Error('无法读取 Linux 当前桌面状态'),{code:'DISPLAY_INACTIVE'});
    return state;
  }
  async desktopInput(action,signal){
    if(!this.managed)throw Error('当前虚拟机没有系统控制接口');
    return await this.ssh('/usr/local/bin/veyrun-desktop input',{input:JSON.stringify(action),timeout:20_000,max:3000,signal});
  }
  async terminal(action,owner,signal,onOutput,onClose){
    if(!this.managed||!this.profileInstalled)throw Error('Linux 交互终端尚未就绪');
    if(!owner)throw Error('交互终端必须绑定当前会话');
    if(this.rootTerminal&&this.rootTerminal.owner!==owner)
      throw Error('交互终端由其他会话占用');
    if(action.op==='close'){
      this.closeTerminal(owner);
      return {code:0,stdout:Buffer.from('交互终端已关闭'),stderr:'',truncated:false};
    }
    if(action.op==='start'){
      if(!this.rootTerminal||this.rootTerminal.ended)this.rootTerminal=new GuestTerminal(this,owner,onOutput,onClose);
    }else if(!this.rootTerminal)throw Error('请先启动交互终端');
    return await this.rootTerminal.act(action,signal);
  }
  closeTerminal(owner){
    if(!this.rootTerminal||owner&&this.rootTerminal.owner!==owner)return;
    this.rootTerminal.close();this.rootTerminal=null;
  }
  async debianSnapshot(signal,{save=false,includeImage=true,requireVisible=false}={}){
    signal?.throwIfAborted();
    const before=await this.desktopState(signal);
    const temp=await fsp.mkdtemp(path.join(os.tmpdir(),'veyrun-frame-'));
    try{
      const ppm=path.join(temp,'frame.ppm'),jpegFile=path.join(temp,'frame.jpg');
      // QMP and VNC use the same virtual display scanout. Do not crop or scale.
      await this.qmp('screendump',{filename:ppm,format:'ppm'});
      if((await fsp.stat(ppm)).size>26_000_000)throw Error('桌面画面超出读取上限');
      const frame=inspectQemuFrame(await fsp.readFile(ppm),{blackIsInactive:requireVisible});
      if(!frame.active)throw Object.assign(Error('虚拟显示器当前没有桌面画面'),{code:'DISPLAY_INACTIVE'});
      const after=await this.desktopState(signal);
      if(before.width!==after.width||before.height!==after.height||before.window!==after.window||frame.width!==after.width||frame.height!==after.height)
        throw Object.assign(Error('截图时桌面窗口或尺寸发生变化，请重新截图'),{code:'FRAME_CHANGED'});
      const jpeg=await this.encodeFrame(ppm,frame,90,signal),size=jpegSize(jpeg);
      if(!size||size.width!==frame.width||size.height!==frame.height||jpeg.length>4_000_000||jpeg.at(-2)!==255||jpeg.at(-1)!==217)
        throw Error('桌面图像不完整或尺寸不一致');
      const folder=this.outputPath+'/screenshots';
      const destination=save?folder+'/desktop-'+randomUUID()+'.jpg':null;
      if(destination){
        const r=await this.ssh(`umask 077; mkdir -p ${quote(folder)} && p=$(mktemp ${quote(folder+'/frame.XXXXXXXX')}) || exit 1; trap 'rm -f "$p"' EXIT; cat > "$p" && mv -T -- "$p" ${quote(destination)}`,{input:jpeg,signal,timeout:10000});
        if(r.code!==0)throw Error('无法保存桌面截图');
      }
      return {path:destination,fingerprint:createHash('sha256').update(jpeg).digest('hex'),jpeg:includeImage?jpeg:null,frame:after};
    }finally{await fsp.rm(temp,{recursive:true,force:true});}
  }
  async encodeFrame(ppm,frame,quality,signal){
    signal?.throwIfAborted();
    if(!windows){
      const file=ppm+'.jpg';
      await checked('/usr/bin/sips',['-s','format','jpeg','-s','formatOptions',String(quality),ppm,'--out',file],{signal,timeout:8000});
      return fsp.readFile(file);
    }
    const buffer=await fsp.readFile(ppm),header=/^P6\n\d+ \d+\n255\n/.exec(buffer.subarray(0,40).toString('ascii'));
    const rgb=buffer.subarray(header[0].length),rgba=Buffer.alloc(frame.width*frame.height*4);
    for(let i=0,j=0;i<rgb.length;i+=3,j+=4){rgba[j]=rgb[i];rgba[j+1]=rgb[i+1];rgba[j+2]=rgb[i+2];rgba[j+3]=255;}
    return jpegEncoder.encode({data:rgba,width:frame.width,height:frame.height},quality).data;
  }
  async desktopSnapshot(signal,{save=false,includeImage=true}={}) {
    if(!this.managed){
      signal?.throwIfAborted();
      const folder=path.join(this.dir,'desktop-screenshots');
      await fsp.mkdir(folder,{recursive:true,mode:0o700});
      const name='desktop-'+randomUUID()+'.jpg';
      const temp=await fsp.mkdtemp(path.join(folder,'.capture-'));
      try{
        const ppm=path.join(temp,'frame.ppm'),jpeg=path.join(temp,name);
        await this.qmp('screendump',{filename:ppm,format:'ppm'});
        if((await fsp.stat(ppm)).size>26_000_000)throw Error('桌面画面超出读取上限');
        const frame=inspectQemuFrame(await fsp.readFile(ppm));
        if(!frame.active)throw Object.assign(Error('虚拟显示器当前没有桌面画面'),{code:'DISPLAY_INACTIVE'});
        const bytes=await this.encodeFrame(ppm,frame,75,signal);
        if(save)await fsp.writeFile(path.join(folder,name),bytes,{mode:0o600});
        return {path:save?'desktop-screenshots/'+name:null,fingerprint:createHash('sha256').update(bytes).digest('hex'),
          jpeg:includeImage?bytes:null,frame:jpegSize(bytes)};
      }finally{await fsp.rm(temp,{recursive:true,force:true});}
    }
    return await this.debianSnapshot(signal,{save,includeImage});
  }
  async captureFrame(signal) {
    const snapshot=await this.desktopSnapshot(signal);
    if(!snapshot.jpeg)throw Error('桌面图像超出读取限制或格式不完整');
    return snapshot;
  }
  async capture(signal) {return (await this.captureFrame(signal)).jpeg;}
  async storeBrowserShot(jpeg,{save=false,includeImage=true}={}) {
    if(!Buffer.isBuffer(jpeg)||jpeg.length>4_000_000||jpeg[0]!==255||jpeg[1]!==216||jpeg.at(-2)!==255||jpeg.at(-1)!==217)
      throw Error('无法读取有效的浏览器 JPEG 截图');
    const name=save?'browser-'+randomUUID()+'.jpg':null;
    if(name){
      const folder=path.join(this.dir,'desktop-screenshots');
      await fsp.mkdir(folder,{recursive:true,mode:0o700});
      await fsp.writeFile(path.join(folder,name),jpeg,{mode:0o600,flag:'wx'});
    }
    return {path:name?'desktop-screenshots/'+name:null,fingerprint:createHash('sha256').update(jpeg).digest('hex'),jpeg:includeImage?jpeg:null,frame:jpegSize(jpeg)};
  }
  async seed(config) {
    if(windows)return this.windowsSeed(config);
    if (!fs.existsSync(this.key))
      await checked('/usr/bin/ssh-keygen',['-q','-t','ed25519','-N','','-C','veyrun-guest','-f',this.key]);
    const pub=(await fsp.readFile(this.key+'.pub','utf8')).trim();
    const seedDir=path.join(this.dir,'seed-src'), iso=path.join(this.dir,'seed.iso');
    await fsp.mkdir(seedDir,{recursive:true});
    const profile=await this.profile();
    const files={
      ...profile.build,...profile.files,
      '/etc/apt/apt.conf.d/81local-robot':[`Acquire::http::Proxy "${proxyURL}";\nAcquire::https::Proxy "${proxyURL}";\nAcquire::Languages "none";\n`,'0644'],
      '/etc/environment':[`http_proxy="${proxyURL}"\nhttps_proxy="${proxyURL}"\nHTTP_PROXY="${proxyURL}"\nHTTPS_PROXY="${proxyURL}"\nno_proxy="localhost,127.0.0.1"\n`,'0644'],
      '/etc/local-robot-resolution':[`${config.resolution}\n`,'0644'],
      '/etc/chromium/policies/managed/local-robot.json':[JSON.stringify({ProxyMode:'fixed_servers',ProxyServer:proxyURL,ProxyBypassList:'localhost;127.0.0.1'}),'0644'],
    };
    const cloud = {
      users:[{name:'robot',groups:['sudo','audio','video'],shell:'/bin/bash',sudo:'ALL=(ALL) NOPASSWD:ALL',
        lock_passwd:true,ssh_authorized_keys:[pub]}],
      ssh_pwauth:false,disable_root:true,ssh_deletekeys:true,ssh_genkeytypes:['ed25519'],
      apt:{preserve_sources_list:true},package_update:false,package_upgrade:false,
      write_files:Object.entries(files).map(([file,[content,permissions]])=>({path:file,content,permissions})),
      runcmd:[['systemctl','daemon-reload'],['systemctl','enable','local-robot-bootstrap.service'],
        ['systemctl','start','--no-block','local-robot-bootstrap.service']],
    };
    await fsp.writeFile(path.join(seedDir,'user-data'),'#cloud-config\n'+JSON.stringify(cloud,null,2));
    await fsp.writeFile(path.join(seedDir,'meta-data'),'instance-id: local-robot-'+createHash('sha256').update(pub).digest('hex').slice(0,20)+'\nlocal-hostname: robot-workspace\n');
    await checked('/usr/bin/hdiutil',['makehybrid','-iso','-joliet','-default-volume-name','CIDATA','-o',iso,seedDir]);
  }
  async windowsSeed(config){
    await fsp.mkdir(this.dir,{recursive:true});
    if(!fs.existsSync(this.key)){
      await checked(path.join(process.env.ROBOT_QEMU_DIR??path.resolve('dist/runtime'),'ssh/ssh-keygen.exe'),['-q','-t','ed25519','-N','','-C','veyrun-guest','-f',this.key]);
      const account=process.env.USERDOMAIN?process.env.USERDOMAIN+'\\'+process.env.USERNAME:process.env.USERNAME;
      if(!account)throw Error('Cannot identify the Windows account for SSH key permissions.');
      await checked('icacls.exe',[this.key,'/inheritance:r','/grant:r',account+':F']);
    }
    const output=path.join(this.dir,'seed.img');
    await writeSeedDisk(output,{'instance.json':JSON.stringify({publicKey:(await fsp.readFile(this.key+'.pub','utf8')).trim(),resolution:config.resolution})},'VEYRUN_SEED');
    return {output};
  }
  async kaliSeed(config){
    if(windows)return this.windowsSeed(config);
    await fsp.mkdir(this.dir,{recursive:true,mode:0o700});
    if(!fs.existsSync(this.key))await checked('/usr/bin/ssh-keygen',['-q','-t','ed25519','-N','','-C','veyrun-guest','-f',this.key]);
    const passwordFile=path.join(this.dir,'desktop-password');
    if(!fs.existsSync(passwordFile))await fsp.writeFile(passwordFile,randomUUID()+randomUUID(),{mode:0o600,flag:'wx'});
    const password=(await fsp.readFile(passwordFile,'utf8')).trim();
    const passwordHash=(await checked(process.env.ROBOT_OPENSSL??'/opt/homebrew/bin/openssl',['passwd','-6','-stdin'],{input:password+'\n'})).toString().trim();
    const instance={publicKey:(await fsp.readFile(this.key+'.pub','utf8')).trim(),passwordHash,resolution:config.resolution};
    const payload=kaliPayload(await this.profile(),instance);
    const stage=await fsp.mkdtemp(path.join(this.dir,'.control-')),output=path.join(this.dir,'control.iso');
    const partial=stage+'.iso';
    try{
      for(const [name,content] of Object.entries(payload))await fsp.writeFile(path.join(stage,name),content,{mode:0o600});
      await checked('/usr/bin/hdiutil',['makehybrid','-iso','-joliet','-default-volume-name','VEYRUN_KALI','-o',partial,stage]);
      await fsp.rename(partial,output);
    }finally{await fsp.rm(stage,{recursive:true,force:true});await fsp.rm(partial,{force:true});}
    return {output,payload};
  }
  begin(config,proxyPort,{installer=false}={}) {
    if(this.starting || this.running) throw Error('虚拟机已启动或正在准备');
    this.starting=true;this.error='';this.setupText='';this.phase='检查本机工具';
    this.bootPromise=this.boot(config,proxyPort,installer).catch(e=>{this.error=e.message;this.phase='启动失败';}).finally(()=>this.starting=false);
  }
  async boot(config,proxyPort,install) {
    if(windows){this.proxyPort=proxyPort;this.write('proxyPort',proxyPort);this.proxyGuestConfigured=false;}
    if(install&&this.customImage)throw Error('此虚拟机仅使用 Veyrun 定制镜像');
    const envPath=process.env.ROBOT_QEMU_DIR ?? (windows?path.resolve('dist/runtime'):'/opt/homebrew');
    const firmware=path.join(envPath,'share','qemu',windows?'bios-256k.bin':'edk2-aarch64-code.fd');
    const qemu=qemuBinary(),img=runtimeTool('qemu-img');
    if(!(process.platform==='darwin'&&process.arch==='arm64'||windows&&process.arch==='x64'))throw Error('Requires Apple Silicon macOS or x64 Windows.');
    if(!windows&&[this.qmpPath,this.vncPath,this.browserPath].filter(Boolean).some(file=>Buffer.byteLength(file)>=104)) throw Error('数据目录路径太长，请使用较短的 ROBOT_DATA_DIR');
    for (const filename of [qemu,img,firmware]) if(!fs.existsSync(filename)) throw Error('Bundled QEMU runtime is missing: '+filename);
    try {await this.qmp('query-status');this.running=true;return;} catch {}
    const pidfile=path.join(this.dir,'qemu.pid');
    if(!windows&&fs.existsSync(pidfile)) {
      const pid=Number(fs.readFileSync(pidfile,'utf8'));
      const p=await run('/bin/ps',['-p',String(pid),'-o','command=']);
      if(p.code===0 && p.stdout.toString().includes(this.qmpPath)) throw Error('QEMU 仍在运行但控制接口不可用');
    }
    for(const stale of (windows?[pidfile]:[pidfile,this.qmpPath,this.vncPath,this.browserPath]).filter(Boolean)) await fsp.rm(stale,{force:true});
    if(windows){
      if(this.kind==='debian')await this.windowsSeed(config);
      if(!this.qmpPort){this.qmpPort=await freePort();this.write('qmpPort',this.qmpPort);}
      if(!this.vncPort){this.vncPort=await freePort();this.write('vncPort',this.vncPort);}
      if(this.vncPort<5900){this.vncPort=await freePort();this.write('vncPort',this.vncPort);}
    }
    if(windows)await this.preparedBase({required:true});
    const kaliSeed=this.kind==='kali'?await this.kaliSeed(config):null;
    if(this.kind==='kali'&&!install&&!fs.existsSync(this.overlay)&&!this.officialBaseOnly){
      const prepared=await this.preparedBase();
      if(prepared){
        if(config.disk*1073741824<prepared.manifest.virtualSize)throw Error('虚拟磁盘不能小于 Kali 成品镜像');
        await checked(img,['create','-f','qcow2','-F','qcow2','-b',path.relative(this.dir,prepared.file),this.overlay,config.disk+'G']);
      }
    }
    let media=null;
    if(this.installer&&(install||!fs.existsSync(this.overlay))){
      const iso=await this.installer(text=>{this.setupText=text;this.phase='准备安装镜像';});
      if(!install&&this.provision){
        this.phase='自动安装 Kali';
        await this.provision({dir:this.dir,iso,config,qemu,img,firmware,payload:kaliSeed?.payload,output:text=>{this.setupText=text;}});
        this.write('diskSize',config.disk);
      }else media=iso;
    }
    this.setupText='';
    if (!fs.existsSync(this.overlay)) {
      const tmp=this.overlay+'.new';
      await fsp.rm(tmp,{force:true});
      if(this.managed&&this.kind==='debian'){
        this.phase='准备 Debian '+guestArch+' 系统镜像';
        const image=await this.debianBase();
        const output=b=>this.setupText=b.toString().trim().slice(-350);
        if(!fs.existsSync(image)){
          if(this.ensureImage)await this.ensureImage(output);
          else await checked(path.join(this.root,'scripts','download-image.sh'),[this.imageDir],{timeout:1_240_000,onOutput:output});
        }
        this.phase='生成虚拟机磁盘和初始化配置';
        await fsp.rm(path.join(this.dir,'seed.iso'),{force:true});
        await this.seed(config);
        await checked(img,['create','-f','qcow2','-F','qcow2','-b',path.relative(this.dir,image),tmp,config.disk+'G']);
      }else if(this.installer){
        this.phase='创建系统磁盘';
        await checked(img,['create','-f','qcow2',tmp,config.disk+'G']);
      }else throw Error('找不到已导入的系统磁盘');
      await fsp.rename(tmp,this.overlay);
      this.write('diskSize',config.disk);
    } else {
      const info=JSON.parse((await checked(img,['info','--output=json',this.overlay])).toString());
      const gb=info['virtual-size']/1073741824;
      if(config.disk<gb) throw Error('现有虚拟硬盘不能在这里缩小');
      if(config.disk>gb) await checked(img,['resize',this.overlay,config.disk+'G']);
      this.write('diskSize',config.disk);
    }
    let sport=this.read('sshPort',null);
    if (this.managed&&!sport) {sport=await freePort();this.write('sshPort',sport);}
    this.phase='启动 QEMU 虚拟机';
    const relay=windows?'':`,guestfwd=tcp:10.0.2.100:3128-cmd:/usr/bin/nc 127.0.0.1 ${proxyPort}`;
    // Restricted user networking keeps egress on the host proxy only. An explicit
    // opt-in gives the guest its own NAT path so ICMP and TCP connect probes work;
    // the guest firewall keeps the host and private ranges out of that path.
    const restrictive=process.env.VEYRUN_VM_UNRESTRICTED==='1'?'':'restrict=on,';
    const netdev=`user,id=net0,${restrictive}hostfwd=tcp:127.0.0.1:${sport}-:22${relay}`;
    const browserNet=this.browserBridge&&!media;
    const appNet=browserNet?`user,id=net0,restrict=on,hostfwd=unix:${this.browserPath.replaceAll(',',',,')}-:19221,guestfwd=tcp:10.0.2.100:3128-cmd:/usr/bin/nc 127.0.0.1 ${proxyPort}`:null;
    const appMedia=kaliSeed?.output??(browserNet?await this.browserMedia():null);
    let efi=windows?[]:['-bios',firmware];
    if(this.installer&&!windows){
      const vars=path.join(this.dir,'uefi-vars.fd'),escapeOpt=value=>value.replaceAll(',',',,');
      if(!fs.existsSync(vars))await fsp.copyFile(path.join(envPath,'share','qemu','edk2-arm-vars.fd'),vars);
      efi=['-drive','if=pflash,format=raw,unit=0,readonly=on,file='+escapeOpt(firmware),
        '-drive','if=pflash,format=raw,unit=1,file='+escapeOpt(vars)];
    }
    const args=['-L',path.join(envPath,'share','qemu'),'-name','Veyrun Linux',...machineOptions(process.platform,{software:this.read('softwareEmulation',false)}),'-smp',String(config.cpus),'-m',String(config.memory),
      ...efi,...(windows?['-vga','none']:[]),'-display','none','-vnc',windows?`127.0.0.1:${this.vncPort-5900}`:`unix:${this.vncPath}`,
      '-qmp',windows?`tcp:127.0.0.1:${this.qmpPort},server=on,wait=off`:`unix:${this.qmpPath},server=on,wait=off`,'-pidfile',pidfile,...(windows?[]:['-daemonize']),'-monitor','none',
      '-serial',`file:${path.join(this.dir,'vm-serial.log')}`,
      '-blockdev',JSON.stringify({driver:'qcow2','node-name':'system-disk',file:{driver:'file',filename:this.overlay}}),
      '-device','virtio-blk-pci,drive=system-disk'+(this.installer?`,bootindex=${media?2:1}`:''),
      ...(media?['-blockdev',JSON.stringify({driver:'raw','read-only':true,'node-name':'install-cd',file:{driver:'file',filename:media}}),
        '-device','virtio-scsi-pci,id=cd-controller','-device','scsi-cd,drive=install-cd,bus=cd-controller.0,bootindex=1']:[]),
      ...(appMedia?['-blockdev',JSON.stringify({driver:'raw','read-only':true,'node-name':'apps-cd',file:{driver:'file',filename:appMedia}}),
        ...(windows?['-device','virtio-blk-pci,drive=apps-cd']:['-device','virtio-scsi-pci,id=cd-controller','-device','scsi-cd,drive=apps-cd,bus=cd-controller.0'])]:[]),
      ...(this.managed?[...(this.kind==='debian'?['-blockdev',JSON.stringify({driver:'raw','read-only':true,'node-name':'seed-disk',file:{driver:'file',filename:path.join(this.dir,windows?'seed.img':'seed.iso')}}),
        '-device','virtio-blk-pci,drive=seed-disk']:[]),'-netdev',netdev,'-device','virtio-net-pci,netdev=net0']:
        appNet?['-netdev',appNet,'-device','virtio-net-pci,netdev=net0']:['-nic','none']),
      '-device','virtio-gpu-pci',
      '-device','qemu-xhci','-device','usb-kbd','-device','usb-tablet','-device','virtio-rng-pci'];
    if(windows){
      await this.launchWindows(qemu,args);
    }else await checked(qemu,args,{timeout:30_000});
    if(appNet)await fsp.chmod(this.browserPath,0o600);
    this.running=true;this.ready=false;this.sshUp=false;this.activeConfig=config;
    this.write('activeConfig',config);
    this.write('installMediaMounted',Boolean(media));
    this.phase=media?'安装镜像已启动':'等待 Linux 启动';
  }
  async launchWindows(qemu,args){
    const launch=async command=>{
      const log=fs.openSync(path.join(this.dir,'qemu.log'),'a');
      const child=spawn(qemu,command,{detached:true,windowsHide:true,stdio:['ignore',log,log]});fs.closeSync(log);
      let failure;child.once('error',e=>{failure=e;});
      for(let i=0;i<900;i++){
        if(failure)throw failure;
        if(child.exitCode!==null)throw Error((await fsp.readFile(path.join(this.dir,'qemu.log'),'utf8')).slice(-2000));
        if(await this.qmp('query-status').then(()=>true,()=>false)){child.unref();return;}
        await sleep(100);
      }
      child.kill();throw Error('QEMU did not open its control port within 90 seconds. '+(await fsp.readFile(path.join(this.dir,'qemu.log'),'utf8')).slice(-2000));
    };
    try{await launch(args);this.acceleration=this.read('softwareEmulation',false)?'tcg':'whpx';}
    catch(error){
      if(this.read('softwareEmulation',false)||!/WHPX|hypervisor|accelerator|whpx|No accelerator/i.test(error.message))throw error;
      const fallback=[...args],at=fallback.indexOf('-accel');fallback[at+1]='tcg,thread=multi';fallback[fallback.indexOf('-cpu')+1]='max';
      await launch(fallback);this.acceleration='tcg';
      this.accelerationNotice='当前使用软件模拟，速度较慢。可启用 Windows 虚拟机监控程序平台以使用硬件加速。';
    }
  }
  async browserMedia(){
    const source=await fsp.mkdtemp(path.join(this.dir,'.apps-'));
    const output=path.join(this.dir,'apps.iso'),image=source+'.iso';
    try{
      await Promise.all([
        fsp.copyFile(path.join(this.root,'lib','guest-browser.py'),path.join(source,'browser.py')),
        fsp.copyFile(path.join(this.root,'lib','guest-browser-install.sh'),path.join(source,'setup.sh')),
        fsp.copyFile(path.join(this.root,'lib','guest-display.sh'),path.join(source,'display.sh'))
      ]);
      await checked('/usr/bin/hdiutil',['makehybrid','-iso','-joliet','-default-volume-name','VEYRUN_APPS','-o',image,source]);
      await fsp.rename(image,output);
      return output;
    }finally{await Promise.all([fsp.rm(source,{force:true,recursive:true}),fsp.rm(image,{force:true})]);}
  }
  async stop(hard=false) {
    if(this.starting) throw Error('请等待虚拟机启动完成');
    if(!this.running) return;
    this.closeProxyTunnel();
    this.closeTerminal();
    if(!hard) {
      const poweroff=this.managed&&this.sshUp?await this.ssh('sudo -n systemctl poweroff --no-block',{timeout:5000}).catch(()=>null):null;
      if(poweroff?.code!==0)await this.qmp('system_powerdown');
      for(let i=0;i<30;i++) {
        await sleep(650);
        try {await this.qmp('query-status');} catch {this.running=this.ready=this.sshUp=this.browserReady=false;this.profileInstalled=false;disconnectGuestBrowser(this);return;}
      }
      throw Error('虚拟机未响应关机请求，可以使用强制停机');
    }
    try {await this.qmp('quit');} catch(e){if(e.code!=='ECONNREFUSED' && !e.message.includes('已关闭')) throw e;}
    this.running=this.ready=this.sshUp=this.browserReady=false;this.profileInstalled=false;disconnectGuestBrowser(this);
  }
  async poll() {
    if(this.starting) return;
    try {await this.qmp('query-status');} catch {
      this.closeProxyTunnel();this.proxyGuestConfigured=false;
      this.ready=this.running=this.sshUp=this.browserReady=false;this.profileInstalled=false;this.appliedInterfaceMode=null;disconnectGuestBrowser(this);
      this.closeTerminal();
      if(!this.error)this.phase='已关机';
      return;
    }
    this.running=true;
    if(!this.managed){
      this.browserReady=this.browserBridge&&fs.existsSync(this.browserPath)&&await probeGuestBrowser(this.browserPath);
      this.phase=this.read('installMediaMounted',false)?'安装镜像已启动':'桌面已启动';return;
    }
    try {
      const cmd=`printf 'online\\n'; if test -f /var/lib/local-robot-ready; then printf 'installed\\n'; if pgrep -u ${this.guestUser} -x xfwm4 >/dev/null && pgrep -u ${this.guestUser} -x xfce4-panel >/dev/null; then ${this.displayEnv} xdotool getdisplaygeometry 2>/dev/null || true; fi; else sudo tail -n 3 /var/log/${this.kind==='kali'?'veyrun-kali':'local-robot'}-bootstrap.log 2>/dev/null || true; fi`;
      const s=await this.ssh(cmd,{timeout:4500,max:3500});
      const [,indicator,geometry]=s.stdout.toString().trim().split('\n');
      this.sshUp=s.code===0 && s.stdout.toString().startsWith('online\n');
      if(this.sshUp&&windows){
        try{await this.ensureWindowsProxy();}
        catch(error){this.ready=false;this.phase='等待虚拟机网络通道';this.setupText=error.message;return;}
      }
      if(this.sshUp&&indicator==='installed'&&this.appliedInterfaceMode!==this.interfaceMode){
        await applyInterfaceMode(this,this.interfaceMode);
        this.appliedInterfaceMode=this.interfaceMode;
      }
      const desktopReady=this.sshUp && indicator==='installed' && (this.interfaceMode==='terminal'||/^\d+ \d+$/.test(geometry??''));
      if(desktopReady&&!this.profileInstalled){
        this.ready=false;this.phase='正在加载 Linux 桌面接口';
        try{await this.ensureDebianProfile();}
        catch(e){this.setupText=e.message;return;}
      }
      if(this.interfaceMode==='desktop'&&desktopReady&&this.profileInstalled&&!this.ready){
        try{await this.debianSnapshot(undefined,{includeImage:false,requireVisible:true});}
        catch(e){this.phase='等待桌面显示';this.setupText=e.message;return;}
      }
      this.ready=desktopReady&&this.profileInstalled;
      if(this.ready && !this.read('provisioned',false)) this.write('provisioned',true);
      if(this.ready){
        if(this.interfaceMode==='terminal'){this.phase='终端就绪';this.setupText='';return;}
        this.refreshDebianChineseFonts();
        const config=this.activeConfig ?? this.read('activeConfig',defaults);
        this.geometry=geometry.replace(' ','x');
        if(this.geometry!==config.resolution && this.lastResolutionAttempt!==config.resolution) {
          this.lastResolutionAttempt=config.resolution;
          await this.ssh(`printf '%s\\n' ${quote(config.resolution)} | sudo tee /etc/local-robot-resolution >/dev/null; ${this.displayEnv} /usr/local/bin/local-robot-display`,{timeout:3500}).catch(()=>{});
        }
        this.phase='桌面就绪';
      } else this.phase=this.sshUp?(indicator==='installed'?'等待图形会话启动':'正在安装桌面和工具'):'等待 Linux 启动';
      this.setupText=this.sshUp && !this.ready && indicator!=='installed' ? s.stdout.toString().split('\n').slice(1).join('\n').trim() : '';
    } catch {this.sshUp=false;this.ready=false;this.phase='等待 Linux 启动';}
  }
  async setInterfaceMode(mode,timeoutMs){
    const previous=this.interfaceMode;
    if(!this.running){this.interfaceMode=mode;this.write('interfaceMode',mode);return;}
    try{
      await applyInterfaceMode(this,mode,undefined,timeoutMs);
      this.interfaceMode=mode;this.appliedInterfaceMode=mode;this.ready=false;
      const deadline=Date.now()+timeoutMs;
      do{await this.poll();if(this.ready)break;await sleep(500);}while(Date.now()<deadline);
      if(!this.ready)throw Error(this.setupText||'The guest interface did not become ready');
      this.write('interfaceMode',mode);
    }catch(error){
      this.interfaceMode=previous;this.ready=false;
      try{await applyInterfaceMode(this,previous,undefined,timeoutMs);this.appliedInterfaceMode=previous;await this.poll();}
      catch(rollback){this.appliedInterfaceMode=null;throw new AggregateError([error,rollback],'Guest interface switch and rollback failed. Refresh the VM state before continuing.');}
      throw error;
    }
  }
}
