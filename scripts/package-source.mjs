import fs from 'node:fs/promises';
import path from 'node:path';
import {checked} from '../lib/vm.mjs';
const root=process.cwd(),{version}=JSON.parse(await fs.readFile('package.json','utf8'));
await fs.mkdir('dist',{recursive:true});
const file=path.resolve('dist','Veyrun-'+version+'-source.tar.gz');
const files=['package.json','package-lock.json','LICENSE','NOTICE','THIRD_PARTY.md','README.md','README.en.md','.github','.gitignore','server.mjs','start-veyrun.command','web','lib','guests','scripts','test','desktop','docs','electron-builder.yml'];
await checked('/usr/bin/tar',['--exclude=.DS_Store','--exclude=__pycache__','-czf',file,...files],{cwd:root,timeout:120000});
console.log(file);
