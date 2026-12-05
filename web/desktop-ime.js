// An editable host element lets the OS input method compose text. Ordinary
// keys still go through the viewer's existing keyboard handler.
export class DesktopIME {
  constructor(input,display,sendText,report){
    Object.assign(this,{input,display,sendText,report});
    this.session=null;
    this.composing=false;
    this.committed=null;
    this.commitTimer=null;
    this.localKeys=new Set();
    display.addEventListener('mousedown',e=>{
      if(!this.session||!e.target.closest('canvas'))return;
      if(this.session.pending){
        e.preventDefault();e.stopImmediatePropagation();return;
      }
      e.preventDefault();
      const rect=input.offsetParent.getBoundingClientRect();
      input.style.left=Math.max(0,Math.min(e.clientX-rect.left,rect.width-2))+'px';
      input.style.top=Math.max(0,Math.min(e.clientY-rect.top,rect.height-24))+'px';
      input.focus({preventScroll:true});
    },true);
    for(const type of ['keydown','keyup'])input.addEventListener(type,e=>this.key(e));
    input.addEventListener('compositionstart',()=>{
      if(this.session){
        this.session.queue.push({release:true});
        void this.drain(this.session);
        this.composing=true;this.committed=null;clearTimeout(this.commitTimer);
      }
    });
    input.addEventListener('compositionend',e=>{
      if(!this.session)return;
      this.composing=false;
      this.committed=e.data||'';
      input.value='';
      if(this.committed)this.commit(this.committed);
      clearTimeout(this.commitTimer);
      // Browsers may emit the final input event before or after compositionend.
      this.commitTimer=setTimeout(()=>{this.committed=null;},0);
    });
    input.addEventListener('input',e=>{
      if(!this.session||this.composing||e.isComposing)return;
      const data=e.data??input.value;
      input.value='';
      if(this.committed!==null&&(data===this.committed||e.inputType==='insertFromComposition'||e.inputType==='insertCompositionText'))return;
      if(data)this.commit(data);
    });
    input.addEventListener('paste',e=>{
      if(!this.session)return;
      e.preventDefault();
      const text=e.clipboardData?.getData('text/plain');
      if(text)this.commit(text);
    });
    input.addEventListener('blur',()=>{
      if(!this.session)return;
      this.composing=false;this.input.value='';
      // The canvas is not focused; release any held remote modifiers.
      this.releaseKeys(this.session);
    });
  }
  setTarget(rfb,vmId){
    if(this.session?.rfb===rfb&&this.session?.vmId===vmId)return;
    const old=this.session;
    if(old){
      this.releaseKeys(old);
      old.rfb.focusOnClick=true;
      old.abort.abort();
    }
    this.session=null;
    this.composing=false;this.committed=null;clearTimeout(this.commitTimer);
    this.input.value='';
    this.localKeys.clear();
    this.input.disabled=!rfb;
    if(!rfb)return;
    const canvas=this.display.querySelector('canvas');
    if(!canvas){this.input.disabled=true;return;}
    rfb.focusOnClick=false;
    this.session={rfb,vmId,canvas,abort:new AbortController(),queue:[],held:new Map(),pending:false};
  }
  key(e){
    const s=this.session;
    if(!s)return;
    const code=e.code||e.key;
    if(e.type==='keyup'&&this.localKeys.delete(code))return;
    // Leave the browser's composition and candidate-selection keys alone.
    if(this.composing||e.isComposing||e.keyCode===229||e.key==='Process'||e.key==='Dead'){
      if(e.type==='keydown')this.localKeys.add(code);
      return;
    }
    // Let the host deliver its clipboard as a paste event instead of pasting
    // the guest's potentially unrelated clipboard.
    if((e.ctrlKey||e.metaKey)&&e.code==='KeyV'&&!e.altKey){
      if(e.type==='keydown')this.localKeys.add(code);
      return;
    }
    e.preventDefault();e.stopPropagation();
    const modifiers=Object.fromEntries(['CapsLock','NumLock','AltGraph','Alt','Control','Meta','Shift'].map(k=>[k,e.getModifierState(k)]));
    const item={type:e.type,init:{key:e.key,code:e.code,location:e.location,repeat:e.repeat,
      altKey:e.altKey,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,metaKey:e.metaKey,
      keyCode:e.keyCode,which:e.which,bubbles:true,cancelable:true},modifiers};
    this.enqueue(s,item);
  }
  enqueue(s,item){
    if(s.pending||s.queue.length)s.queue.push(item);
    else this.forward(s,item);
  }
  forward(s,item){
    const event=new KeyboardEvent(item.type,item.init);
    Object.defineProperty(event,'getModifierState',{value:key=>Boolean(item.modifiers[key])});
    const key=item.init.code||item.init.key;
    if(item.type==='keydown')s.held.set(key,item);
    else s.held.delete(key);
    s.canvas.dispatchEvent(event);
  }
  releaseKeys(s,dropQueued=true){
    if(dropQueued)s.queue=s.queue.filter(item=>item.text!==undefined);
    for(const item of [...s.held.values()])this.forward(s,{...item,type:'keyup',init:{...item.init,repeat:false}});
  }
  commit(text){
    const s=this.session;
    if(!s||!text)return;
    s.queue.push({text});
    void this.drain(s);
  }
  async drain(s){
    if(s.pending)return;
    s.pending=true;
    try{
      while(this.session===s&&s.queue.length){
        const item=s.queue.shift();
        if(item.release)this.releaseKeys(s,false);
        else if(item.text!==undefined)await this.sendText(s.vmId,item.text,s.abort.signal);
        else this.forward(s,item);
      }
    }catch(e){
      s.queue=[];this.releaseKeys(s);
      if(this.session===s&&!s.abort.signal.aborted)this.report(e.message);
    }finally{s.pending=false;}
  }
}
