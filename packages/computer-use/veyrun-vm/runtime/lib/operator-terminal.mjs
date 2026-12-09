/** Independent operator SSH channel: never consumes the Agent's persistent terminal. */
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {quote} from './vm.mjs';

const source=readFileSync(new URL('./operator-terminal.py',import.meta.url),'utf8');

export function terminalMessage(raw){
  if(typeof raw!=='string'||Buffer.byteLength(raw)>65536)throw Error('Invalid terminal input');
  const value=JSON.parse(raw);
  if(value?.type==='input'&&typeof value.data==='string')return JSON.stringify({type:'input',data:value.data})+'\n';
  if(value?.type==='resize'&&Number.isInteger(value.cols)&&value.cols>=2&&value.cols<=400&&Number.isInteger(value.rows)&&value.rows>=1&&value.rows<=200)
    return JSON.stringify({type:'resize',cols:value.cols,rows:value.rows})+'\n';
  throw Error('Invalid terminal input');
}

export async function* terminalStream(vm,uplink,signal){
  signal.throwIfAborted();
  const process=spawn(vm.sshExecutable,vm.sshArgs('sudo -n python3 -u -c '+quote(source)),{stdio:['pipe','pipe','pipe'],windowsHide:true});
  let stderr='';
  process.stderr.on('data',data=>{stderr=(stderr+data.toString()).slice(-2000);});
  const closed=new Promise((resolve,reject)=>{process.once('error',reject);process.once('close',resolve);});
  // A spawn error must also wake the output iterator, and always has a rejection owner.
  void closed.catch(error=>process.stdout.destroy(error));
  const abort=()=>{process.stdin.end();process.kill();};
  signal.addEventListener('abort',abort,{once:true});
  const input=uplink[Symbol.asyncIterator]();
  const sending=(async()=>{
    while(!signal.aborted){
      const next=await input.next();
      if(next.done){process.stdin.end();return;}
      signal.throwIfAborted();
      const data=terminalMessage(next.value);
      await new Promise((resolve,reject)=>process.stdin.write(data,error=>error?reject(error):resolve()));
    }
  })();
  // Stream failures must terminate both directions.
  process.stdin.on('error',error=>process.stdout.destroy(error));
  void sending.catch(error=>process.stdout.destroy(error));
  try{
    for await(const bytes of process.stdout)yield bytes.toString('base64');
    const code=await closed;
    if(!signal.aborted)throw Error(code===0?'Guest terminal closed. Reconnect to start a new shell.':'Guest terminal failed: '+stderr);
  }catch(error){
    if(!signal.aborted)throw error;
  }finally{
    abort();signal.removeEventListener('abort',abort);
    const settled=await Promise.allSettled([input.return?.(),sending,closed]);
    if(!signal.aborted)for(const result of settled)if(result.status==='rejected')throw result.reason;
  }
}
