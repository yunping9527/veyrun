// Verify Kali system tools on the idle built-in guest; AI tests use an isolated in-memory session.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {VM,quote,sleep,run} from '../lib/vm.mjs';
import {DatabaseSync} from 'node:sqlite';
import {Agent,callModel,modelDefaults} from '../lib/agent.mjs';
import {subscriptions} from '../lib/subscriptions.mjs';

const root=process.cwd(),dir=path.resolve(process.argv[2]??'.local/kali-managed-acceptance');
assert.ok(path.dirname(dir)===path.join(root,'.local')&&path.basename(dir).startsWith('kali-'),'Use a project-local Kali verification directory');
await fs.mkdir(dir,{recursive:true,mode:0o700});
const {openStore}=await import('../lib/store.mjs');
const data=path.join(root,'.local/data'),store=openStore(data);
const state=await fetch('http://127.0.0.1:4318/api/state').then(r=>r.json());
const kali=state.vms.find(v=>v.id==='kali');
assert.ok(kali&&!kali.activeTask&&!kali.owner&&!kali.reserved,'Kali must be idle');
const settings={...kali.config};
const vm=new VM(path.join(data,'vms/kali'),root,(k,d)=>store.read('vm:kali:'+k,d),()=>{},{socketPrefix:path.join(data,'vkali'),kind:'kali'});
vm.running=true;vm.ready=true;vm.activeConfig=settings;
const displayEnv=vm.displayEnv;
await vm.ensureDebianProfile();
const results=[],mark=(name)=>{results.push(name);console.log('PASS',name);};
const shell=async(command,input)=>{
  const r=await vm.ssh(command,{input,timeout:20_000,max:20_000});
  assert.equal(r.code,0,r.stderr);return r.stdout.toString();
};
const owner='kali-acceptance';
const terminal=async(op,extra={})=>{
  const r=await vm.terminal({op,...extra},owner,undefined,chunk=>process.stdout.write(chunk));
  assert.equal(r.code,0,r.stdout.toString()+r.stderr);
  return r.stdout.toString().replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/\r(?!\n)/g,'');
};
const shot=async(name)=>{
  const s=await vm.captureFrame();
  assert.equal(s.frame.width,1280);assert.equal(s.frame.height,800);
  if(name)await fs.writeFile(path.join(dir,name+'.jpg'),s.jpeg);
  return s.frame;
};
const input=async(a,frame)=>{
  const r=await vm.desktopInput({...a,...(frame?{observed:frame}:{})});
  assert.equal(r.code,0,r.stderr);
};
const readJSON=async(name)=>JSON.parse(await shell('cat /tmp/veyrun-accept/'+name));

const fixture=`import tkinter as tk, json, pathlib
from tkinter import messagebox
p=pathlib.Path('/tmp/veyrun-accept')
def log(name,value):
    with (p/'events').open('a') as f:f.write(json.dumps([name,value],ensure_ascii=False)+'\\n')
root=tk.Tk(); root.title('Veyrun Back'); root.configure(bg='#285ed7'); root.geometry('600x400+80+90')
front=tk.Toplevel(root);front.title('Veyrun Front');front.configure(bg='#df3c4b');front.geometry('600x400+300+190')
e=tk.Entry(front,font=('sans',20));e.place(x=15,y=20,width=350,height=52)
e.bind('<KeyRelease>',lambda event:log('text',e.get()))
e.bind('<Return>',lambda event:log('text',e.get()))
def popup():
    log('button',1)
    messagebox.showinfo('Veyrun Popup','Visible modal dialog',parent=front)
    log('popup_closed',1)
b=tk.Button(front,text='Open dialog',command=popup);b.place(x=15,y=85,width=180,height=45)
c=tk.Canvas(front,bg='#df3c4b',highlightthickness=0);c.place(x=20,y=160,width=550,height=210)
c.bind('<ButtonPress-1>',lambda event:log('press',[event.x,event.y]))
c.bind('<B1-Motion>',lambda event:log('motion',[event.x,event.y]))
c.bind('<ButtonRelease-1>',lambda event:log('release',[event.x,event.y]))
c.bind('<Button-5>',lambda event:log('scroll',event.num))
def layout():
    def rect(w):return [w.winfo_rootx(),w.winfo_rooty(),w.winfo_width(),w.winfo_height()]
    (p/'layout.json').write_text(json.dumps(dict(back=rect(root),front=rect(front),entry=rect(e),button=rect(b),canvas=rect(c))))
root.after(1200,layout)
root.mainloop()
`;
async function events(){
  return (await shell('cat /tmp/veyrun-accept/events')).trim().split('\n').filter(Boolean).map(JSON.parse);
}
function center(rect){return {x:rect[0]+Math.floor(rect[2]/2),y:rect[1]+Math.floor(rect[3]/2)};}
async function pixel(image,x,y,expected){
  const r=await run('python3',['-c','from PIL import Image; import sys; p=Image.open(sys.argv[1]).getpixel((int(sys.argv[2]),int(sys.argv[3])));print(*p)',path.join(dir,image+'.jpg'),String(x),String(y)]);
  assert.equal(r.code,0,r.stderr);
  const rgb=r.stdout.toString().trim().split(' ').map(Number);
  assert.ok(rgb.every((v,i)=>Math.abs(v-expected[i])<24),image+': '+rgb+' expected '+expected);
}

