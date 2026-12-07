import fs from 'node:fs/promises';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {checked} from './vm.mjs';

const marker='VEYRUN_KALI_INSTALL_COMPLETE';
const username='veyrun';

function answers(hash){
  return `d-i debian-installer/locale string en_US.UTF-8
d-i keyboard-configuration/xkb-keymap select us
keyboard-configuration keyboard-configuration/modelcode string pc105
keyboard-configuration keyboard-configuration/layoutcode string us
keyboard-configuration keyboard-configuration/variantcode string
keyboard-configuration keyboard-configuration/layout select English (US)
keyboard-configuration keyboard-configuration/variant select English (US)
d-i netcfg/enable boolean false
d-i netcfg/get_hostname string kali
d-i netcfg/get_domain string local
d-i hw-detect/load_firmware boolean false
d-i apt-setup/use_mirror boolean false
d-i apt-setup/services-select multiselect
d-i apt-setup/cdrom/set-first boolean false
d-i apt-setup/disable-cdrom-entries boolean true
d-i pkgsel/upgrade select none
d-i pkgsel/update-policy select none
d-i pkgsel/include string openssh-server sudo
d-i passwd/root-login boolean false
d-i passwd/user-fullname string Veyrun
d-i passwd/username string ${username}
d-i passwd/user-password-crypted password ${hash}
d-i clock-setup/utc boolean true
d-i clock-setup/ntp boolean false
d-i time/zone string Etc/UTC
d-i partman-auto/disk string /dev/vda
d-i partman-auto/method string regular
d-i partman-auto/choose_recipe select atomic
d-i partman-partitioning/confirm_write_new_label boolean true
d-i partman/choose_partition select finish
d-i partman/confirm boolean true
d-i partman/confirm_nooverwrite boolean true
tasksel tasksel/first multiselect desktop, desktop-xfce, standard
popularity-contest popularity-contest/participate boolean false
d-i grub-installer/only_debian boolean true
d-i grub-installer/force-efi-extra-removable boolean true
d-i finish-install/reboot_in_progress note
d-i debian-installer/exit/poweroff boolean true
d-i preseed/late_command string /bin/sh /veyrun-finish.sh
`;
}

const finishScript=`#!/bin/sh
set -eu
exec >/dev/console 2>&1
if [ ! -x /target/usr/bin/startxfce4 ]; then
  echo 'Veyrun: XFCE is missing from the target system'
  exit 1
fi
mkdir -p /target/etc/lightdm/lightdm.conf.d
cat >/target/etc/lightdm/lightdm.conf.d/90-veyrun.conf <<'CONF'
[Seat:*]
autologin-user=${username}
autologin-user-timeout=0
user-session=xfce
CONF
/bin/sh /setup.sh --target
mkdir -p /target/var/lib/veyrun-seed
for file in kali-setup.sh bootstrap.sh bootstrap.service profile-install.sh instance.json; do
  cp "/$file" "/target/var/lib/veyrun-seed/$file"
done
mv /target/var/lib/veyrun-seed/kali-setup.sh /target/var/lib/veyrun-seed/setup.sh
in-target /bin/bash /var/lib/veyrun-seed/setup.sh --install
echo ${marker}
`;

export async function provisionKali({dir,iso,config,qemu,img,firmware,payload,output,signal}){
  const overlay=path.join(dir,'robot.qcow2');
  const serial=path.join(dir,'kali-install.log');
  const space=await fs.statfs(dir,{bigint:true});
  if(space.bavail*space.bsize<6n*1024n**3n)throw Error('自动安装 Kali 至少需要 6 GiB 可用空间');
  const stage=await fs.mkdtemp(path.join(dir,'kali-setup-'));
  const disk=path.join(stage,'system.qcow2');
  const kernel=path.join(stage,'vmlinuz'),initrd=path.join(stage,'initrd.gz'),vars=path.join(stage,'uefi-vars.fd');
  try{
    output('正在准备离线安装 · 将自动设置账户和桌面');
    const hash=JSON.parse(payload['instance.json']).passwordHash;
    if(!hash.startsWith('$6$'))throw Error('无法为 Kali 生成本机账户密码');
    await fs.writeFile(path.join(stage,'preseed.cfg'),answers(hash),{mode:0o600});
    await fs.writeFile(path.join(stage,'veyrun-finish.sh'),finishScript,{mode:0o600});
    await fs.copyFile(new URL('./guest-browser.py',import.meta.url),path.join(stage,'browser.py'));
    await fs.copyFile(new URL('./guest-browser-install.sh',import.meta.url),path.join(stage,'setup.sh'));
    await fs.copyFile(new URL('./guest-display.sh',import.meta.url),path.join(stage,'display.sh'));
    const names=['preseed.cfg','veyrun-finish.sh','browser.py','setup.sh','display.sh'];
    for(const [name,content] of Object.entries(payload)){
      const dest=name==='setup.sh'?'kali-setup.sh':name;
      await fs.writeFile(path.join(stage,dest),content,{mode:0o600});names.push(dest);
    }
    const archive=await checked('/usr/bin/cpio',['-o','-H','newc'],{cwd:stage,input:names.join('\n')+'\n',signal});
    const extract=file=>checked('/usr/bin/tar',['-xOf',iso,'install.a64/'+file],{timeout:90_000,max:80_000_000,signal});
    await fs.writeFile(kernel,await extract('vmlinuz'),{mode:0o600});
    await fs.writeFile(initrd,await extract('initrd.gz'),{mode:0o600});
    await fs.appendFile(initrd,gzipSync(archive));
    await fs.copyFile(path.join(path.dirname(firmware),'edk2-arm-vars.fd'),vars);
    await fs.writeFile(serial,'',{mode:0o600});
    await checked(img,['create','-f','qcow2',disk,config.disk+'G'],{signal});
    output('正在自动安装 Kali 桌面 · 无需操作，完成后会自动启动');
    const pflash=(file,unit)=>`if=pflash,format=raw,unit=${unit},${unit===0?'readonly=on,':''}file=${file.replaceAll(',',',,')}`;
    const block=(name,driver,filename,ro=false)=>JSON.stringify({driver,'node-name':name,...(ro?{'read-only':true}:{}),file:{driver:'file',filename}});
    await checked(qemu,['-L',path.dirname(firmware),'-name','Veyrun Kali Setup','-machine','virt,accel=hvf','-cpu','host','-smp',String(config.cpus),'-m',String(config.memory),
      '-drive',pflash(firmware,0),'-drive',pflash(vars,1),'-display','none','-no-reboot','-nic','none','-monitor','none',
      '-serial','file:'+serial,
      '-blockdev',block('target','qcow2',disk),'-device','virtio-blk-pci,drive=target',
      '-blockdev',block('media','raw',iso,true),'-device','virtio-scsi-pci,id=installer','-device','scsi-cd,drive=media,bus=installer.0',
      '-device','virtio-rng-pci','-kernel',kernel,'-initrd',initrd,'-append',
      'auto=true priority=critical preseed/interactive=false DEBIAN_FRONTEND=text console=ttyAMA0,115200 ---'],{timeout:45*60_000,signal});
    if(!(await fs.readFile(serial,'utf8')).includes(marker))throw Error('Kali 未完成安装，请查看 kali-install.log 后重试');
    await fs.rename(vars,path.join(dir,'uefi-vars.fd'));
    await fs.link(disk,overlay); // never replace any existing guest disk
    output('Kali 安装完成 · 正在从系统盘启动');
  }finally{
    await fs.rm(stage,{recursive:true,force:true});
  }
}
