import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import fs from 'node:fs';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';

const chrome=process.env.ROBOT_TEST_CHROME??(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':chromium.executablePath());
test('桌面接管：浏览器输入法只发送确认文字，候选回车不发往虚拟机，切换机器丢弃待输入文字',
  {skip:!fs.existsSync(chrome),timeout:20000},async t=>{
  const script=await readFile(new URL('../web/desktop-ime.js',import.meta.url));
  const server=http.createServer((req,res)=>{
    res.setHeader('content-type',req.url==='/desktop-ime.js'?'text/javascript':'text/html');
    res.end(req.url==='/desktop-ime.js'?script:`<div id="display" style="position:relative;width:500px;height:300px"><canvas width="500" height="300"></canvas></div><textarea id="input"></textarea><script type="module">
      import {DesktopIME} from '/desktop-ime.js';
      const input=document.querySelector('#input'),display=document.querySelector('#display'),canvas=display.querySelector('canvas');
      window.events=[];window.pending=[];window.block=false;
      window.rfb={focusOnClick:true};
      canvas.addEventListener('keydown',e=>events.push(['keydown',e.key]));
      canvas.addEventListener('keyup',e=>events.push(['keyup',e.key]));
      window.ime=new DesktopIME(input,display,async(id,text,signal)=>{
        events.push(['text',id,text]);
        if(block)await new Promise((resolve,reject)=>{pending.push(resolve);signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});});
      },message=>events.push(['error',message]));
      ime.setTarget(rfb,'debian');
      window.ready=true;
    </script>`);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  const browser=await chromium.launch({executablePath:chrome,headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.waitForFunction(()=>window.ready);
  await page.locator('canvas').click({position:{x:30,y:40}});
  assert.equal(await page.evaluate(()=>document.activeElement.id),'input');
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition',{text:'zhongwen',selectionStart:8,selectionEnd:8});
  assert.deepEqual(await page.evaluate(()=>events),[]);
  await cdp.send('Input.insertText',{text:'中文输入'});
  assert.deepEqual(await page.evaluate(()=>events),[['text','debian','中文输入']]);
  await page.evaluate(()=>{events=[];});
  await page.locator('#input').evaluate(input=>{
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:229,isComposing:true}));
    input.dispatchEvent(new CompositionEvent('compositionend',{data:'确认'}));
    input.dispatchEvent(new InputEvent('input',{data:'确认',inputType:'insertFromComposition'}));
    input.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',code:'Enter'}));
  });
  assert.deepEqual(await page.evaluate(()=>events),[['text','debian','确认']]);
  await page.evaluate(()=>{events=[];block=true;});
  await cdp.send('Input.insertText',{text:'稍后完成'});
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(()=>events),[['text','debian','稍后完成']]);
  await page.evaluate(()=>{block=false;pending.shift()();});
  await page.waitForFunction(()=>events.some(e=>e[0]==='keyup'));
  assert.deepEqual(await page.evaluate(()=>events),[['text','debian','稍后完成'],['keydown','Enter'],['keyup','Enter']]);
  await page.evaluate(()=>{events=[];block=true;});
  await cdp.send('Input.insertText',{text:'原机器'});
  await cdp.send('Input.insertText',{text:'不能发送到新机器'});
  await page.evaluate(()=>{ime.setTarget(null);ime.setTarget(rfb,'other');block=false;});
  assert.deepEqual(await page.evaluate(()=>events),[['text','debian','原机器']]);
  await page.locator('#input').evaluate(input=>{
    const data=new DataTransfer();data.setData('text/plain','粘贴\n第二行');
    input.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  });
  assert.deepEqual(await page.evaluate(()=>events),[['text','debian','原机器'],['text','other','粘贴\n第二行']]);
  await page.evaluate(()=>ime.setTarget(null));
  assert.equal(await page.locator('#input').isDisabled(),true);
});