try{
  await terminal('start');
  const id=await terminal('write',{text:'id -u; tty; test -t 0 && echo PTY-OK\n'});
  assert.match(id,/(?:^|\r?\n)0\r?\n/);assert.match(id,/\/dev\/pts\/\d+/);
  assert.match(id,/(?:^|\r?\n)PTY-OK\r?\n/);mark('root without password and actual PTY');
  await terminal('write',{text:'cd /tmp\n'});
  assert.match(await terminal('write',{text:'pwd\n'}),/(?:^|\r?\n)\/tmp\r?\n/);
  await terminal('write',{text:'read -rp "Value: " value; printf "\\nREAD:%s\\n" "$value"\n'});
  assert.match(await terminal('write',{text:'session-input\n'}),/READ:session-input/);mark('persistent directory and interactive input');
  await terminal('write',{text:'sleep 30\n'});
  await terminal('interrupt');
  assert.match(await terminal('write',{text:'echo INTERRUPT-OK\n'}),/(?:^|\r?\n)INTERRUPT-OK\r?\n/);
  mark('Ctrl+C interrupts a real foreground process');
  assert.match(await shell("dpkg-query -W -f='${Status}\\n' mousepad python3-tk"),/install ok installed/);mark('required GUI packages are installed');
  await terminal('close');
  await shell('mkdir -p /tmp/veyrun-accept; cat > /tmp/veyrun-accept/fixture.py',fixture);
  await shell('export '+displayEnv+'; nohup python3 /tmp/veyrun-accept/fixture.py >/tmp/veyrun-accept/fixture.log 2>&1 </dev/null & echo $! >/tmp/veyrun-accept/pid');
  await sleep(2200);
  const l=await readJSON('layout.json');
  const front=(await shell(displayEnv+' xdotool search --name \'^Veyrun Front$\'')).trim();
  const back=(await shell(displayEnv+' xdotool search --name \'^Veyrun Back$\'')).trim();
  const activate=async(w)=>{await shell(displayEnv+' xdotool windowactivate --sync '+quote(w));await sleep(250);};
  const overlap={x:Math.max(l.back[0],l.canvas[0])+60,y:Math.max(l.back[1],l.canvas[1])+30};
  assert.ok(overlap.x<Math.min(l.back[0]+l.back[2],l.canvas[0]+l.canvas[2])&&overlap.y<Math.min(l.back[1]+l.back[3],l.canvas[1]+l.canvas[3]));
  await activate(front);const old=await shot('front');assert.equal(old.window,front);
  await pixel('front',overlap.x,overlap.y,[223,60,75]);
  await activate(back);const backFrame=await shot('back');assert.equal(backFrame.window,back);
  await pixel('back',overlap.x,overlap.y,[40,94,215]);mark('overlapping windows match the actual visible desktop');
  const stale=await vm.desktopInput({action:'click',...center(l.entry),observed:old});assert.equal(stale.code,75);
  assert.equal((await vm.desktopState()).window,back);mark('stale foreground click was not dispatched');
  await activate(front);
  await input({action:'click',...center(l.entry)},await shot());
  const text='桌面输入 verified 2026';
  await input({action:'type',text},await shot());
  await input({action:'keys',keys:'Return'},await shot());
  const start=center(l.canvas);
  await input({action:'drag',fromX:start.x-40,fromY:start.y,toX:start.x+60,toY:start.y+35},await shot());
  await input({action:'scroll',direction:'down',ticks:2},await shot());
  const actual=await events();
  assert.ok(actual.some(([a,b])=>a==='text'&&b===text));
  assert.ok(['press','motion','release','scroll'].every(key=>actual.some(([a])=>a===key)));
  mark('Chinese text, click, drag, scroll and Return reached the real GUI');
  await input({action:'click',...center(l.button)},await shot());
  await sleep(400);const popup=await shot('popup');assert.notEqual(popup.window,front);
  assert.match(await shell(displayEnv+' xdotool getactivewindow getwindowname'),/Veyrun Popup/);
  await input({action:'keys',keys:'Return'},popup);
  await sleep(300);assert.ok((await events()).some(([a])=>a==='popup_closed'));mark('modal dialog visible and keyboard dismissed');
  await shell('kill "$(cat /tmp/veyrun-accept/pid)"');

  // Actual AI test: isolated document; no semantic controls or pre-given coordinates.
  if(process.env.VEYRUN_AI_TEST==='1'){
    const state=await fetch('http://127.0.0.1:4318/api/state').then(r=>r.json());
    const config={...state.model,maxSteps:12};
    assert.ok(config.vision&&['cursor','codex','local'].includes(config.mode),'select a vision model');
    const sub=subscriptions(path.join(root,'.local/data'));
    const requestModel=config.mode==='local'?callModel:async(c,k,ep,body,signal,progress)=>({choices:[{message:{content:await sub.complete(c,body.messages,signal,progress)}}]});
    const filename='/home/veyrun/output/vision-acceptance.txt',text='Veyrun visual desktop test';
    await shell('export '+displayEnv+'; nohup mousepad --disable-server >/tmp/veyrun-accept/mousepad.log 2>&1 </dev/null &');
    await sleep(1000);
    const db=new DatabaseSync(':memory:'),agent=new Agent(db,vm,{config:()=>config,key:()=>'',state:{owner:()=>''},emit(){}, requestModel});
    try{
      agent.submit('vision-acceptance','当前已打开空白 Mousepad。先用 screenshot 观察真实桌面。仅使用 screenshot、click、type、keys、finish 操作桌面，不使用 shell、desktop 或 browser 工具。输入文字「'+text+'」，用图形保存对话框保存为绝对路径 '+filename+'，确认保存后 finish。','chat');
      let last=0;
      for(let i=0;i<12;i++){
        await agent.tick();
        const task=agent.get('vision-acceptance'),log=agent.events(task.id);
        for(const e of log.filter(e=>e.id>last&&['action','error','result'].includes(e.kind)))console.log('AI',e.kind,e.detail.slice(0,260));
        last=log.at(-1)?.id??last;
        if(['done','blocked','stalled','limit'].includes(task.status))break;
        if(task.wake_at>Date.now())await sleep(Math.min(task.wake_at-Date.now()+50,8000));
      }
      const log=agent.events('vision-acceptance');await fs.writeFile(path.join(dir,'ai-events.json'),JSON.stringify(log,null,2));
      assert.equal((await shell('cat '+quote(filename))).trim(),text);
      assert.equal(agent.get('vision-acceptance').status,'done');
      assert.ok(log.filter(e=>e.kind==='action').map(e=>JSON.parse(e.detail).action).every(a=>['screenshot','click','type','keys','finish'].includes(a)));
      await shot('ai-final');mark('real vision model completed a GUI-only Mousepad save');
    }finally{db.close();}
  }
}finally{
  vm.closeTerminal(owner);
  await fs.writeFile(path.join(dir,'acceptance-results.json'),JSON.stringify(results,null,2));
  store.db.close();
}
