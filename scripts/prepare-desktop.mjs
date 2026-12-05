import path from 'node:path';
import {prepareDesktop} from '../lib/desktop-setup.mjs';
const resources=path.resolve(process.argv[2]),dataDir=path.resolve(process.env.ROBOT_DATA_DIR);
const cancellation=new AbortController();
for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>cancellation.abort(Error('Workspace preparation canceled.')));
process.stdout.on('error',()=>{});process.stderr.on('error',()=>{});
try{
  await prepareDesktop({root:path.resolve(import.meta.dirname,'..'),resources,dataDir,signal:cancellation.signal,progress:value=>console.log(JSON.stringify(value))});
}catch(error){console.error(error.message);process.exitCode=1;}
