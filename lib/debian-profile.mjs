import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';

export async function debianProfile(root){
  const source=path.join(root,'guests','debian');
  const files={
    '/usr/local/bin/veyrun-desktop':[await readFile(path.join(source,'desktop-control.py'),'utf8'),'0755'],
    '/usr/local/sbin/veyrun-terminal':[await readFile(path.join(source,'terminal.sh'),'utf8'),'0755'],
    '/usr/local/bin/local-robot-display':[await readFile(path.join(root,'lib','guest-display.sh'),'utf8'),'0755'],
    '/etc/lightdm/lightdm.conf.d/50-local-robot.conf':[`[Seat:*]\nautologin-user=robot\nautologin-user-timeout=0\nuser-session=xfce\nxserver-command=X -s 0 -dpms\n`,'0644'],
    '/etc/xdg/autostart/local-robot-display.desktop':[`[Desktop Entry]\nType=Application\nName=Veyrun display\nExec=/usr/local/bin/local-robot-display\n`,'0644'],
  };
  const version=createHash('sha256').update(JSON.stringify(files)).digest('hex');
  files['/var/lib/veyrun-debian-profile']=[version+'\n','0644'];
  const build={
    '/usr/local/sbin/local-robot-bootstrap':[await readFile(path.join(source,'bootstrap.sh'),'utf8'),'0755'],
    '/etc/systemd/system/local-robot-bootstrap.service':[await readFile(path.join(source,'bootstrap.service'),'utf8'),'0644'],
  };
  const imageVersion=createHash('sha256').update(JSON.stringify([files,build])).digest('hex');
  return {version,imageVersion,files,build};
}

// The marker is installed last so an interrupted upgrade can be retried.
export function profileInstallScript(profile){
  const lines=['set -eu','tmp=$(mktemp -d)','trap \'find "$tmp" -type f -delete; rmdir "$tmp"\' EXIT'];
  let i=0;
  for(const [file,[content,mode]] of Object.entries(profile.files)){
    const key='VEYRUN_FILE_'+ ++i;
    lines.push(`cat > "$tmp/${i}" <<'${key}'`,content.replace(/\n$/,''),key,
      `install -D -m ${mode} "$tmp/${i}" '${file}'`);
  }
  return lines.join('\n')+'\n';
}
