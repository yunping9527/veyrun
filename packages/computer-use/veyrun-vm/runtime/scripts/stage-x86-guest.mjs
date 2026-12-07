import fs from 'node:fs/promises';
import path from 'node:path';
import {guestImageProfile} from '../lib/guest-image-profile.mjs';
const [rootfs,kind]=process.argv.slice(2),root=process.cwd();
if(!rootfs||!['debian','kali'].includes(kind)||!rootfs.includes('/.local/x86-build-'))throw Error('Expected an isolated x86 build root');
const profile=await guestImageProfile(root,kind,'amd64');
const files={...profile.files,
 '/etc/systemd/network/20-veyrun.network':['[Match]\nType=ether\n\n[Network]\nDHCP=yes\nLinkLocalAddressing=no\n','0644'],
 '/etc/veyrun-system':[kind+'\n','0644'],
 '/usr/local/sbin/veyrun-initialize':[await fs.readFile('guests/x86/initialize.sh','utf8'),'0755'],
 '/etc/systemd/system/veyrun-initialize.service':[`[Unit]\nDescription=Initialize Veyrun VM identity\nAfter=local-fs.target\nBefore=ssh.service lightdm.service\n\n[Service]\nType=oneshot\nExecStart=/usr/local/sbin/veyrun-initialize\nRemainAfterExit=yes\n\n[Install]\nWantedBy=multi-user.target\n`,'0644'],
 '/etc/ssh/sshd_config.d/00-veyrun.conf':['PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\nPubkeyAuthentication yes\n','0644'],
 '/etc/chromium/policies/managed/local-robot.json':[JSON.stringify({ProxyMode:'fixed_servers',ProxyServer:'http://10.0.2.100:3128',ProxyBypassList:'localhost;127.0.0.1'}),'0644'],
};
for(const [file,[content,mode]] of Object.entries(files)){
 const dest=path.join(rootfs,file);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,content,{mode:parseInt(mode,8)});
}
