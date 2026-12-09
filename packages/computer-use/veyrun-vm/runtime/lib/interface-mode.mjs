/** Change only the graphical service and the boot target; leave terminal jobs running. */
export async function applyInterfaceMode(vm,mode,signal,timeout){
  const graphical=mode==='desktop';
  const script=`set -eu
systemctl ${graphical?'start':'stop'} display-manager.service
${graphical?'systemctl is-active --quiet display-manager.service':'if systemctl is-active --quiet display-manager.service; then exit 1; fi'}
systemctl set-default ${graphical?'graphical':'multi-user'}.target
test "$(systemctl get-default)" = ${graphical?'graphical':'multi-user'}.target`;
  const result=await vm.ssh('sudo -n /bin/sh -s',{input:script,signal,timeout,max:2000});
  if(result.code!==0)throw Error('Could not switch guest interface: '+result.stderr.toString().slice(-500));
}
