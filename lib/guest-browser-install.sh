#!/bin/sh
set -eu
source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
if [ "${1:-}" = --target ]; then
  home=/target/home/veyrun
  owner=$(awk -F: '$1=="veyrun" {print $3 ":" $4}' /target/etc/passwd)
  test -n "$owner"
else
  home=$HOME
fi
bridge=$home/.local/lib/veyrun-browser.py
autostart=$home/.config/autostart/veyrun-browser.desktop
display=$home/.local/lib/veyrun-display.sh
display_autostart=$home/.config/autostart/veyrun-display.desktop
mkdir -p "$home/.local/lib" "$home/.config/autostart"
cp "$source_dir/browser.py" "$bridge"
chmod 644 "$bridge"
install -m 700 "$source_dir/display.sh" "$display"
cat >"$display_autostart" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Veyrun virtual display
Exec=/bin/sh -c "exec ~/.local/lib/veyrun-display.sh"
Terminal=false
DESKTOP
cat >"$autostart" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Veyrun Firefox connection
Exec=/bin/sh -c "exec /usr/bin/python3 ~/.local/lib/veyrun-browser.py"
Terminal=false
DESKTOP
if [ -n "${owner:-}" ]; then
  chown "$owner" "$home/.local" "$home/.local/lib" "$home/.config" "$home/.config/autostart" "$bridge" "$autostart" "$display" "$display_autostart"
else
  "$display"
  nohup /usr/bin/python3 "$bridge" </dev/null >"$home/.local/lib/veyrun-browser.log" 2>&1 &
fi
