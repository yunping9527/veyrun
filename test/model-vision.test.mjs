import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {modelVision,probeModelImage,visionEnabled,visionPreference} from '../lib/model-vision.mjs';

test('本地 API 使用模型实际能力，自动开启视觉，已手动关闭则保留关闭',async t=>{
  const server=http.createServer(async(req,res)=>{
    if(req.url!=='/api/show')return res.writeHead(404).end();
    const {model}=JSON.parse(Buffer.concat(await Array.fromAsync(req)));
    res.end(JSON.stringify({capabilities:model==='camera'?['completion','vision']:['completion']}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const cfg={mode:'local',base:'http://127.0.0.1:'+server.address().port+'/v1'};
  const supported=await modelVision({...cfg,model:'camera'});
  assert.equal(supported.status,'supported');
  assert.equal(visionEnabled(visionPreference({...cfg,vision:false},{saved:true}),supported),true);
  assert.equal(visionEnabled(visionPreference({...cfg,visionMode:'off'},{saved:true}),supported),false);
  const textOnly=await modelVision({...cfg,model:'text'});
  assert.equal(textOnly.status,'unsupported');
  assert.equal(visionEnabled('on',textOnly),false);
});

test('订阅默认模型以运行方为准；缺少能力信息时检测真实图片输入',async()=>{
  const subscription={models:async()=>[
    {id:'text',default:true,vision:false},
    {id:'visual',vision:true}
  ]};
  assert.equal((await modelVision({mode:'codex',model:'默认'},{subscription})).status,'unsupported');
  assert.equal((await modelVision({mode:'codex',model:'visual'},{subscription})).status,'supported');
  const codeImages=await Promise.all(['5803467','9294573'].map(async code=>[
    code,(await readFile(new URL('../lib/fixtures/vision-'+code+'.jpg',import.meta.url))).toString('base64')
  ]));
  const cfg={mode:'cursor',model:'auto'};
  const capability=await probeModelImage(cfg,{requestModel:async(c,_,ep,body)=>{
    assert.equal(c.vision,true);
    assert.equal(ep,'chat/completions');
    const [prompt,image]=body.messages[0].content;
    assert.doesNotMatch(prompt.text,/5803467|9294573/);
    const entry=codeImages.find(([,b64])=>image.image_url.url==='data:image/jpeg;base64,'+b64);
    assert.ok(entry);
    return {choices:[{message:{content:entry[0]}}]};
  }});
  assert.equal(visionEnabled('auto',capability),true);
  const withoutImage=await probeModelImage(cfg,{requestModel:async()=>({choices:[{message:{content:'NOIMAGE'}}]})});
  assert.equal(withoutImage.status,'unknown');
  assert.equal(visionEnabled('auto',withoutImage),false);
  const refused=await probeModelImage(cfg,{requestModel:async()=>{throw Error('model does not support image inputs');}});
  assert.equal(refused.status,'unsupported');
});
