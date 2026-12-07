#!/bin/bash
set -euo pipefail
exec >>/var/log/veyrun-initialize.log 2>&1
kind=$(cat /etc/veyrun-system)
if [ "$kind" = kali ]; then user=veyrun; else user=robot; fi
media=$(blkid -L VEYRUN_SEED || true)
test -n "$media"
install -d -m 0700 /run/veyrun-seed
mountpoint -q /run/veyrun-seed || mount -o ro "$media" /run/veyrun-seed
python3 - "$user" <<'PY'
import hashlib,json,pathlib,re,subprocess,sys
user=sys.argv[1]
config=json.loads(pathlib.Path('/run/veyrun-seed/instance.json').read_text())
key=config['publicKey'].strip()
if not re.fullmatch(r'ssh-ed25519 [A-Za-z0-9+/=]+(?: [^\r\n]*)?',key): raise ValueError('Invalid instance key')
resolution=config.get('resolution','1280x800')
if resolution not in ['1024x768','1280x800','1440x900','1600x900','1920x1080']: raise ValueError('Invalid resolution')
directory=pathlib.Path('/home')/user/'.ssh'
directory.mkdir(mode=0o700,exist_ok=True)
(directory/'authorized_keys').write_text(key+'\n')
(directory/'authorized_keys').chmod(0o600)
subprocess.run(['chown','-R',f'{user}:{user}',str(directory)],check=True)
marker=pathlib.Path('/var/lib/veyrun-instance')
identity=hashlib.sha256(key.encode()).hexdigest()
if not marker.exists() or marker.read_text().strip()!=identity:
    for file in pathlib.Path('/etc/ssh').glob('ssh_host_*'): file.unlink()
    marker.write_text(identity+'\n')
subprocess.run(['ssh-keygen','-A'],check=True)
pathlib.Path('/etc/local-robot-resolution').write_text(resolution+'\n')
PY
umount /run/veyrun-seed
