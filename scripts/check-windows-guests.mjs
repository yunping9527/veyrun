import fs from 'node:fs/promises';
import path from 'node:path';
import {once} from 'node:events';
import {VM,defaults,sleep,checked} from '../lib/vm.mjs';
import {prepareDesktop} from '../lib/desktop-setup.mjs';
import {makeProxy} from '../lib/proxy.mjs';
import {runBrowser,runDesktop} from '../lib/computer.mjs';
const root=process.cwd(),resources=path.join(root,'dist'),dir=path.join(root,'.local/windows-checks');
if(process.platform!=='win32')throw Error('Must run on the Windows CI host');
process.env.ROBOT_QEMU_DIR=path.join(resources,'runtime');
process.env.ROBOT_OPENSSL=path.join(resources,'runtime/bin/openssl.exe');
await fs.mkdir(dir,{recursive:true});
console.log('QEMU system executable:',(await checked(path.join(resources,'runtime/bin/qemu-system-x86_64.exe'),['--version'],{timeout:60000})).toString());
const dataDir=path.join(dir,'data');
await prepareDesktop({root,resources,dataDir,progress:value=>console.log(JSON.stringify(value))});
const report={platform:process.platform,arch:process.arch,physicalWindowsTested:false,checks:[],failures:[]};
async function require(condition,message){if(!condition)throw Error(message);report.checks.push(message);console.log('PASS',message);}
for(const kind of ['debian','kali']){
 const settings=new Map([['softwareEmulation',true]]),vmDir=path.join(dir,kind+' space 中文');
 const vm=new VM(vmDir,root,(k,f)=>settings.has(k)?settings.get(k):f,(k,v)=>settings.set(k,v),{imageDir:dataDir,kind,customImage:true});
 const {proxy,disconnect}=makeProxy(()=>true);proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
 try{
  await fs.mkdir(vmDir,{recursive:true});
  vm.begin({...defaults,cpus:2,memory:2048,disk:32,network:true},proxy.address().port);await vm.bootPromise;
  if(vm.error)throw Error(vm.error);
  const until=Date.now()+18*60_000;let diagnosticAt=0;
  while(Date.now()<until&&!vm.ready){
   await vm.poll();console.log(kind,vm.phase,vm.setupText);
   if(!vm.ready&&Date.now()>diagnosticAt){
    diagnosticAt=Date.now()+60_000;
    const serial=await fs.readFile(path.join(vmDir,'vm-serial.log'),'utf8').catch(()=>'');
    console.log(kind,'serial:',serial.slice(-6000));
    if(/Failed to start [^\n]*veyrun-initialize/.test(serial.replace(/\x1b\[[0-9;]*m/g,'')))throw Error(kind+': first-boot identity initialization failed; see serial log');
    const probe=await vm.ssh('id; findmnt -no OPTIONS /; systemctl --failed --no-pager',{timeout:8000}).catch(error=>({stderr:error.message}));
    console.log(kind,'SSH diagnostic:',probe.stdout?.toString(),probe.stderr);
   }
   if(!vm.ready)await sleep(2500);
  }
  await require(vm.ready,kind+': graphical desktop and SSH ready');
  const identity=await vm.ssh('sudo -n id -u; uname -m; fc-match :lang=zh-cn',{timeout:15000});
  await require(identity.code===0&&/^0\r?\nx86_64/.test(identity.stdout.toString())&&/Noto|CJK/i.test(identity.stdout.toString()),kind+': root commands, x86_64 kernel and Chinese font');
  const frame=await vm.captureFrame();await fs.writeFile(path.join(dir,kind+'-desktop.jpg'),frame.jpeg);
  await require(frame.frame.width===1280&&frame.frame.height===800,kind+': complete 1280x800 desktop screenshot');
  const terminal=await vm.terminal({op:'start'},'ci-check');
  await require(terminal.code===0,kind+': interactive root terminal opens');
  const typed=await vm.terminal({op:'write',text:"printf 'VEYRUN_%s_OK\\n' TERMINAL\n",waitMs:1000},'ci-check');
  await require(typed.stdout.toString().includes('VEYRUN_TERMINAL_OK'),kind+': interactive root terminal input/output');vm.closeTerminal();
  const create=await vm.ssh("printf '%s' '<title>Veyrun browser check</title><button onclick=\"this.textContent=String.fromCharCode(79,75)\">Verify</button>' > /tmp/veyrun-check.html; nohup python3 -m http.server 8765 --bind 127.0.0.1 --directory /tmp >/tmp/veyrun-http.log 2>&1 </dev/null &",{timeout:15000});
  await require(create.code===0,kind+': files and local web app');
  const opened=await runBrowser(vm,{action:'browser',op:'open',url:'http://127.0.0.1:8765/veyrun-check.html'});
  if(opened.code!==0){
   console.log(kind,'browser failure:',opened.stdout?.toString(),opened.stderr);
   const logs=await vm.ssh(`tail -40 ${vm.guestHome}/.local/share/veyrun/chromium/launch.log; tail -20 /tmp/veyrun-http.log; curl -fsS --noproxy '*' http://127.0.0.1:8765/veyrun-check.html`,{timeout:15000});
   console.log(kind,'browser diagnostic:',logs.stdout.toString(),logs.stderr);
  }
  await require(opened.code===0,kind+': browser opens a local page');
  const clicked=await runBrowser(vm,{action:'browser',op:'click',role:'button',name:'Verify'});
  await require(clicked.code===0&&clicked.stdout.toString().includes('OK'),kind+': browser button click changes page');
  const desktop=await runDesktop(vm,{action:'desktop',op:'apps'});
  await require(desktop.code===0,kind+': desktop application inspection');
  const editor=await vm.ssh(`touch /tmp/veyrun-editor.txt; nohup env ${vm.displayEnv} mousepad /tmp/veyrun-editor.txt >/tmp/veyrun-editor.log 2>&1 </dev/null &`,{timeout:15000});
  await require(editor.code===0,kind+': third-party text editor launches');
  const focused=await vm.ssh(`export ${vm.displayEnv}
for i in $(seq 1 100); do
 for window in $(xdotool search --onlyvisible --class '[Mm]ousepad' 2>/dev/null); do
  title=$(xdotool getwindowname "$window" 2>/dev/null) || continue
  case "$title" in *veyrun-editor.txt*)
   if timeout 3 xdotool windowactivate --sync "$window" && test "$(xdotool getactivewindow)" = "$window"; then
    printf '%s\\n' "$title"; exit 0
   fi;;
  esac
 done
 sleep .25
done
xdotool search --onlyvisible --class Mousepad getwindowname >&2
exit 1`,{timeout:45000});
  console.log(kind,'editor focus:',focused.code,focused.stdout.toString(),focused.stderr);
  await require(focused.code===0,kind+': third-party app can receive focus');
  const input=await vm.desktopInput({action:'type',text:'Veyrun 中文输入检查'});
  await require(input.code===0,kind+': native desktop Unicode input');
  await vm.desktopInput({action:'keys',keys:'ctrl+s'});
  const saved=await vm.ssh("for i in $(seq 1 60); do if grep -qF 'Veyrun 中文输入检查' /tmp/veyrun-editor.txt; then cat /tmp/veyrun-editor.txt; exit 0; fi; sleep .25; done; exit 1",{timeout:20000});
  await require(saved.code===0&&saved.stdout.toString().includes('Veyrun 中文输入检查'),kind+': desktop keyboard saves third-party editor contents');
  const mouse=await vm.desktopInput({action:'move',x:420,y:260});
  const position=await vm.ssh(`${vm.displayEnv} xdotool getmouselocation --shell`,{timeout:15000});
  await require(mouse.code===0&&/X=420/.test(position.stdout.toString())&&/Y=260/.test(position.stdout.toString()),kind+': native desktop pointer movement');
  const request="curl -fsSL --proxy http://10.0.2.100:3128 --connect-timeout 10 --max-time 30 -o /dev/null -w '%{http_code}' https://www.debian.org/";
  const internet=await Promise.all([1,2,3].map(()=>vm.ssh(request,{timeout:40000})));
  for(const response of internet)console.log(kind,'external HTTPS:',response.stdout.toString(),response.stderr);
  await require(internet.every(response=>response.code===0&&response.stdout.toString()==='200'),kind+': concurrent guest proxy connections reach external HTTPS');
  vm.closeProxyTunnel();
  const reconnectUntil=Date.now()+20000;
  do{await sleep(1000);await vm.poll();}while(!vm.proxyTunnelReady&&Date.now()<reconnectUntil);
  const restored=await vm.ssh(request,{timeout:40000});
  await require(vm.proxyTunnelReady&&restored.code===0&&restored.stdout.toString()==='200',kind+': guest proxy reconnects after tunnel interruption');
  await vm.stop();await require(!vm.running,kind+': orderly shutdown');
 }catch(error){
  report.failures.push({kind,message:error.message,phase:vm.phase,sshUp:vm.sshUp});console.error(kind,'CHECK FAILED:',error.message);
  if(vm.sshUp){
   const diagnostic=await vm.ssh(`export ${vm.displayEnv}; tail -40 /tmp/veyrun-editor.log; xdotool getactivewindow getwindowname; xwininfo -root -tree; journalctl --user -n 30 --no-pager`,{timeout:15000,max:18000}).catch(error=>({stderr:error.message}));
   console.log(kind,'application diagnostic:',diagnostic.stdout?.toString(),diagnostic.stderr);
   await fs.writeFile(path.join(vmDir,'application-check.log'),String(diagnostic.stdout??'')+'\n'+String(diagnostic.stderr??''));
   const failureFrame=await vm.captureFrame().catch(()=>null);
   if(failureFrame)await fs.writeFile(path.join(dir,kind+'-failure-desktop.jpg'),failureFrame.jpeg);
  }
 }finally{
  if(vm.running)await vm.stop(true).catch(()=>{});disconnect();proxy.close();
  await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
 }
}
report.passed=report.failures.length===0;await fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
if(!report.passed)throw Error(report.failures.map(failure=>failure.message).join('; '));
console.log('Both amd64 guests passed automated Windows-host checks. No physical PC was tested.');
