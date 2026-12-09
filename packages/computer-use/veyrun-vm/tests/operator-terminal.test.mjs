import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {terminalStream} from '../runtime/lib/operator-terminal.mjs';

test('real operator PTY accepts unicode, resize and interrupt, then closes on view cancellation', {timeout:10000},async(t)=>{
  const input=new PassThrough({objectMode:true}),controller=new AbortController();
  const vm={sshExecutable:'/usr/bin/python3',sshArgs:()=>['-u',fileURLToPath(new URL('../runtime/lib/operator-terminal.py',import.meta.url))]};
  const send=value=>input.write(JSON.stringify(value));
  let stage=0,screen='';
  const signal=AbortSignal.any([controller.signal,t.signal]);
  signal.addEventListener('abort',()=>input.destroy(),{once:true});
  try{
    send({type:'resize',cols:132,rows:40});
    send({type:'input',data:"printf '\\n__PTY_OK__你好\\n'; stty size; read -r fixture\r"});
    for await(const chunk of terminalStream(vm,input,signal)){
      screen+=Buffer.from(chunk,'base64').toString();
      if(stage===0&&screen.includes('\r\n40 132\r\n')){
        stage=1;send({type:'input',data:'\u0003'});
      }
      if(stage===1&&screen.includes('^C')){
        stage=2;send({type:'input',data:"printf '\\n__INTERRUPTED_OK__\\n'\r"});
      }
      if(stage===2&&screen.includes('\r\n__INTERRUPTED_OK__\r\n')){
        stage=3;controller.abort();input.destroy();
      }
    }
    assert.match(screen,/\r\n__PTY_OK__你好\r\n/);assert.equal(stage,3);
  }finally{controller.abort();input.destroy();}
});
