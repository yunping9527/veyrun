/** Bounded, session-scoped mirrors of actual Agent shell and PTY bytes. */
import {LlmError} from '@deepseek-ai/dsh-llm';

const terminalError=message=>LlmError.fromFailure({code:'VM_TERMINAL_STREAM',message});

export class AgentTerminals {
  constructor({maxBytes,maxSessions}){this.maxBytes=maxBytes;this.maxSessions=maxSessions;this.entries=new Map();}
  entry(vm,owner){
    if(this.closed)throw terminalError('Agent terminal service closed');
    const key=JSON.stringify([vm,owner]);let entry=this.entries.get(key);
    if(!entry){
      if(this.entries.size>=this.maxSessions){
        const oldest=[...this.entries].find(([,value])=>value.listeners.size===0)??this.entries.entries().next().value;
        for(const listener of oldest[1].listeners)listener.fail(terminalError('Agent terminal replay was evicted; reconnect to follow current output'));
        this.entries.delete(oldest[0]);
      }
      entry={history:Buffer.alloc(0),truncated:false,phase:'waiting',listeners:new Set()};
      this.entries.set(key,entry);
    }
    else{this.entries.delete(key);this.entries.set(key,entry);}
    return entry;
  }
  state(vm,owner,phase){
    const entry=this.entry(vm,owner);
    if(entry.phase===phase)return;
    entry.phase=phase;
    for(const listener of entry.listeners)listener.push({kind:'state',phase,truncated:entry.truncated});
  }
  write(vm,owner,bytes){
    if(!bytes.length)return;
    const entry=this.entry(vm,owner);
    this.state(vm,owner,'live');
    const data=Buffer.from(bytes);
    entry.truncated ||= entry.history.length+data.length>this.maxBytes;
    entry.history=Buffer.concat([entry.history,data]).subarray(-this.maxBytes);
    for(const listener of entry.listeners)listener.push({kind:'output',data});
  }
  async *watch(vm,owner,signal){
    signal.throwIfAborted();
    const entry=this.entry(vm,owner),queue=[];let pendingBytes=0,wake,error,done=false;
    const notify=()=>{wake?.();wake=undefined;};
    const listener={
      push:(event)=>{
        if(done||error)return;
        pendingBytes+=event.kind==='output'?event.data.length:0;
        if(pendingBytes>this.maxBytes){error=terminalError('Agent terminal viewer fell behind; reconnect to replay recent output');queue.length=0;}
        else queue.push(event);
        notify();
      },
      close:()=>{done=true;notify();},
      fail:reason=>{error=reason;queue.length=0;notify();},
    };
    const abort=()=>listener.close();
    entry.listeners.add(listener);signal.addEventListener('abort',abort,{once:true});
    if(entry.history.length)listener.push({kind:'output',data:entry.history});
    queue.push({kind:'state',phase:entry.phase,truncated:entry.truncated});
    try{
      while(!done){
        if(error)throw error;
        const event=queue.shift();
        if(event){
          if(event.kind==='output'){pendingBytes-=event.data.length;yield {kind:'output',data:event.data.toString('base64')};}
          else yield event;
        }else await new Promise(resolve=>{wake=resolve;});
      }
    }finally{entry.listeners.delete(listener);signal.removeEventListener('abort',abort);}
  }
  close(){
    this.closed=true;
    for(const entry of this.entries.values())for(const listener of entry.listeners)listener.close();
    this.entries.clear();
  }
}
