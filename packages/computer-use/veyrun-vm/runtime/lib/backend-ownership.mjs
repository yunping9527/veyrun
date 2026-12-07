import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// A separate SQLite transaction provides an OS-owned, cross-process lock.
// A crash releases it automatically; never delete or steal a live lock file.
export function acquireBackend(dir){
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const file=path.join(dir,'backend-lock.sqlite');
  const lock=new DatabaseSync(file);
  try{
    fs.chmodSync(file,0o600);
    lock.exec('PRAGMA busy_timeout=0; PRAGMA locking_mode=EXCLUSIVE; CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY); BEGIN EXCLUSIVE;');
  }catch(error){
    lock.close();
    if(error.errcode===5||error.errcode===6)throw Error('This workspace is already running in another Veyrun backend.');
    throw error;
  }
  let closed=false;
  return ()=>{if(!closed){closed=true;lock.close();}};
}
