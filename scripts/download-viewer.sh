#!/bin/bash
set -euo pipefail
dir=$1
if test -f "$dir/novnc/core/rfb.js"; then exit 0; fi
temp=$(mktemp -d "$dir/viewer.XXXXXX")
trap 'rm -rf "$temp"' EXIT
curl -fsSL --retry 2 --max-time 60 -o "$temp/novnc.tar.gz" https://codeload.github.com/novnc/noVNC/tar.gz/refs/tags/v1.6.0
tar -xzf "$temp/novnc.tar.gz" -C "$temp"
mkdir "$temp/novnc"
cp -R "$temp/noVNC-1.6.0/core" "$temp/noVNC-1.6.0/vendor" "$temp/noVNC-1.6.0/docs" "$temp/novnc/"
mv "$temp/novnc" "$dir/novnc"
