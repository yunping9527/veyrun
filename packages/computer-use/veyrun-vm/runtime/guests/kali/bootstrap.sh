#!/bin/bash
set -euo pipefail
exec >>/var/log/veyrun-kali-bootstrap.log 2>&1
media=$(blkid -L VEYRUN_KALI || true)
if [ -n "$media" ]; then
  install -d -m 0700 /run/veyrun-seed
  mountpoint -q /run/veyrun-seed || mount -o ro "$media" /run/veyrun-seed
  exec /bin/bash /run/veyrun-seed/setup.sh
fi
test -f /var/lib/veyrun-seed/instance.json
exec /bin/bash /var/lib/veyrun-seed/setup.sh
