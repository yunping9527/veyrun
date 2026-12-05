import {providerError} from './task-errors.mjs';

// Preview only the fields intended for the user. The scheduler still validates the final action.
export function actionPreview(output){
  const start=output.match(/^\s*(?:```(?:json)?\s*)?\{/i);
  if(!start)return '';
  const key=/\s*"([a-zA-Z]+)"\s*:\s*/y;
  const value=/"((?:[^"\\\x00-\x1f]|\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt]))*)(")?/y;
  const scalar=/[^,{}\[\]"]+/y;
  const comma=/\s*,/y;
  let offset=start[0].length,action,note='',summary='';
  while(offset<output.length){
    key.lastIndex=offset;
    const field=key.exec(output)?.[1];
    if(!field)break;
    value.lastIndex=scalar.lastIndex=key.lastIndex;
    const string=value.exec(output);
    if(string){
      if(['action','note','summary'].includes(field)){
        const text=JSON.parse('"'+string[1]+'"');
        if(field==='action')action=text;
        else if(field==='note')note=text;
        else summary=text;
      }
      if(!string[2])break;
      comma.lastIndex=value.lastIndex;
    }else{
      if(!scalar.exec(output))break;
      comma.lastIndex=scalar.lastIndex;
    }
    if(!comma.exec(output))break;
    offset=comma.lastIndex;
  }
  return ((['finish','ask','remember'].includes(action)&&summary)||note).trimStart().slice(0,1800);
}

export async function readModelStream(body,progress){
  const decoder=new TextDecoder();
  let carry='',lines=[],content='',end=false,received=false,phase,preview='';
  function handle(line){
    if(line.startsWith('data:'))lines.push(line.slice(5).trimStart());
    if(line||!lines.length)return;
    const data=lines.join('\n');lines=[];
    if(data==='[DONE]'){end=true;return;}
    const response=JSON.parse(data);
    if(response.error){
      const error=response.error;
      throw providerError(error.status,{code:error.code??error.type,message:error.message??error});
    }
    const choice=response.choices?.[0],delta=choice?.delta;
    if(choice?.finish_reason && !['stop','end_turn','tool_calls'].includes(choice.finish_reason))
      throw Error('模型未完整生成下一步动作。');
    if(choice?.finish_reason)end=true;
    if(typeof delta?.content==='string'&&delta.content){
      content+=delta.content;received=true;
      if(content.length>1_000_000)throw Error('模型响应过长。');
      const next=actionPreview(content.slice(0,48_000));
      if(phase!=='output'||preview!==next){phase='output';preview=next;progress?.({phase,preview});}
    }else if(phase!=='output'&&phase!=='thinking'&&(delta?.reasoning_content||delta?.reasoning||delta?.thinking)){
      phase='thinking';progress?.({phase});
    }
  }
  for await(const chunk of body){
    carry+=decoder.decode(chunk,{stream:true});
    const split=carry.split('\n');carry=split.pop();
    for(const line of split)handle(line.replace(/\r$/,''));
    if(carry.length>1_000_000||lines.length>2000)throw Error('模型事件过长。');
    if(end&&received)break;
  }
  if(!end){handle((carry+decoder.decode()).replace(/\r$/,''));handle('');}
  if(!end||!received)throw Error('模型连接提前结束，没有收到完整动作。');
  return {choices:[{message:{content}}]};
}
