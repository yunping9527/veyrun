/** Duplex RFB transport; the Gateway owns authentication and flow control. */
import net from 'node:net';
import {once} from 'node:events';

export async function* desktopStream(endpoint,uplink,signal){
  signal.throwIfAborted();
  const socket=net.createConnection(typeof endpoint==='string'?{path:endpoint,signal}:{...endpoint,signal});
  socket.setNoDelay(true);
  const input=uplink[Symbol.asyncIterator]();
  let sending;
  try {
    await once(socket,'connect',{signal});
    sending=(async()=>{
      while(!signal.aborted&&!socket.destroyed){
        const next=await input.next();
        if(next.done){socket.end();return;}
        signal.throwIfAborted();
        // RFB transport items are canonical base64, bounded to one 64 KiB chunk.
        if(typeof next.value!=='string'||next.value.length>87384)throw Error('Invalid desktop input chunk');
        const bytes=Buffer.from(next.value,'base64');
        if(bytes.length>65536||bytes.toString('base64')!==next.value)throw Error('Invalid desktop input chunk');
        await new Promise((resolve,reject)=>socket.write(bytes,error=>error?reject(error):resolve()));
      }
    })();
    // Input failures also terminate a reader waiting for the next screen update.
    void sending.catch(error=>socket.destroy(error));
    for await(const bytes of socket)yield bytes.toString('base64');
  } finally {
    socket.destroy();
    // Gateway uplink return wakes its pending read before joining the writer.
    await input.return?.();
    await sending;
  }
}
