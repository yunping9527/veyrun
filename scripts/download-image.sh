#!/bin/bash
set -euo pipefail
umask 077
dir=$1
name=debian-13-generic-arm64.qcow2
base=https://cloud.debian.org/images/cloud/trixie/latest
cd "$dir"
if test -s "$name"; then exit 0; fi
trap 'rm -f "$name.partial"' EXIT
digest=$(curl -fsSL --retry 2 --max-time 45 "$base/SHA512SUMS" | awk -v n="$name" '$2 == n {print $1}')
[[ $digest =~ ^[a-f0-9]{128}$ ]]
curl -fSL --retry 3 --connect-timeout 15 --max-time 1200 -o "$name.partial" "$base/$name"
printf '%s  %s\n' "$digest" "$name.partial" | shasum -a 512 -c -
mv "$name.partial" "$name"
