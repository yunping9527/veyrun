// Automated installed-app checks on a disposable CI runner, never a user's data.
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {_electron} from 'playwright-core';
if(!process.env.CI||process.platform!=='darwin'||process.arch!=='arm64')throw Error('Run on remote macOS ARM64 CI');
const root=process.cwd(),dir=path.join(root,'.local/macos-checks'),data=path.join(dir,'data');
await fs.mkdir(dir,{recursive:true});
const report={format:1,platform:process.platform,arch:process.arch,passed:false,guestOperationRetested:false,freshPhysicalMacTested:false,checks:[],failures:[]};
const check=(condition,message)=>{if(!condition)throw Error(message);report.checks.push(message);console.log('PASS',message);};
const run=(file,args,env)=>execFileSync(file,args,{timeout:240000,encoding:'utf8',env:env??process.env});
const {version}=JSON.parse(await fs.readFile('package.json','utf8'));
const dmg=path.join(root,`dist/desktop/Veyrun-${version}-arm64-offline.dmg`);
const mount=path.join(dir,'mount'),installed=path.join(dir,'Installed Veyrun 中文/Veyrun.app');
const executable=path.join(installed,'Contents/MacOS/Veyrun'),resources=path.join(installed,'Contents/Resources');
let current,logs='';const pageErrors=[];
const save=async()=>fs.writeFile(path.join(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
async function quit(){
 const app=current;current=null;if(!app)return;
 const exited=new Promise(resolve=>app.process().once('exit',(code,signal)=>resolve({code,signal})));
 await app.evaluate(({app})=>{setImmediate(()=>app.quit());});
 let timer;
 try{const result=await Promise.race([exited,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Installed app did not quit')),30000);})]);check(result.code===0,'Installed app quits normally');}
 finally{clearTimeout(timer);if(app.process().exitCode===null)app.process().kill('SIGKILL');}
}
async function launch(){
 current=await _electron.launch({executablePath:executable,env:{...process.env,ELECTRON_RUN_AS_NODE:undefined,ROBOT_DATA_DIR:data,ROBOT_PORT:'14328'},timeout:120000});
 current.process().stderr?.on('data',chunk=>logs=(logs+chunk.toString()).slice(-20000));
 current.on('window',page=>page.on('pageerror',error=>pageErrors.push(error.message)));
 const deadline=Date.now()+120000;let page;
 while(Date.now()<deadline){page=current.windows().find(p=>p.url().startsWith('http://127.0.0.1:14328/'));if(page)break;await new Promise(resolve=>setTimeout(resolve,500));}
 if(!page)throw Error('Installed desktop did not open its workspace');
 page.on('pageerror',error=>pageErrors.push(error.message));
 await page.locator('#settingsButton').waitFor({state:'visible'});
 await page.waitForFunction(()=>!document.getElementById('workspaceVM').disabled);
 return page;
}
try{
 run('/usr/bin/hdiutil',['verify',dmg]);check(true,'Complete DMG passes hdiutil verification');
 // The DMG is now the tested distribution. Remove the staging .app before copying it back out.
 await fs.rm(path.join(root,'dist/desktop/mac-arm64'),{recursive:true,force:true});
 await fs.mkdir(mount,{recursive:true});run('/usr/bin/hdiutil',['attach',dmg,'-mountpoint',mount,'-nobrowse','-readonly']);
 try{await fs.mkdir(path.dirname(installed),{recursive:true});run('/usr/bin/ditto',[path.join(mount,'Veyrun.app'),installed]);}
 finally{run('/usr/bin/hdiutil',['detach',mount]);}
 run('/usr/bin/codesign',['--verify','--deep','--strict',installed]);check(true,'Installed app signature and resource seal verify');
 const nodeEnv={...process.env,ELECTRON_RUN_AS_NODE:'1',ROBOT_DATA_DIR:data};
 check(/^v\d+/.test(run(executable,['--version'],nodeEnv)),'Bundled Node executes without system Node');
 for(const file of ['app/web/theme.js','app/desktop/preload.cjs','runtime/runtime.json','images/veyrun-images.json'])await fs.access(path.join(resources,file));
 check(true,'Theme bootstrap, preload, runtime and both image resources are packaged');
 // Use only the installed helper/runtime to test fresh initialization. VM boot is separately validated;
 // nested hardware virtualization is not assumed on GitHub-hosted macOS runners.
 const helper=path.join(resources,'app/scripts/prepare-desktop.mjs');
 const first=run(executable,[helper,resources],nodeEnv);
 check(first.includes('"initialized":true'),'Installed helper initializes a new workspace and both custom images');
 const second=run(executable,[helper,resources],nodeEnv);
 check(second.includes('"cached":true')&&second.includes('"initialized":false'),'Repeat initialization preserves existing workspace and cached images');
 const storeCode="const {openStore}=await import("+JSON.stringify(path.join(resources,'app/lib/store.mjs'))+");const s=openStore(process.env.ROBOT_DATA_DIR);s.write('autoboot',false);s.write('vm:kali:autoboot',false);s.db.close();";
 run(executable,['--input-type=module','-e',storeCode],nodeEnv);
 let page=await launch();
 check((await page.request.get(new URL('/theme.js',page.url()).href)).ok(),'Installed backend serves the theme bootstrap');
 const state=await page.evaluate(async()=>{const r=await fetch('/api/state');if(!r.ok)throw Error('State request failed');return r.json();});
 check(state.vms.length===2&&['debian','kali'].every(kind=>state.vms.some(vm=>vm.kind===kind)),'Installed workspace exposes Debian and Kali');
 const security=await current.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().startsWith('http:')).map(w=>w.webContents.getLastWebPreferences()));
 check(security.length===1&&security.every(w=>w.sandbox&&w.contextIsolation&&!w.nodeIntegration&&!w.webviewTag),'Installed renderer retains sandbox and context isolation');
 await page.locator('#workspaceVM-picker').click();await page.locator('#workspaceVM-picker-options [role="option"]').first().click();
 check(await page.locator('#workspaceVM').inputValue()==='default','VM selection opens the Debian workspace');
 await page.locator('#settingsButton').click();await page.locator('#generalSettings').click();
 for(const theme of ['light','dark','auto']){
  await page.locator(`.appearance-option:has(input[value="${theme}"])`).click();
  await page.waitForFunction(value=>window.veyrunAppearance.preference===value,theme);
  await page.waitForFunction(value=>value==='auto'||document.documentElement.dataset.theme===value,theme);
  const native=await current.evaluate(({nativeTheme})=>nativeTheme.themeSource);
  check(native===(theme==='auto'?'system':theme),'Appearance '+theme+' synchronizes the renderer and native window');
  await page.screenshot({path:path.join(dir,theme+'-settings.jpg')});
 }
 await page.locator('.appearance-option:has(input[value="dark"])').click();
 await page.locator('[data-close="settingsDialog"]').click();
 await page.locator('#chooseTaskMode').click();await page.locator('#chooseTaskMode-options [role="option"]').nth(1).click();
 check(await page.locator('#goal').isEnabled(),'Chat task selection enables the composer');
 await page.locator('#modelShortcut').click();await page.locator('#composerModelPicker').waitFor({state:'visible'});
 await page.locator('#quickSubscriptionTab').click();
 check((await page.locator('#quickSubscriptionPanel').innerText()).includes('Codex')&&(await page.locator('#quickSubscriptionPanel').innerText()).includes('Cursor'),'Model menu exposes both subscription tool options');
 await page.keyboard.press('Escape');
 await page.screenshot({path:path.join(dir,'dark-desktop.jpg')});
 await current.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith('http:')).setSize(812,646));
 await page.waitForFunction(()=>innerWidth<=812);
 check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Narrow native window has no horizontal page overflow');
 await page.screenshot({path:path.join(dir,'narrow-desktop.jpg')});
 await quit();page=await launch();
 await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
 check(await current.evaluate(({nativeTheme})=>nativeTheme.themeSource)==='dark','Dark appearance persists across application relaunch');
 await quit();await fs.access(path.join(data,'robot.sqlite'));
 check(true,'Workspace database remains after application quit');
 check(pageErrors.length===0,'Installed renderer has no uncaught JavaScript errors');
 report.passed=true;
}catch(error){report.failures.push(error.message);throw error;}
finally{
 if(current)await quit().catch(error=>report.failures.push(error.message));
 await save();await fs.writeFile(path.join(dir,'installed-app.log'),logs.replaceAll(root,'[CI_WORKSPACE]').replaceAll(process.env.HOME??'/Users/runner','[CI_HOME]'));
 // Only disposable CI data is removed. Keep the small reports/screenshots for debugging.
 await fs.rm(data,{recursive:true,force:true});await fs.rm(path.dirname(installed),{recursive:true,force:true});
}
