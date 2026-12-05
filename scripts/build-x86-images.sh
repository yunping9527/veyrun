#!/bin/bash
# Run only on a disposable Linux CI builder; never opens any user VM disk.
set -euo pipefail
kind=${1:?debian or kali}
case "$kind" in debian|kali) ;; *) exit 2;; esac
project=$(pwd)
work="$project/.local/x86-build-$kind"
mkdir -p "$work" "$project/dist/x86-images/$kind" "$project/dist/x86-sources/$kind"
raw="$work/system.raw"
rootfs="$work/rootfs"
test ! -e "$raw"
truncate -s 24G "$raw"
parted -s "$raw" mklabel msdos mkpart primary ext4 1MiB 100% set 1 boot on
loop=$(sudo losetup --find --show --partscan "$raw")
cleanup(){
  for mount in dev/pts dev proc sys ''; do sudo umount -R "$rootfs${mount:+/$mount}" 2>/dev/null || true; done
  sudo losetup -d "$loop" 2>/dev/null || true
}
trap cleanup EXIT
sudo mkfs.ext4 -q -F -L VEYRUN_SYSTEM "${loop}p1"
mkdir -p "$rootfs"
sudo mount "${loop}p1" "$rootfs"
suite=trixie
mirror=https://deb.debian.org/debian
components=main
if [ "$kind" = kali ]; then
  suite=kali-rolling
  mirror=https://kali.download/kali
  components=main,contrib,non-free,non-free-firmware
  curl --fail --location --retry 3 https://archive.kali.org/archive-key.asc -o "$work/kali-key.asc"
  printf '%s  %s\n' bbaef4b375fdae6d361d648355c9a003b081d421a40f39440f296cbd458071b1 "$work/kali-key.asc" | sha256sum -c
  gpg --batch --yes --dearmor --output "$work/kali-key.gpg" "$work/kali-key.asc"
  sudo debootstrap --arch=amd64 --variant=minbase --components="$components" --keyring="$work/kali-key.gpg" "$suite" "$rootfs" "$mirror" /usr/share/debootstrap/scripts/sid
  sudo install -m 0644 "$work/kali-key.gpg" "$rootfs/usr/share/keyrings/veyrun-kali.gpg"
  signed='[signed-by=/usr/share/keyrings/veyrun-kali.gpg]'
else
  sudo debootstrap --arch=amd64 --variant=minbase "$suite" "$rootfs" "$mirror"
  signed='[signed-by=/usr/share/keyrings/debian-archive-keyring.gpg]'
fi
printf 'deb %s %s %s %s\ndeb-src %s %s %s %s\n' "$signed" "$mirror" "$suite" "${components//,/ }" "$signed" "$mirror" "$suite" "${components//,/ }" | sudo tee "$rootfs/etc/apt/sources.list" >/dev/null
sudo cp /etc/resolv.conf "$rootfs/etc/resolv.conf"
sudo mount --bind /dev "$rootfs/dev"
sudo mount --bind /dev/pts "$rootfs/dev/pts"
sudo mount -t proc proc "$rootfs/proc"
sudo mount -t sysfs sysfs "$rootfs/sys"
printf '#!/bin/sh\nexit 101\n' | sudo tee "$rootfs/usr/sbin/policy-rc.d" >/dev/null
sudo chmod +x "$rootfs/usr/sbin/policy-rc.d"
sudo chroot "$rootfs" /usr/bin/env DEBIAN_FRONTEND=noninteractive /bin/bash -euxs <<'CHROOT'
apt-get -o Acquire::Retries=4 update
apt-get -o Acquire::Retries=4 install -y --no-install-recommends linux-image-amd64 systemd-sysv udev dbus sudo openssh-server locales ca-certificates curl python3 iproute2 util-linux xserver-xorg xserver-xorg-input-libinput xserver-xorg-video-fbdev lightdm lightdm-gtk-greeter xfce4-session xfce4-panel xfdesktop4 xfwm4 xfce4-terminal xfce4-settings xfce4-appfinder thunar dbus-x11 dbus-user-session xdotool x11-xserver-utils xclip scrot chromium fonts-dejavu-core fonts-noto-cjk python3-pyatspi at-spi2-core mousepad python3-tk
sed -i 's/^# en_US.UTF-8 UTF-8/en_US.UTF-8 UTF-8/; s/^# zh_CN.UTF-8 UTF-8/zh_CN.UTF-8 UTF-8/' /etc/locale.gen
locale-gen
printf 'LANG=en_US.UTF-8\n' >/etc/default/locale
if command -v dracut >/dev/null; then
  mkdir -p /etc/dracut.conf.d
  printf 'add_drivers+=" virtio_blk virtio_pci virtio_net virtio_gpu "\nhostonly="no"\n' >/etc/dracut.conf.d/veyrun.conf
  dracut --regenerate-all --force --no-hostonly
