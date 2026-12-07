#!/bin/sh
# Run inside the logged-in Xfce session. Keep a display available when idle.
[ -n "${DISPLAY:-}" ] || exit 0
if command -v xfconf-query >/dev/null 2>&1; then
  xfconf-query -c xfce4-power-manager -p /xfce4-power-manager/dpms-enabled -n -t bool -s false >/dev/null 2>&1 || :
fi
if command -v xset >/dev/null 2>&1; then
  xset s off >/dev/null 2>&1 || :
  xset -dpms >/dev/null 2>&1 || :
fi
if [ -r /etc/local-robot-resolution ] && command -v xrandr >/dev/null 2>&1; then
  read -r mode </etc/local-robot-resolution || exit 0
  case "$mode" in
    1024x768|1280x800|1440x900|1600x900|1920x1080)
      out=$(xrandr | awk '$2=="connected" {print $1;exit}')
      [ -z "$out" ] || xrandr --output "$out" --mode "$mode"
      ;;
  esac
fi
