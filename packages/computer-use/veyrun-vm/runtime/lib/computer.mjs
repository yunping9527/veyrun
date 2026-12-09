import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import net from 'node:net';
import {chromium} from 'playwright-core';
import {displayEnv,freePort,quote,sleep} from './vm.mjs';
import {readPage} from './browser-reading.mjs';
import {recoverableNavigation} from './action-outcomes.mjs';

const desktopSource=readFileSync(new URL('./desktop-controls.py',import.meta.url),'utf8');
const profile='/home/robot/.local/share/veyrun/chromium';
const launch=`set -eu
export ${displayEnv}
umask 077
profile=${quote(profile)}
mkdir -p "$profile" /home/robot/Downloads
port_file="$profile/DevToolsActivePort"
active() {
  test -s "$port_file" || return 1
  port=$(head -n 1 "$port_file")
  case "$port" in ''|*[!0-9]*) return 1;; esac
  curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:$port/json/version" >/dev/null 2>&1
}
if active; then head -n 2 "$port_file"; exit 0; fi
if [ "$1" != open ]; then echo "任务浏览器还未开启，请先用 browser open 打开网页。" >&2; exit 1; fi
nohup chromium --user-data-dir="$profile" --password-store=basic --remote-debugging-address=127.0.0.1 --remote-debugging-port=0 --no-first-run --no-default-browser-check --start-maximized about:blank >"$profile/launch.log" 2>&1 </dev/null &
deadline=$(($(date +%s)+35))
while [ "$(date +%s)" -lt "$deadline" ]; do
  if active; then head -n 2 "$port_file"; exit 0; fi
  sleep .25
done
tail -n 4 "$profile/launch.log" >&2
echo "任务浏览器未能启动，请尝试截图与键鼠操作。" >&2; exit 1`;

const roles=new Set('alert button checkbox combobox heading link listbox menuitem menuitemcheckbox menuitemradio option radio searchbox slider spinbutton switch tab textbox treeitem'.split(' '));
export function browserRole(value){return roles.has(value);}
export const readComputerAction=a=>a.action==='browser'&&['inspect','find','capture'].includes(a.op)||a.action==='desktop'&&['inspect','apps'].includes(a.op)||a.action==='terminal'&&a.op==='read';
const output=(code,body)=>({code,stdout:Buffer.from(typeof body==='string'?body:JSON.stringify(body,null,2)),stderr:'',truncated:false});

