export const retryDelays=[4,10,30,60,120,180,300];

export class TaskFault extends Error {
  constructor(code,message,{status,wait,kind='blocked'}={}){
    super(message);Object.assign(this,{code,status,wait,kind});
  }
}

export function isContextOverflow(code,message){
  return /^(context_length_exceeded|context_window_exceeded|context_overflow|prompt_too_long|input_too_long)$/i.test(String(code??''))||
    /\b(?:maximum context length|(?:context length|context window)(?: (?:was|is|has been))? exceeded|exceed(?:s|ed)? (?:the |this model's )?(?:maximum )?context (?:length|window)|(?:the )?prompt is too long|too many input tokens)\b/i.test(String(message??''));
}

export function isImageInputUnsupported(error){
  const detail=String(error?.providerMessage||error?.message||'');
  return /unsupported_image|image_input_not_supported/i.test(String(error?.providerCode??''))||
    /unknown option[^\n]{0,40}--image|(?:does not support|doesn't support|unsupported|not supported|not enabled)[^.!\n]{0,70}(?:images?|vision|image_url)|(?:images?|vision|image_url)[^.!\n]{0,70}(?:does not support|doesn't support|unsupported|not supported|not enabled)/i.test(detail);
}

export function modelFault(error,{invalid=false}={}){
  if(error instanceof TaskFault)return error;
  const status=Number(error?.status),wait=error?.wait;
  const detail=String(error?.providerMessage??error?.message??'');
  const providerCode=String(error?.providerCode??'');
  if(!invalid&&(status===413||isContextOverflow(providerCode,status===400||!status?detail:'')))
    return new TaskFault('MODEL_CONTEXT_OVERFLOW','模型的上下文窗口不足。',{status,kind:'compact'});
  if(!invalid&&isImageInputUnsupported(error))
    return new TaskFault('MODEL_IMAGE_UNSUPPORTED','当前模型拒绝了图片输入。请在模型设置重新检测，或切换到支持图片的模型。',{status});
  if(invalid||error instanceof SyntaxError)return new TaskFault('MODEL_INVALID_ACTION','模型没有返回可执行的动作，正在要求它重新生成。',{kind:'format'});
  if(status===401||status===403)return new TaskFault('MODEL_AUTH_REQUIRED','模型授权不可用，请检查 API 密钥或订阅登录后重试。',{status});
  if(status===429)return new TaskFault('MODEL_RATE_LIMIT','模型服务限流或额度暂不可用。',{status,wait,kind:'retry'});
  if(status===404)return new TaskFault('MODEL_NOT_FOUND','模型或接口不存在，请核对模型名称和 API 地址。',{status});
  if(status===408||status===504||/超时|timeout|timed out/i.test(detail))return new TaskFault('MODEL_TIMEOUT','等待模型响应超时。',{status,kind:'retry'});
  if(status===422&&/自身工具/.test(detail))return new TaskFault('MODEL_PROVIDER_TOOL','订阅模型尝试使用自身工具。请更换模型或在设置里测试该接入。',{status});
  if(status>=400&&status<500)return new TaskFault('MODEL_REQUEST_REJECTED','模型服务拒绝了请求，请检查模型设置或服务端参数。',{status});
  if(status>=500)return new TaskFault('MODEL_SERVICE_UNAVAILABLE','模型服务暂时不可用。',{status,kind:'retry'});
  return new TaskFault('MODEL_CONNECTION','未能取得完整的模型响应。',{kind:'retry'});
}

export function providerError(status,{code,message,wait}={}){
  status=Number(status)||undefined;
  if(!status){
    if(/^(invalid_api_key|authentication_error|unauthorized|invalid_token)$/i.test(String(code??'')))status=401;
    if(/^(rate_limit_exceeded|rate_limit_error|too_many_requests|insufficient_quota)$/i.test(String(code??'')))status=429;
    if(/^model_not_found$/i.test(String(code??'')))status=404;
  }
  return Object.assign(Error(status?'模型服务返回 HTTP '+status:'模型服务中断了流式响应。'),
    {status,providerCode:code,providerMessage:typeof message==='string'?message.slice(0,2000):'',wait});
}

export function retryAfter(value,now=Date.now()){
  if(!value)return undefined;
  const seconds=/^\d+$/.test(value)?Number(value):(Date.parse(value)-now)/1000;
  return Number.isFinite(seconds)&&seconds>0?Math.min(900,Math.ceil(seconds)):undefined;
}

export function retrySeconds(count,wait){
  return Math.max(retryDelays[Math.min(Math.max(count,1)-1,retryDelays.length-1)],wait??0);
}
