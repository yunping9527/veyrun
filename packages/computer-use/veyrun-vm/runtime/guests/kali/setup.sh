#!/bin/bash
set -euo pipefail
[ "$(id -u)" = 0 ]
source_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
exec >>/var/log/veyrun-kali-bootstrap.log 2>&1
export DEBIAN_FRONTEND=noninteractive
export http_proxy=http://10.0.2.100:3128 https_proxy=http://10.0.2.100:3128
export HTTP_PROXY=$http_proxy HTTPS_PROXY=$https_proxy no_proxy=localhost,127.0.0.1
install -d -m 0700 /var/lib/veyrun-seed
if [ "$source_dir" != /var/lib/veyrun-seed ]; then
  for file in setup.sh bootstrap.sh bootstrap.service profile-install.sh instance.json; do
    install -m 0600 "$source_dir/$file" "/var/lib/veyrun-seed/$file"
  done
fi
source_dir=/var/lib/veyrun-seed
if ! grep -RqsE '^[[:space:]]*deb .*https?://|^[[:space:]]*URIs:.*https?://' /etc/apt/sources.list /etc/apt/sources.list.d; then
  printf '%s\n' 'deb [signed-by=/usr/share/keyrings/kali-archive-keyring.gpg] https://kali.download/kali kali-rolling main contrib non-free non-free-firmware' >/etc/apt/sources.list.d/veyrun-kali.list
fi
if [ ! -x /usr/sbin/sshd ]; then
  apt-get update
  apt-get install -y --no-install-recommends openssh-server
fi
id veyrun >/dev/null 2>&1 || useradd --create-home --shell /bin/bash --groups sudo,audio,video veyrun
usermod -aG sudo,audio,video veyrun
install -d -m 0755 -o veyrun -g veyrun /home/veyrun/inbox /home/veyrun/output /home/veyrun/.config
install -d -m 0700 -o veyrun -g veyrun /home/veyrun/.ssh
python3 - "$source_dir/instance.json" <<'PY'
import hashlib,json,pathlib,re,subprocess,sys
s=json.loads(pathlib.Path(sys.argv[1]).read_text())
key=s['publicKey'].strip()
if not re.fullmatch(r'ssh-ed25519 [A-Za-z0-9+/=]+(?: [^\r\n]*)?',key):raise ValueError('Invalid instance key')
pathlib.Path('/home/veyrun/.ssh/authorized_keys').write_text(key+'\n')
instance=hashlib.sha256(key.encode()).hexdigest()
marker=pathlib.Path('/var/lib/veyrun-instance')
if not marker.exists() or marker.read_text().strip()!=instance:
    password=s.get('passwordHash','')
    if not re.fullmatch(r'\$6\$[./A-Za-z0-9$]+',password):raise ValueError('Invalid local password hash')
    subprocess.run(['usermod','-p',password,'veyrun'],check=True)
    for p in pathlib.Path('/etc/ssh').glob('ssh_host_*'):p.unlink()
    subprocess.run(['ssh-keygen','-A'],check=True)
    marker.write_text(instance+'\n')
resolution=s.get('resolution','1280x800')
if resolution not in ['1024x768','1280x800','1440x900','1600x900','1920x1080']:raise ValueError('Invalid resolution')
pathlib.Path('/etc/local-robot-resolution').write_text(resolution+'\n')
PY
chown veyrun:veyrun /home/veyrun/.ssh/authorized_keys
chmod 0600 /home/veyrun/.ssh/authorized_keys
printf '%s\n' 'veyrun ALL=(ALL) NOPASSWD:ALL' >/etc/sudoers.d/90-veyrun
chmod 0440 /etc/sudoers.d/90-veyrun
install -d -m 0755 /etc/ssh/sshd_config.d /etc/apt/apt.conf.d /etc/chromium/policies/managed
cat >/etc/ssh/sshd_config.d/00-veyrun.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
CONF
cat >/etc/apt/apt.conf.d/81local-robot <<'CONF'
Acquire::http::Proxy "http://10.0.2.100:3128";
Acquire::https::Proxy "http://10.0.2.100:3128";
Acquire::Retries "3";
Acquire::Languages "none";
Acquire::IndexTargets::deb::Contents-deb::DefaultEnabled "false";
CONF
cat >/etc/chromium/policies/managed/local-robot.json <<'CONF'
{"ProxyMode":"fixed_servers","ProxyServer":"http://10.0.2.100:3128","ProxyBypassList":"localhost;127.0.0.1"}
CONF
# Restricted user-mode networking: HTTP(S) egress works only through the host
# proxy. Export it for every login shell so guest commands reach the network
# instead of diagnosing unreachable gateways and external DNS.
cat >/etc/profile.d/91-veyrun-proxy.sh <<'PROXY'
export http_proxy=http://10.0.2.100:3128
export https_proxy=$http_proxy
export HTTP_PROXY=$http_proxy
export HTTPS_PROXY=$http_proxy
export no_proxy=localhost,127.0.0.1
export NO_PROXY=$no_proxy
PROXY
chmod 0644 /etc/profile.d/91-veyrun-proxy.sh