function dial(port){
  return new Promise(resolve=>{
    const s=net.connect(port,'127.0.0.1');
    const finish=value=>{s.destroy();resolve(value);};
    s.once('connect',()=>finish(true));s.once('error',()=>finish(false));
    s.setTimeout(400,()=>finish(false));
  });
}
async function attach(vm,guestPort,endpoint,signal,fn){
  const port=await freePort();
  signal?.throwIfAborted();
  const p=spawn(vm.sshExecutable??'/usr/bin/ssh',[
    '-o','ExitOnForwardFailure=yes','-N','-L',`127.0.0.1:${port}:127.0.0.1:${guestPort}`,...vm.sshArgs('').slice(0,-1)
  ],{stdio:'ignore',windowsHide:true});
  let failure,browser;
  p.once('error',e=>{failure=e;});
  const abort=()=>p.kill();
  signal?.addEventListener('abort',abort,{once:true});
  try {
    for(let i=0;;i++){
      signal?.throwIfAborted();
      if(failure||p.exitCode!==null||i===50)throw Error('无法连接虚拟机内的任务浏览器');
      if(await dial(port))break;
      await sleep(65);
    }
    browser=await chromium.connectOverCDP(`ws://127.0.0.1:${port}${endpoint}`,{timeout:6000,noDefaults:true});
    signal?.throwIfAborted();
    return await fn(browser.contexts()[0],browser);
  } finally {
    p.kill();
    signal?.removeEventListener('abort',abort);
    await browser?.close().catch(()=>{});
  }
}
async function activePage(context,allowCreate){
  const pages=context.pages();
  if(pages.length>1){
    for(const page of pages){
      if(await page.evaluate(()=>document.visibilityState==='visible').catch(()=>false))return page;
    }
  }
  return pages.at(-1)??(allowCreate?await context.newPage():null);
}
async function pageState(page,details={}){
  const [title,tree,readable]=await Promise.all([
    page.title().catch(()=>''),page.locator('body').ariaSnapshot({timeout:2200}).catch(()=>''),page.locator('body').innerText({timeout:2200}).catch(()=>'')
  ]);
  const lines=tree.split('\n');
  const controls=lines.filter(line=>/^\s*- (button|link|textbox|searchbox|combobox|checkbox|radio|switch|tab|option|menuitem|dialog|heading)(?:\s|:|$)/.test(line));
  const semantic=tree.length>3000?controls.slice(0,60).join('\n'):tree;
  return {url:page.url(),title,...details,controls:semantic.slice(0,3200),text:readable.trim().replace(/\n{3,}/g,'\n\n').slice(0,3200)};
}
export async function runBrowser(vm,a,signal){
  let dispatched=false;
  try {
    const headless=vm.interfaceMode==='terminal';
    if(headless&&a.op==='capture')return output(1,'Terminal mode returns page text and controls. Use inspect instead of capture.');
    const script=launch.replaceAll('/home/robot',vm.guestHome??'/home/robot');
    const selected=headless?script.replace(/^export .+$/m,'unset DISPLAY XAUTHORITY').replaceAll('/veyrun/chromium','/veyrun/chromium-headless').replace('nohup chromium ','nohup chromium --headless=new '):script;
    const start=await vm.ssh('sh -c '+quote(selected)+' veyrun '+quote(a.op),{timeout:45_000,signal,max:1000});
    if(start.code!==0)return output(1,start.stderr.trim()||'任务浏览器不可用，请用截图和键鼠检查。');
    const [port,endpoint]=start.stdout.toString().trim().split(/\r?\n/);
    if(!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535||!/^\/devtools\/browser\/[a-f0-9-]+$/.test(endpoint??''))
      return output(1,'任务浏览器的连接信息无效，请用截图和键鼠检查。');
    return await attach(vm,port,endpoint,signal,async (context,browser)=>{
      const page=await activePage(context,a.op==='open'),pages=context.pages();
      if(!page)return output(1,'任务浏览器没有可操作的页面。请先打开网页。');
      if(!readComputerAction(a))await page.bringToFront();
      if(a.op==='open'){
        dispatched=true;
        let response;
        try {response=await page.goto(a.url,{waitUntil:'domcontentloaded',timeout:16_000});}
        catch(e){
          if(!signal?.aborted&&/net::ERR_|Download is starting/i.test(e.message))
            return output(1,await pageState(page,{notice:e.message.split('\n')[0].slice(0,280)}));
          throw e;
        }
        return output(response&&response.status()>=400?1:0,await pageState(page,{status:response?.status()}));
      }
      if(a.op==='inspect')return output(0,await pageState(page));
      if(a.op==='capture')return {code:0,jpeg:await page.screenshot({type:'jpeg',quality:65,timeout:6000})};
      if(a.op==='find'||a.op==='scroll'){
        dispatched=a.op==='scroll';
        const reading=await page.evaluate(readPage,a.op==='find'?{find:a.query}:{scroll:a.pages*(a.direction==='up'?-1:1)});
        return output(0,{url:page.url(),title:await page.title(),operation:a.op,...reading});
      }
      const match=page.getByRole(a.role,{...(a.name!==undefined?{name:a.name,exact:true}:{})});
      const loc=a.index==null?match:match.nth(a.index-1);
      // A control that exists but sits under an overlay fails the trial click.
      // Report that as a forced click instead of "control unavailable", so a
      // covered button still receives the action the caller asked for.
      let clickMode='native';
      try{
        const count=await match.count();
        if(a.index==null&&count>1)return output(1,await pageState(page,{notice:`找到 ${count} 个同名控件，请指定从 1 开始的 index 或更精确的名称。`}));
        await loc.waitFor({state:'visible',timeout:3000});
        if(a.op==='click'){
          try{await loc.click({trial:true,timeout:2500});}
          catch(trial){
            if(signal?.aborted)throw trial;
            await loc.scrollIntoViewIfNeeded({timeout:2000}).catch(()=>{});
            try{await loc.click({trial:true,timeout:1500});}
            catch{clickMode='forced';}
          }
        }
        if(a.op==='fill'&&!await loc.isEditable())return output(1,'目标不可编辑。请先查阅当前页面。');
      }catch(e){
        if(signal?.aborted)throw e;
        return output(1,await pageState(page,{notice:`控件不可用：role=${a.role??'(未指定)'} name=${a.name??'(未指定)'}${a.index==null?'':` index=${a.index}`}；${e.message.split('\n')[0].slice(0,200)}`}));
      }
      const downloads=new Map();
      const canDownload=a.op==='click'||a.op==='press';
      let events;
      if(canDownload){
        try{
          events=await browser.newBrowserCDPSession();
          events.on('Browser.downloadWillBegin',e=>downloads.set(e.guid,{name:e.suggestedFilename,state:'inProgress'}));
          events.on('Browser.downloadProgress',e=>{
            if(downloads.has(e.guid))Object.assign(downloads.get(e.guid),{state:e.state,...(e.filePath?{path:e.filePath}:{})});
          });
          await events.send('Browser.setDownloadBehavior',{behavior:'default',eventsEnabled:true});
        }catch{await events?.detach().catch(()=>{});events=null;}
      }
      const pageErrors=[];
      const pageError=e=>{if(pageErrors.length<2)pageErrors.push(String(e.message??e).slice(0,180));};
      page.on('pageerror',pageError);
      try {
        dispatched=true;
        if(a.op==='click'){
          try{await loc.click({timeout:4500,noWaitAfter:true});}
          catch(first){
            if(signal?.aborted)throw first;
            try{await loc.click({force:true,timeout:3000,noWaitAfter:true});clickMode='forced';}
            catch{await loc.dispatchEvent('click');clickMode='dispatched';}
          }
        }
        if(a.op==='fill')await loc.fill(a.text,{timeout:4500});
        if(a.op==='press')await loc.press(a.key,{timeout:4500});
        if(canDownload)await sleep(250);
        if(downloads.size){
          for(let i=0;i<8&&Array.from(downloads.values()).some(d=>d.state==='inProgress');i++)await sleep(175);
        }
        const target=context.pages().filter(p=>!pages.includes(p)).at(-1)??page;
        await target.waitForLoadState('domcontentloaded',{timeout:2500}).catch(()=>{});
        if(signal?.aborted)signal.throwIfAborted();
        return output(0,await pageState(target,{operation:a.op,...(clickMode==='native'?{}:{clickMode}),...(downloads.size?{downloads:Array.from(downloads.values()),downloadHint:'文件是否成功写入，以该次下载对应的实际文件为准。'}:{}),...(pageErrors.length?{pageErrors}:{})}));
      } finally {
        page.off('pageerror',pageError);
        await events?.detach().catch(()=>{});
      }
    });
  }catch(e){
    const unknown=dispatched&&!recoverableNavigation(a)&&!readComputerAction(a)&&a.op!=='scroll';
    const notice=recoverableNavigation(a)?'网页导航未完成，可检查浏览器或网络后重试':unknown?'浏览器动作已派发，请先检查页面变化':'浏览器无法完成操作';
    return output(unknown?null:1,(notice+'：'+String(e.message??e).split('\n')[0]).slice(0,450));
  }
}
export async function runDesktop(vm,a,signal){
  return await vm.ssh(`export ${vm.displayEnv??displayEnv} DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$(id -u)/bus NO_AT_BRIDGE=0; python3 -c ${quote(desktopSource)}`,
    {input:JSON.stringify(a),signal,timeout:14_000,max:8500});
}
