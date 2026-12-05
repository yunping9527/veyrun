import path from 'node:path';

export const windows=process.platform==='win32';
export const guestArch=windows?'amd64':'arm64';
export const runtimeRoot=()=>process.env.ROBOT_QEMU_DIR??(windows?path.resolve('dist/runtime'):'/opt/homebrew');
export const runtimeTool=name=>path.join(runtimeRoot(),'bin',name+(windows?'.exe':''));
export const sshExecutable=()=>windows?path.join(runtimeRoot(),'ssh/ssh.exe'):'/usr/bin/ssh';
export const nullDevice=windows?'NUL':'/dev/null';
export const qemuBinary=()=>runtimeTool(windows?'qemu-system-x86_64':'qemu-system-aarch64');
export function machineOptions(platform=process.platform,{software=false}={}){
  if(platform==='win32')return ['-machine','q35','-accel',software?'tcg,thread=multi':'whpx,kernel-irqchip=off','-cpu',software?'max':'qemu64'];
  if(platform==='linux')return ['-machine','q35','-accel',software?'tcg,thread=multi':'kvm','-cpu',software?'max':'host'];
  return ['-machine','virt,accel=hvf','-cpu','host'];
}
