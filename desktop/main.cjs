const {app,BrowserWindow,Menu,shell,dialog,powerSaveBlocker,nativeTheme,ipcMain}=require('electron');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');

app.setName('Veyrun');
const root=path.resolve(__dirname,'..');
const development=!app.isPackaged;
const dataDirectory=path.resolve(process.env.ROBOT_DATA_DIR||(development?path.join(root,'.local/data'):path.join(app.getPath('appData'),'Veyrun/data')));
app.setPath('userData',development&&process.env.ROBOT_DESKTOP_USER_DATA_DIR?path.resolve(process.env.ROBOT_DESKTOP_USER_DATA_DIR):path.join(app.getPath('appData'),'Veyrun/desktop'));
let window,backend,origin,dataDir=dataDirectory,quitting=false,installing=false,setupWindow,setupProcess,powerBlock;
const appearanceFile=path.join(app.getPath('userData'),'appearance.json');
const validAppearance=value=>['auto','light','dark'].includes(value);
let appearance='auto';
try {const saved=JSON.parse(fs.readFileSync(appearanceFile,'utf8'));if(validAppearance(saved.preference))appearance=saved.preference;} catch {}
nativeTheme.themeSource=appearance==='auto'?'system':appearance;
const windowColor=()=>nativeTheme.shouldUseDarkColors?'#181818':'#ffffff';
nativeTheme.on('updated',()=>{
  for(const current of [window,setupWindow])if(current&&!current.isDestroyed())current.setBackgroundColor(windowColor());
});
ipcMain.on('veyrun:appearance:get',event=>{
  event.returnValue=event.sender===window?.webContents?appearance:'auto';
});
ipcMain.handle('veyrun:appearance',async(event,preference)=>{
  if(!validAppearance(preference)||event.sender!==window?.webContents||event.senderFrame!==window.webContents.mainFrame||new URL(event.senderFrame.url).origin!==origin)return false;
  if(appearance===preference)return true;
  appearance=preference;nativeTheme.themeSource=appearance==='auto'?'system':appearance;
  fs.mkdirSync(path.dirname(appearanceFile),{recursive:true,mode:0o700});
  const pending=appearanceFile+'.tmp';
  fs.writeFileSync(pending,JSON.stringify({preference:appearance})+'\n',{mode:0o600});
  fs.renameSync(pending,appearanceFile);
  return true;
});
const zh=()=>/^zh/i.test(app.getPreferredSystemLanguages()[0]??app.getLocale());
const text=(en,cn)=>zh()?cn:en;
const nodeEnvironment=()=>{
  const runtime=path.join(process.resourcesPath,'runtime');
  const win=process.platform==='win32';
  const env={...process.env,ELECTRON_RUN_AS_NODE:'1',ROBOT_DATA_DIR:dataDir,PATH:[...(development?(win?[]:['/opt/homebrew/bin','/usr/local/bin']):[path.join(runtime,'bin')]),...(win?[]:['/usr/bin','/bin','/usr/sbin','/sbin']),process.env.PATH??''].join(path.delimiter)};
  if(!development){env.ROBOT_QEMU_DIR=runtime;env.ROBOT_OPENSSL=path.join(runtime,'bin',win?'openssl.exe':'openssl');env.OPENSSL_CONF=win?'NUL':'/dev/null';}
  for(const key of Object.keys(env))if(key.startsWith('DYLD_'))delete env[key];
  return env;
};
const setupLabels={runtime:['Checking included components','正在检查内置组件'],images:['Preparing Linux systems','正在准备 Linux 系统'],debian:['Preparing Debian','正在准备 Debian'],kali:['Preparing Kali Linux','正在准备 Kali Linux'],verifying:['Verifying system images','正在校验系统镜像'],'images-ready':['System images ready','系统镜像已就绪'],ready:['Starting your workspace','正在启动工作台']};
async function updateSetup(phase){
  if(!setupWindow||setupWindow.isDestroyed())return;
  const labels=setupLabels[phase]??setupLabels.ready;
  await setupWindow.webContents.executeJavaScript('document.getElementById("phase").textContent='+JSON.stringify(text(...labels))).catch(()=>{});
}
async function prepareLocalWorkspace(){
  if(development)return;
  setupWindow=new BrowserWindow({width:520,height:330,resizable:false,title:'Veyrun',titleBarStyle:process.platform==='darwin'?'hiddenInset':'default',backgroundColor:windowColor(),webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true}});
  setupWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  await setupWindow.loadFile(path.join(__dirname,'setup.html'));
  await setupWindow.webContents.executeJavaScript('document.documentElement.lang='+JSON.stringify(zh()?'zh-CN':'en')+';document.getElementById("detail").textContent='+JSON.stringify(text('Everything needed to run Linux is included. First launch takes a little longer.','运行 Linux 所需组件已内置，首次启动需要一点时间。'))+';document.getElementById("note").textContent='+JSON.stringify(text('Your existing sessions and virtual machines are preserved.','已有会话和虚拟机将保留。')));
  for(;;){
    try{
      await new Promise((resolve,reject)=>{
        setupProcess=spawn(process.execPath,[path.join(root,'scripts/prepare-desktop.mjs'),process.resourcesPath],{cwd:root,env:nodeEnvironment(),stdio:['ignore','pipe','pipe']});
        let buffer='',error='';
        setupProcess.stdout.on('data',chunk=>{
          buffer+=chunk.toString();let newline;
          while((newline=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);try{void updateSetup(JSON.parse(line).phase);}catch{}}
        });
        setupProcess.stderr.on('data',chunk=>{error=(error+chunk.toString()).slice(-4000);});
        setupProcess.once('error',reject);setupProcess.once('exit',code=>{setupProcess=null;code===0?resolve():reject(Error(error||'Workspace preparation stopped.'));});
      });
      return;
    }catch(error){
      if(quitting)throw error;
      const choice=await dialog.showMessageBox(setupWindow,{type:'error',message:text('Workspace preparation could not finish','工作台准备未完成'),detail:error.message,buttons:[text('Retry','重试'),text('Quit','退出')],defaultId:0,cancelId:1});
      if(choice.response!==0)throw error;
    }
  }
}
async function health(url){
  try{const response=await fetch(url+'/api/health',{signal:AbortSignal.timeout(1200)});const value=await response.json();return response.ok&&value.app==='veyrun'&&value.protocol===1?value:null;}catch{return null;}
}
async function freePort(){return await new Promise((resolve,reject)=>{const server=net.createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port));});});}
async function connectBackend(){
  const requested=Number(process.env.ROBOT_PORT??4318),url='http://127.0.0.1:'+requested;
  if(!Number.isInteger(requested)||requested<1024||requested>65535)throw Error('Invalid local port');
  const existing=await health(url);
  if(existing){origin=url;dataDir=existing.dataDirectory??dataDir;return;}
  await prepareLocalWorkspace();
  const available=await new Promise(resolve=>{const s=net.createServer();s.once('error',()=>resolve(false));s.listen(requested,'127.0.0.1',()=>s.close(()=>resolve(true)));});
  const port=available?requested:await freePort();origin='http://127.0.0.1:'+port;
  fs.mkdirSync(dataDir,{recursive:true,mode:0o700});
  const log=fs.openSync(path.join(dataDir,'desktop-server.log'),'a',0o600);
  backend=spawn(process.execPath,[path.join(root,'server.mjs')],{cwd:root,env:{...nodeEnvironment(),ROBOT_PORT:String(port)},stdio:['pipe',log,log]});
  fs.closeSync(log);
  let failure;backend.once('error',error=>{failure=error;});
  for(let i=0;i<120;i++){
    if(failure)throw failure;
    if(backend.exitCode!==null)throw Error('Local backend exited. See '+path.join(dataDir,'desktop-server.log'));
    if(await health(origin))return;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw Error('Timed out starting local service. See '+path.join(dataDir,'desktop-server.log'));
}
function external(url){
  try{const parsed=new URL(url);if(['https:','http:'].includes(parsed.protocol)&&!parsed.username&&!parsed.password)void shell.openExternal(parsed.href);}catch{}
}
async function installSystemImages(){
  if(installing)return;
  const choice=await dialog.showOpenDialog(window,{title:text('Install custom system images','安装定制系统镜像'),properties:['openFile'],filters:[{name:'Veyrun image manifest',extensions:['json']}]});
  if(choice.canceled)return;
  installing=true;
  try{
    await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,[path.join(root,'scripts/install-images.mjs'),choice.filePaths[0]],{cwd:root,env:nodeEnvironment(),stdio:['ignore','pipe','pipe']});
      let error='';child.stderr.on('data',chunk=>{error=(error+chunk.toString()).slice(-2000);});
      child.stdout.on('data',()=>{});child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error(error||'Image installation failed')));
    });
    await dialog.showMessageBox(window,{type:'info',message:text('System images installed','系统镜像已安装'),detail:text('Open Settings → Virtual machines to create a VM.','打开「设置 → 虚拟机设置」即可创建虚拟机。')});
    window?.webContents.reload();
  }catch(error){await dialog.showMessageBox(window,{type:'error',message:text('Could not install system images','无法安装系统镜像'),detail:error.message});}
  finally{installing=false;}
}
function createMenu(){
  const template=[
    {label:'Veyrun',submenu:[{role:'about',label:text('About Veyrun','关于 Veyrun')},{type:'separator'},
      {label:text('Settings…','设置…'),accelerator:'CmdOrCtrl+,',click:()=>window?.webContents.executeJavaScript("document.getElementById('settingsButton').click()")},
      {label:text('Install system images…','安装系统镜像…'),click:installSystemImages},
      {label:text('Open data folder','打开数据目录'),click:()=>shell.openPath(dataDir)},
      {type:'separator'},...(process.platform==='darwin'?[{role:'hide'},{role:'hideOthers'},{role:'unhide'},{type:'separator'}]:[]),{role:'quit',label:text('Quit Veyrun','退出 Veyrun')}]},
    {label:text('Edit','编辑'),submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},
    {label:text('View','显示'),submenu:[{label:text('Open in browser','在浏览器中打开'),click:()=>shell.openExternal(origin)},
      {role:'reload'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]},
    {label:text('Window','窗口'),submenu:[{role:'minimize'},{role:'zoom'},...(process.platform==='darwin'?[{role:'front'}]:[])]},
  ];
  if(development)template[2].submenu.push({role:'toggleDevTools'});
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
async function createWindow(){
  if(window&&!window.isDestroyed()){window.show();window.focus();return;}
  window=new BrowserWindow({width:1320,height:900,minWidth:720,minHeight:540,title:'Veyrun',show:false,
    backgroundColor:windowColor(),...(process.platform==='darwin'?{titleBarStyle:'hiddenInset',trafficLightPosition:{x:14,y:20}}:{}),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false}});
  window.webContents.setWindowOpenHandler(({url})=>{external(url);return {action:'deny'};});
  window.webContents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==origin){event.preventDefault();external(url);}});
  window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  window.once('ready-to-show',()=>window.show());
  window.on('closed',()=>{window=null;});
  const url=new URL(origin);url.searchParams.set('desktop','1');url.searchParams.set('desktopPlatform',process.platform);url.searchParams.set('systemLanguage',app.getPreferredSystemLanguages()[0]??app.getLocale());
  await window.loadURL(url.href);
}
if(!app.requestSingleInstanceLock()){app.quit();}
else{
  app.on('second-instance',()=>{if(window)void createWindow();else setupWindow?.show();});
  app.whenReady().then(async()=>{
    if(process.platform==='win32')powerBlock=powerSaveBlocker.start('prevent-app-suspension');
    app.setAboutPanelOptions({applicationName:'Veyrun',applicationVersion:app.getVersion(),copyright:'Local AI workspace'});
    await connectBackend();createMenu();await createWindow();setupWindow?.destroy();setupWindow=null;
  }).catch(error=>{dialog.showErrorBox('Veyrun',error.message);app.quit();});
  app.on('activate',()=>{if(origin)void createWindow();});
  app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
  app.on('before-quit',event=>{
    if(setupProcess){quitting=true;setupProcess.kill('SIGTERM');}
    if(!backend||quitting)return;
    event.preventDefault();quitting=true;backend.once('exit',()=>app.quit());if(process.platform==='win32')backend.stdin.end('shutdown\n');else backend.kill('SIGTERM');
    setTimeout(()=>{backend?.kill('SIGKILL');app.quit();},process.platform==='win32'?45000:5000).unref();
  });
}
