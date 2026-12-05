import assert from 'node:assert/strict';
import test from 'node:test';
import {actionPreview,readModelStream} from '../lib/model-stream.mjs';
import {validateModel} from '../lib/agent.mjs';
import {modelFault} from '../lib/task-errors.mjs';

const sse=choice=>'data: '+JSON.stringify({choices:[choice]})+'\r\n\r\n';

test('流式输出先显示推理状态和公开答复，保留完整动作供调度验证',async()=>{
  const progress=[];
  const action='{"action":"finish","summary":"已核对路径\\n并完成。"}';
  async function* frames(){
    yield Buffer.from(sse({delta:{reasoning_content:'未公开的推理'}}));
    assert.deepEqual(progress,[{phase:'thinking'}]);
    const partial=Buffer.from(sse({delta:{content:action.slice(0,33)}}));
    yield partial.subarray(0,partial.length-6);
    yield partial.subarray(partial.length-6);
    yield Buffer.from(sse({delta:{content:action.slice(33)}}));
    assert.deepEqual(progress.at(-1),{phase:'output',preview:'已核对路径\n并完成。'});
    yield Buffer.from(sse({delta:{},finish_reason:'stop'}));
  }
  const result=await readModelStream(frames(),e=>progress.push(e));
  assert.equal(result.choices[0].message.content,action);
  assert.equal(actionPreview('{"action":"shell","command":"echo \\"secret\\"","note":"检查文件'), '检查文件');
  assert.equal(actionPreview('{"action":"shell","command":"do not preview this'), '');
});

test('连接提前关闭或模型截断时，即使已有合法 JSON 也不能执行',async()=>{
  const frame=Buffer.from(sse({delta:{content:'{"action":"finish","summary":"OK"}'}}));
  await assert.rejects(readModelStream([frame]),/提前结束/);
  await assert.rejects(readModelStream([frame,Buffer.from(sse({delta:{},finish_reason:'length'}))]),/未完整/);
});

test('HTTP 200 后的流式故障仍按供应商错误码分流，不执行已收到的动作',async()=>{
  const partial=Buffer.from(sse({delta:{content:'{"action":"finish","summary":"OK"}'}}));
  for(const [type,code] of [['authentication_error','MODEL_AUTH_REQUIRED'],['rate_limit_error','MODEL_RATE_LIMIT'],['context_length_exceeded','MODEL_CONTEXT_OVERFLOW']]){
    const error=Buffer.from('data: '+JSON.stringify({error:{type,message:'服务商返回的细节'}})+'\n\n');
    await assert.rejects(readModelStream([partial,error]),e=>modelFault(e).code===code);
  }
});

test('思考强度仅保存到支持配置的具体模型',()=>{
  assert.equal(validateModel({mode:'codex',model:'默认',reasoningEffort:'high'}).reasoningEffort,undefined);
  assert.equal(validateModel({mode:'codex',model:'gpt-6-sol',reasoningEffort:'high'}).reasoningEffort,'high');
  assert.equal(validateModel({mode:'cursor',model:'gpt-5.3-codex-low',reasoningEffort:'high'}).model,'gpt-5.3-codex-low');
  assert.equal(validateModel({mode:'remote',base:'https://api.deepseek.com/v1',model:'deepseek-flash',reasoningEffort:'max'}).reasoningEffort,'max');
  assert.equal(validateModel({mode:'remote',base:'https://example.test/v1',model:'deepseek-flash',reasoningEffort:'max'}).reasoningEffort,undefined);
});
