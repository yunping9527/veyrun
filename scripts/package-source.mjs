import fs from 'node:fs/promises';
import path from 'node:path';
import {checked} from '../lib/vm.mjs';
const root=process.cwd(),{version}=JSON.parse(await fs.readFile('package.json','utf8'));
await fs.mkdir('dist',{recursive:true});
const file=path.resolve('dist','Veyrun-'+version+'-source.tar.gz');
const files=['package.json','package-lock.json','LICENSE','NOTICE','THIRD_PARTY.md','README.md','README.en.md','.github','.gitignore','.gitattributes','server.mjs','start-veyrun.command','web','lib','guests','scripts','test','desktop','docs','electron-builder.yml'];
await checked('/usr/bin/tar',['--uid=0','--gid=0','--uname=root','--gname=root',
  '--no-xattrs','--no-acls','--no-mac-metadata','--exclude=.DS_Store','--exclude=__pycache__',
  '-czf',file,...files],{cwd:root,env:{...process.env,COPYFILE_DISABLE:'1'},timeout:120000});
console.log(file);
