import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
export function openStore(dir) {
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(path.join(dir,'robot.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY,value TEXT NOT NULL);');
  const get=db.prepare('SELECT value FROM settings WHERE name=?');
  const set=db.prepare('INSERT INTO settings(name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value');
  return {db,read:(name,fallback=null)=>{const row=get.get(name);return row?JSON.parse(row.value):fallback;},write:(name,val)=>set.run(name,JSON.stringify(val))};
}
