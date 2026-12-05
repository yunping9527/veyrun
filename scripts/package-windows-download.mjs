import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {hashFile} from '../lib/image-bundles.mjs';
import {_electron} from 'playwright-core';
const root=process.cwd(),report=JSON.parse(await fs.readFile('.local/windows-checks/report.json','utf8'));
if(!report.passed||report.platform!=='win32'||report.checks.length<20)throw Error('Windows basic checks have not passed');
const dir=path.join(root,'dist/desktop'),out=path.join(root,'dist/windows-release');await fs.mkdir(out,{recursive:true});
const name=(await fs.readdir(dir)).find(n=>/^Veyrun-.*-Windows-x64-experimental-Setup\.exe$/.test(n));if(!name)throw Error('Missing Windows installer');
const installer=path.join(dir,name),size=(await fs.stat(installer)).size;
// Verify install/uninstall on CI too; there is no claim of physical-PC validation.
const installDir=path.join(root,'.local/Installed Veyrun 中文');
execFileSync('powershell.exe',['-NoProfile','-Command',`$p=Start-Process -FilePath '${installer.replaceAll("'","''")}' -ArgumentList @('/S','/D=${installDir.replaceAll("'","''")}') -PassThru -Wait; exit $p.ExitCode`],{stdio:'inherit',timeout:300000});
const exe=path.join(installDir,'Veyrun.exe');await fs.access(exe);
execFileSync(exe,['--version'],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},timeout:15000});
const smoke=await _electron.launch({executablePath:exe,env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,ROBOT_DATA_DIR:path.join(root,'.local/windows-checks/data'),ROBOT_PORT:'14318'},timeout:120000});
try{
 const deadline=Date.now()+120000;let workspace;
 while(Date.now()<deadline){
  workspace=smoke.windows().find(page=>page.url().startsWith('http://127.0.0.1:14318/'));
  if(workspace)break;
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 if(!workspace)throw Error('Installed desktop did not open the workspace');
 await workspace.locator('#settingsButton').waitFor({state:'visible',timeout:30000});
 await workspace.screenshot({path:'.local/windows-checks/installed-app-desktop.jpg'});
 report.checks.push('Installed desktop opens the local workspace and settings button');
}finally{await smoke.close();}
const uninstall=path.join(installDir,'Uninstall Veyrun.exe');await fs.access(uninstall);
execFileSync('powershell.exe',['-NoProfile','-Command',`$p=Start-Process -FilePath '${uninstall.replaceAll("'","''")}' -ArgumentList '/S' -PassThru -Wait; exit $p.ExitCode`],{stdio:'inherit',timeout:120000});
report.checks.push('Installer silent install and uninstall complete; workspace data retained');
await fs.access(path.join(root,'.local/windows-checks/data/robot.sqlite'));
await fs.writeFile('.local/windows-checks/report.json',JSON.stringify(report,null,2)+'\n');
await fs.copyFile('.local/windows-checks/report.json',path.join(out,'windows-check-report.json'));
const manifest={format:'veyrun-windows-download-v1',experimental:true,physicalWindowsTested:false,filename:name,bytes:size,sha256:await hashFile(installer),parts:[]};
const partSize=128*1024**2,source=await fs.open(installer,'r');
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
