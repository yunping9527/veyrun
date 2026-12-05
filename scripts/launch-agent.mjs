import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const [mode,dir,root,port]=process.argv.slice(2);
const label='com.localrobot.workbench.'+createHash('sha256').update(dir).digest('hex').slice(0,13);
if(mode==='label'){console.log(label);process.exit(0);}
const enc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const str=v=>'<string>'+enc(v)+'</string>';
const val=(k,v)=>'<key>'+k+'</key>'+str(v);
const config='<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'+
  '<plist version="1.0"><dict>'+val('Label',label)+
  '<key>ProgramArguments</key><array>'+str(process.env.ROBOT_NODE_PATH??process.execPath)+str(path.join(root,'scripts','service-runner.mjs'))+'</array>'+
  '<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>AbandonProcessGroup</key><true/><key>ThrottleInterval</key><integer>3</integer>'+
  '<key>EnvironmentVariables</key><dict>'+val('PATH','/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin')+val('ROBOT_DATA_DIR',dir)+val('ROBOT_PORT',port)+
  val('ROBOT_QEMU_DIR',process.env.ROBOT_QEMU_DIR??'/opt/homebrew')+'</dict></dict></plist>\n';
const file=path.join(dir,label+'.plist');
fs.writeFileSync(file,config,{mode:0o600});
console.log(file);
