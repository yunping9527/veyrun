import {randomInt} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {isImageInputUnsupported} from './task-errors.mjs';

const preferences=new Set(['auto','on','off']);
export function visionPreference(profile,{saved=false}={}){
  if(preferences.has(profile?.visionMode))return profile.visionMode;
  if(profile?.vision===true)return 'on';
  // Cursor's legacy switch was disabled, so false was never a user choice.
  if(profile?.mode!=='cursor'&&profile?.vision===false&&!saved)return 'off';
  return 'auto';
}

export function visionEnabled(preference,capability){
  return capability.transport&&capability.status!=='unsupported'&&
    (preference==='on'||preference==='auto'&&capability.status==='supported');
}

const result=(status='unknown',transport=true)=>({status,transport});
const fromModalities=values=>Array.isArray(values)?
  result(values.some(x=>x==='image'||x==='vision')?'supported':'unsupported'):result();

async function modelJson(url,options){
  const response=await fetch(url,{...options,redirect:'error'});
  if(!response.ok){await response.body?.cancel();return null;}
  let size=0;
  const chunks=[];
  for await(const chunk of response.body??[]){
    size+=chunk.length;
    if(size>768_000)return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

export async function modelVision(config,{subscription,key,signal}={}){
  const timeout=AbortSignal.timeout(3500);
  signal=signal?AbortSignal.any([signal,timeout]):timeout;
  try{
    if(config.mode==='cursor'){
      const capability=await subscription.cursorImageSupport();
      if(!capability.transport)return result('unsupported',false);
      return {...result(),build:capability.build};
    }
    if(config.mode==='codex'){
      const models=await subscription.models('codex',signal);
      const selected=models.find(x=>config.model==='默认'?x.default:x.id===config.model);
      return result(selected?.vision===true?'supported':selected?.vision===false?'unsupported':'unknown');
    }
    if(!config.model)return result();
    const base=new URL(config.base);
    if(config.mode==='local'&&base.pathname==='/v1'){
      const show=await modelJson(new URL('/api/show',base),{method:'POST',signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({model:config.model,verbose:false})}).catch(()=>null);
      if(Array.isArray(show?.capabilities))return fromModalities(show.capabilities);
    }
    const headers=config.mode==='remote'&&key?{Authorization:'Bearer '+key}:{};
    const id=encodeURIComponent(config.model);
    if(id==='.'||id==='..')return result();
    const data=await modelJson(config.base+'/models/'+id,{headers,signal});
    return fromModalities(data?.input_modalities??data?.architecture?.input_modalities);
  }catch{
    return config.mode==='cursor'?result('unknown',false):result();
  }
}

const challengeCodes=['5803467','9294573'];
export async function probeModelImage(config,{key,requestModel,signal}){
  const code=challengeCodes[randomInt(challengeCodes.length)];
  const jpeg=await readFile(new URL('./fixtures/vision-'+code+'.jpg',import.meta.url));
  signal=signal?AbortSignal.any([signal,AbortSignal.timeout(23_000)]):AbortSignal.timeout(23_000);
  try{
    const response=await requestModel({...config,vision:true},key,'chat/completions',{
      model:config.model,messages:[{role:'user',content:[
        {type:'text',text:'This is a synthetic image input test. Read the seven digits printed in the attached image, in order. Return those digits only, or NOIMAGE if there is no image or you cannot read it. Do not use tools.'},
        {type:'image_url',image_url:{url:'data:image/jpeg;base64,'+jpeg.toString('base64')}}
      ]}]
    },signal);
    const text=String(response.choices?.[0]?.message?.content??'');
    if(new RegExp('(?:^|[^0-9])'+code+'(?:$|[^0-9])').test(text))return result('supported');
    return result();
  }catch(e){
    if(isImageInputUnsupported(e))return result('unsupported');
    return result();
  }
}