else
  printf 'virtio_blk\nvirtio_pci\nvirtio_net\nvirtio_gpu\n' >>/etc/initramfs-tools/modules
  update-initramfs -u -k all
fi
CHROOT
sudo env PATH="$PATH" node scripts/stage-x86-guest.mjs "$rootfs" "$kind"
sudo chroot "$rootfs" /bin/bash -euxs <<'CHROOT'
user=$(test "$(cat /etc/veyrun-system)" = kali && echo veyrun || echo robot)
useradd --create-home --shell /bin/bash --groups sudo,audio,video "$user"
# A key is injected on first boot; passwords and root SSH login stay disabled.
usermod -p '*' "$user"
install -d -m 0755 -o "$user" -g "$user" "/home/$user/inbox" "/home/$user/output" "/home/$user/.config"
printf '%s ALL=(ALL) NOPASSWD:ALL\n' "$user" >"/etc/sudoers.d/90-veyrun"
chmod 0440 /etc/sudoers.d/90-veyrun
systemctl enable ssh.service lightdm.service veyrun-initialize.service systemd-networkd.service
systemctl disable ssh.socket || true
systemctl set-default graphical.target
touch /var/lib/local-robot-ready
CHROOT
sudo grub-install --target=i386-pc --boot-directory="$rootfs/boot" --modules='part_msdos ext2' --no-floppy "$loop"
uuid=$(sudo blkid -s UUID -o value "${loop}p1")
printf 'UUID=%s / ext4 defaults 0 1\n' "$uuid" | sudo tee "$rootfs/etc/fstab" >/dev/null
sudo mkdir -p "$rootfs/boot/grub"
printf 'set timeout=0\nset default=0\nmenuentry Veyrun {\n search --no-floppy --fs-uuid --set=root %s\n linux /vmlinuz root=UUID=%s rw console=tty0 console=ttyS0,115200n8\n initrd /initrd.img\n}\n' "$uuid" "$uuid" | sudo tee "$rootfs/boot/grub/grub.cfg" >/dev/null
# Mirror matching source packages before offering a binary download.
sudo mkdir -p "$rootfs/var/lib/veyrun-source-mirror"
sudo cp scripts/mirror-x86-sources.py "$rootfs/tmp/mirror-sources.py"
sudo chroot "$rootfs" python3 /tmp/mirror-sources.py
sudo tar -C "$rootfs/var/lib/veyrun-source-mirror" -cf - . | gzip -1 >"$project/dist/x86-sources/$kind/veyrun-$kind-amd64-corresponding-source.tar.gz"
sudo cp "$rootfs/usr/share/veyrun/package-index.json" "$project/dist/x86-sources/$kind/"
sudo chroot "$rootfs" /bin/bash -euxs <<'CHROOT'
rm -rf /var/lib/veyrun-source-mirror /tmp/mirror-sources.py
printf 'Acquire::http::Proxy "http://10.0.2.100:3128";\nAcquire::https::Proxy "http://10.0.2.100:3128";\n' >/etc/apt/apt.conf.d/81local-robot
apt-get clean
find /var/lib/apt/lists -type f -delete
rm -f /usr/sbin/policy-rc.d /etc/ssh/ssh_host_*
: >/etc/machine-id
rm -f /var/lib/dbus/machine-id
ln -s /etc/machine-id /var/lib/dbus/machine-id
find /var/log -type f -exec truncate -s 0 {} +
rm -f /root/.bash_history
printf 'veyrun\n' >/etc/hostname
printf '127.0.0.1 localhost\n127.0.1.1 veyrun\n' >/etc/hosts
printf 'nameserver 10.0.2.3\n' >/etc/resolv.conf
CHROOT
sync
for mount in dev/pts dev proc sys ''; do sudo umount -R "$rootfs${mount:+/$mount}" 2>/dev/null || true; done
sudo e2fsck -fy "${loop}p1" || test "$?" -eq 1
sudo zerofree "${loop}p1"
sudo losetup -d "$loop"
trap - EXIT
node scripts/seal-x86-image.mjs "$raw" "$kind"
