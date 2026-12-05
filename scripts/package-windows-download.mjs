import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {hashFile} from '../lib/image-bundles.mjs';
import {_electron} from 'playwright-core';
const root=process.cwd(),report=JSON.parse(await fs.readFile('.local/windows-checks/report.json','utf8'));
if(!report.passed||report.platform!=='win32'||report.checks.length<20)throw Error('Windows basic checks have not passed');
report.passed=false;
await fs.writeFile('.local/windows-checks/report.json',JSON.stringify(report,null,2)+'\n');
const dir=path.join(root,'dist/desktop'),out=path.join(root,'dist/windows-release');await fs.mkdir(out,{recursive:true});
const name=(await fs.readdir(dir)).find(n=>/^Veyrun-.*-Windows-x64-experimental-Setup\.exe$/.test(n));if(!name)throw Error('Missing Windows installer');
const installer=path.join(dir,name),size=(await fs.stat(installer)).size;
// Verify install/uninstall on CI too; there is no claim of physical-PC validation.
const installDir=path.join(root,'.local/Installed Veyrun 中文');
console.log('Installing into a path containing spaces and Chinese characters');
execFileSync('powershell.exe',['-NoProfile','-Command',`$p=Start-Process -FilePath '${installer.replaceAll("'","''")}' -ArgumentList @('/S','/D=${installDir.replaceAll("'","''")}') -PassThru -Wait; exit $p.ExitCode`],{stdio:'inherit',timeout:300000});
const exe=path.join(installDir,'Veyrun.exe');await fs.access(exe);
console.log('Installed executable exists; checking the bundled Electron runtime');
execFileSync(exe,['--version'],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},timeout:15000});
const smoke=await _electron.launch({executablePath:exe,env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,ROBOT_DATA_DIR:path.join(root,'.local/windows-checks/data'),ROBOT_PORT:'14318'},timeout:120000});
console.log('Launched the installed desktop');
let smokeExited=false;
const smokeExit=new Promise(resolve=>smoke.process().once('exit',(code,signal)=>{smokeExited=true;resolve({code,signal});}));
let smokeLogs='';
smoke.process().stderr?.on('data',chunk=>smokeLogs=(smokeLogs+chunk.toString()).slice(-10000));
async function bounded(promise,milliseconds,message){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),milliseconds);})]);}finally{clearTimeout(timer);}}
try{
 const deadline=Date.now()+120000;let workspace;
 while(Date.now()<deadline){
  workspace=smoke.windows().find(page=>page.url().startsWith('http://127.0.0.1:14318/'));
  if(workspace)break;
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 if(!workspace)throw Error('Installed desktop did not open the workspace');
 await workspace.locator('#settingsButton').waitFor({state:'visible',timeout:30000});
 const state=await workspace.evaluate(async()=>{const response=await fetch('/api/state',{signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Workspace state request failed');return response.json();});
 if(state.vms.length!==2||!['debian','kali'].every(kind=>state.vms.some(vm=>vm.kind===kind)))throw Error('Installed desktop did not expose both bundled Linux systems');
 await workspace.screenshot({path:'.local/windows-checks/installed-app-desktop.jpg'});
 report.checks.push('Installed desktop opens the local workspace and settings button');
 report.checks.push('Installed desktop exposes both bundled Linux systems');
 console.log('Installed workspace and both Linux systems are visible; requesting normal application quit');
 // Return from the inspector evaluation before quitting; synchronous app.quit()
 // can leave the packaged Windows app waiting for its debugger to disconnect.
 await bounded(smoke.evaluate(({app})=>{setImmediate(()=>app.quit());}),20000,'Installed Electron inspector did not accept the quit request');
 const exited=await bounded(smokeExit,70000,'Installed desktop did not quit within 70 seconds');
 if(exited.code!==0)throw Error('Installed desktop exited abnormally: '+JSON.stringify(exited));
 report.checks.push('Installed desktop exits normally after a quit request');
 console.log('Installed desktop exited normally');
}finally{
 await fs.writeFile('.local/windows-checks/installed-app.log',smokeLogs);
 await fs.writeFile('.local/windows-checks/report.json',JSON.stringify(report,null,2)+'\n');
 if(!smokeExited)execFileSync('taskkill.exe',['/PID',String(smoke.process().pid),'/T','/F'],{stdio:'inherit',timeout:15000});
}
const uninstall=path.join(installDir,'Uninstall Veyrun.exe');await fs.access(uninstall);
console.log('Uninstalling the desktop and checking that workspace data is retained');
execFileSync('powershell.exe',['-NoProfile','-Command',`$p=Start-Process -FilePath '${uninstall.replaceAll("'","''")}' -ArgumentList '/S' -PassThru -Wait; exit $p.ExitCode`],{stdio:'inherit',timeout:120000});
report.checks.push('Installer silent install and uninstall complete; workspace data retained');
await fs.access(path.join(root,'.local/windows-checks/data/robot.sqlite'));
report.passed=true;
await fs.writeFile('.local/windows-checks/report.json',JSON.stringify(report,null,2)+'\n');
await fs.copyFile('.local/windows-checks/report.json',path.join(out,'windows-check-report.json'));
const manifest={format:'veyrun-windows-download-v1',experimental:true,physicalWindowsTested:false,filename:name,bytes:size,sha256:await hashFile(installer),parts:[]};
const partSize=128*1024**2,source=await fs.open(installer,'r');
console.log('Preparing verified installer download parts');
try{
 for(let offset=0,index=1;offset<size;offset+=partSize,index++){
  const filename=name+'.part'+String(index).padStart(2,'0'),bytes=Math.min(partSize,size-offset),target=await fs.open(path.join(out,filename),'wx'),hash=createHash('sha256');
  try{
   for await(const chunk of createReadStream(installer,{start:offset,end:offset+bytes-1})){await target.writeFile(chunk);hash.update(chunk);}
  }finally{await target.close();}
  manifest.parts.push({filename,bytes,sha256:hash.digest('hex')});
 }
}finally{await source.close();}
await fs.writeFile(path.join(out,'windows-download.json'),JSON.stringify(manifest,null,2)+'\n');
await fs.writeFile(path.join(out,'Download-Veyrun-Windows.ps1'),(await fs.readFile('scripts/download-windows.ps1','utf8')).replace('__MANIFEST_SHA256__',await hashFile(path.join(out,'windows-download.json'))));
await fs.writeFile(path.join(out,'Download-Veyrun-Windows.cmd'),'@echo off\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Download-Veyrun-Windows.ps1"\r\npause\r\n');
console.log('Prepared Windows installer download parts with checksums:',manifest.parts.length);
