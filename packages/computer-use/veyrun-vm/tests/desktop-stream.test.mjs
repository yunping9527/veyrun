import {test} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {once} from 'node:events';
import {desktopStream} from '../runtime/lib/desktop-stream.mjs';

function inputQueue(){
  const values=[];let waiter,done=false;
  return {
    push(value){values.push(value);waiter?.();},
    [Symbol.asyncIterator](){return this;},
    async next(){
      while(!done&&!values.length)await new Promise(resolve=>{waiter=resolve;});
      return done?{done:true}:{done:false,value:values.shift()};
    },
    async return(){done=true;waiter?.();return {done:true};},
  };
}
async function fixture(){
  const server=net.createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const input=inputQueue(),abort=new AbortController();
  const stream=desktopStream({host:'127.0.0.1',port:server.address().port},input,abort.signal);
  const accepted=once(server,'connection'),first=stream.next();
  const [peer]=await accepted;peer.write('RFB 003.008\n');await first;
  return {server,input,abort,stream,peer,async close(){abort.abort();await stream.return();peer.destroy();server.close();}};
}
test('live desktop forwards ordered binary input and changing screen bytes on one connection',async()=>{
  const b=await fixture();
  try {
    const received=once(b.peer,'data');
    b.input.push(Buffer.from([0,255,17]).toString('base64'));
    assert.deepEqual((await received)[0],Buffer.from([0,255,17]));
    const next=b.stream.next();b.peer.write(Buffer.from([255,0,42]));
    assert.deepEqual(Buffer.from((await next).value,'base64'),Buffer.from([255,0,42]));
  }finally{await b.close();}
});
for(const value of ['not base64',Buffer.alloc(65537).toString('base64')]){
  test('invalid or oversized operator input terminates the attachment',async()=>{
    const b=await fixture();
    try {
      const reading=b.stream.next();b.input.push(value);
      await assert.rejects(reading,/Invalid desktop input chunk/);
    }finally{await b.close();}
  });
}
test('guest disconnect ends a desktop stream without retaining a pending input reader',async()=>{
  const b=await fixture();
  try {
    const next=b.stream.next();b.peer.end();
    assert.equal((await next).done,true);
    assert.equal((await b.input.next()).done,true);
  }finally{await b.close();}
});
