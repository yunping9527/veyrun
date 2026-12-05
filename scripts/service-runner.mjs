import {spawn} from 'node:child_process';
import {openSync,closeSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

process.umask(0o077);
const server=fileURLToPath(new URL('../server.mjs',import.meta.url));
const log=openSync(path.join(process.env.ROBOT_DATA_DIR,'server.log'),'a',0o600);
const child=spawn(process.execPath,[server],{stdio:['ignore',log,log]});
closeSync(log);
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>child.kill(signal));
child.once('error',()=>{process.exitCode=1;});
child.once('exit',(code)=>{process.exitCode=code??1;});
