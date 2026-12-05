#!/bin/sh
# Called inside the guest through its existing authenticated SSH connection.
set -eu
[ "$(id -u)" = 0 ] || exit 1
export HOME=/root TERM=xterm-256color
export DISPLAY=:0 XAUTHORITY=/home/robot/.Xauthority
export http_proxy=http://10.0.2.100:3128 https_proxy=http://10.0.2.100:3128
export HTTP_PROXY=$http_proxy HTTPS_PROXY=$https_proxy no_proxy=localhost,127.0.0.1 NO_PROXY=localhost,127.0.0.1
export PS1='veyrun-root:\w# '
cd /home/robot
stty rows 30 cols 100
printf '__VEYRUN_TERMINAL_READY__\n'
exec /bin/bash --noprofile --norc -i
