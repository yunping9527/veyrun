import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const maxBuffer=64_000, maxReturn=11_000;
const readyMarker=Buffer.from('__VEYRUN_TERMINAL_READY__');

// One real guest PTY, owned by the current conversation. The SSH client
// has escape processing and forwarding disabled; bytes are input to the guest.
export class GuestTerminal {
  constructor(vm,owner,onOutput,onClose){
    this.owner=owner;
    this.buffer=Buffer.alloc(0);
    let observing=false;
    const args=vm.sshArgs('sudo -n /usr/local/sbin/veyrun-terminal');
    const index=args.indexOf('-T');
    args.splice(index,1,'-tt','-e','none','-o','ClearAllForwardings=yes');
    this.process=spawn(vm.sshExecutable??'/usr/bin/ssh',args,{stdio:['pipe','pipe','pipe'],windowsHide:true});
    const add=chunk=>{
      this.output?.(chunk);
      this.buffer=Buffer.concat([this.buffer,chunk]);
      if(observing)onOutput?.(chunk);
      else{
        const marker=this.buffer.indexOf(readyMarker);
        if(marker>=0){observing=true;onOutput?.(this.buffer.subarray(marker+readyMarker.length));}
      }
      if(this.buffer.length>maxBuffer){this.buffer=this.buffer.subarray(-maxBuffer);this.lost=true;}
    };
    this.process.stdout.on('data',add);this.process.stderr.on('data',add);
    this.process.stdin.on('error',()=>{});
    this.process.once('error',e=>{this.error=e.message;this.ended=true;onClose?.();});
    this.process.once('close',code=>{this.exit=code;this.ended=true;onClose?.();});
  }
  async act(action,signal,onOutput){
    signal?.throwIfAborted();
    this.output=onOutput;
    try{
      if(action.op==='start'&&!this.ready){
        const deadline=Date.now()+8000;
        while(!this.ended&&!this.buffer.includes(readyMarker)&&Date.now()<deadline)await delay(100,undefined,{signal});
        const marker=this.buffer.indexOf(readyMarker);
        if(marker<0){
          const detail=this.buffer.toString().slice(-400);
          this.close();
          throw Error('root 交互终端启动失败：'+detail);
        }
        this.ready=true;
        this.buffer=this.buffer.subarray(marker+readyMarker.length);
      }
      if(['write','interrupt'].includes(action.op)){
        if(this.ended)throw Error('交互终端已断开，请重新启动');
        const input=action.op==='interrupt'?'\x03':action.text;
        await new Promise((resolve,reject)=>this.process.stdin.write(input,e=>e?reject(e):resolve()));
      }
      await delay(action.waitMs??(action.op==='start'?600:400),undefined,{signal});
      if(this.error)throw Error('无法连接交互终端：'+this.error);
      const truncated=Boolean(this.lost)||this.buffer.length>maxReturn;
      const data=this.buffer.subarray(-maxReturn);
      this.buffer=Buffer.alloc(0);this.lost=false;
      const state=this.ended?'[终端已退出，退出代码 '+(this.exit??'未知')+']':'[交互终端已连接]';
      return {code:this.ended&&this.exit!==0?1:0,stdout:Buffer.concat([data,Buffer.from('\n'+state)]),stderr:'',truncated};
    }finally{this.output=null;}
  }
  close(){
    this.process.stdin.destroy();
    if(!this.ended)this.process.kill('SIGTERM');
  }
}
