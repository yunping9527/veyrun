#!/bin/bash
set -euxo pipefail
exec >>/var/log/local-robot-bootstrap.log 2>&1
test ! -f /var/lib/local-robot-ready || exit 0
export DEBIAN_FRONTEND=noninteractive
install -d -m 0755 -o robot -g robot /home/robot/inbox /home/robot/output /home/robot/.config /home/robot/.config/autostart
apt-get -o Acquire::Retries=3 update
dpkg --configure -a
apt-get -o Acquire::Retries=3 install -y --no-install-recommends xserver-xorg xserver-xorg-input-libinput xserver-xorg-video-fbdev lightdm lightdm-gtk-greeter xfce4-session xfce4-panel xfdesktop4 xfwm4 xfce4-terminal xfce4-settings xfce4-appfinder thunar dbus-x11 dbus-user-session xdotool x11-xserver-utils xclip scrot chromium fonts-dejavu-core fonts-noto-cjk ca-certificates curl python3-pyatspi at-spi2-core
systemctl set-default graphical.target
systemctl restart lightdm
touch /var/lib/local-robot-ready