# Keep direct guest networking off the host and its private ranges. The rules
# scope to eth0, so in-guest bridges and loopback keep working; with restricted
# networking QEMU never routes these destinations, so the guard is inert there.
cat >/usr/local/sbin/veyrun-egress-guard.sh <<'GUARD'
#!/bin/bash
set -eu
IPT=/usr/sbin/iptables
$IPT -N VEYRUN_EGRESS 2>/dev/null || true
$IPT -F VEYRUN_EGRESS
$IPT -A VEYRUN_EGRESS -o eth0 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
$IPT -A VEYRUN_EGRESS -o eth0 -d 10.0.2.100 -j ACCEPT
$IPT -A VEYRUN_EGRESS -o eth0 -d 10.0.2.3 -j ACCEPT
$IPT -A VEYRUN_EGRESS -o eth0 -d 10.0.2.0/24 -j DROP
$IPT -A VEYRUN_EGRESS -o eth0 -d 10.0.0.0/8 -j DROP
$IPT -A VEYRUN_EGRESS -o eth0 -d 172.16.0.0/12 -j DROP
$IPT -A VEYRUN_EGRESS -o eth0 -d 192.168.0.0/16 -j DROP
$IPT -A VEYRUN_EGRESS -o eth0 -d 169.254.0.0/16 -j DROP
$IPT -C OUTPUT -j VEYRUN_EGRESS 2>/dev/null || $IPT -I OUTPUT 1 -j VEYRUN_EGRESS
GUARD
chmod 0755 /usr/local/sbin/veyrun-egress-guard.sh
cat >/etc/systemd/system/veyrun-egress-guard.service <<'UNIT'
[Unit]
Description=Veyrun guest egress guard
After=network-online.target
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/veyrun-egress-guard.sh
RemainAfterExit=yes
[Install]
WantedBy=multi-user.target
UNIT
/bin/sh "$source_dir/profile-install.sh"
rm -f /home/veyrun/.config/autostart/veyrun-browser.desktop /home/veyrun/.config/autostart/veyrun-display.desktop
install -m 0755 "$source_dir/bootstrap.sh" /usr/local/sbin/veyrun-kali-bootstrap
install -m 0644 "$source_dir/bootstrap.service" /etc/systemd/system/veyrun-kali-bootstrap.service
systemctl enable ssh.service veyrun-kali-bootstrap.service
systemctl disable ssh.socket 2>/dev/null || true
if [ "${1:-}" = --install ]; then exit 0; fi
systemctl daemon-reload
systemctl restart --no-block ssh.service
packages=(openssh-server sudo xdotool xclip scrot chromium curl ca-certificates python3-pyatspi at-spi2-core dbus-x11 dbus-user-session fonts-noto-cjk mousepad python3-tk)
missing=()
for package in "${packages[@]}"; do
  [ "$(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null || true)" = installed ] || missing+=("$package")
done
if [ "${#missing[@]}" != 0 ]; then
  apt-get update
  dpkg --configure -a
  apt-get install -y --no-install-recommends "${missing[@]}"
fi
systemctl set-default graphical.target
touch /var/lib/local-robot-ready
runuser -u veyrun -- env DISPLAY=:0 XAUTHORITY=/home/veyrun/.Xauthority /usr/local/bin/local-robot-display || true
printf 'VEYRUN_KALI_CONTROL_READY\n'
