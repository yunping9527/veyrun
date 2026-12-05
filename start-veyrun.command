#!/bin/bash
set -euo pipefail
umask 077
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
cd "$(dirname "$0")"
project_dir=$(pwd -P)
data_dir=${ROBOT_DATA_DIR:-"$project_dir/.local/data"}
port=${ROBOT_PORT:-4318}
url="http://127.0.0.1:$port"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)'; then
  echo '需要 Node.js 24 或更高版本。已安装 Homebrew 时可执行：brew install node'
  exit 1
fi
if [ ! -x "${ROBOT_QEMU_DIR:-/opt/homebrew}/bin/qemu-system-aarch64" ]; then
  echo '缺少 QEMU。请先执行：brew install qemu'
  exit 1
fi
mkdir -p "$data_dir"
chmod 700 "$data_dir"
data_dir=$(cd "$data_dir" && pwd -P)
domain="gui/$(id -u)"
label=$(node scripts/launch-agent.mjs label "$data_dir")
signature=$(/usr/bin/shasum -a 256 server.mjs package.json package-lock.json lib/*.mjs lib/*.py lib/*.sh lib/fixtures/*.jpg scripts/*.sh scripts/*.mjs guests/debian/* guests/kali/* | /usr/bin/shasum -a 256 | awk '{print $1}')
if [ "${ROBOT_RELOAD:-0}" != 1 ] && [ "$(cat "$data_dir/backend.version" 2>/dev/null || true)" = "$signature" ] && launchctl print "$domain/$label" >/dev/null 2>&1 && curl --noproxy '*' -fsS --max-time 2 "$url/api/state" >/dev/null 2>&1; then
  if [ "${ROBOT_NO_OPEN:-0}" != 1 ]; then open "$url"; fi
  echo "本地工作台：$url"
  exit 0
fi
if ! launchctl print "$domain/$label" >/dev/null 2>&1 && /usr/sbin/lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "端口 $port 已被占用。请关闭旧实例，或设置 ROBOT_PORT 使用其他端口。"
  exit 1
fi
if [ ! -d node_modules/ws ] || [ ! -d node_modules/playwright-core ]; then npm ci --no-fund --no-audit; fi
if [ ! -f node_modules/@novnc/novnc/core/rfb.js ]; then scripts/download-viewer.sh "$data_dir"; fi
plist=$(ROBOT_NODE_PATH=$(command -v node) node scripts/launch-agent.mjs generate "$data_dir" "$project_dir" "$port")
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl bootout "$domain/$label"
fi
for attempt in 1 2 3 4 5; do
  if launchctl bootstrap "$domain" "$plist" 2>"$data_dir/launch-error.log"; then break; fi
  if [ "$attempt" = 5 ]; then cat "$data_dir/launch-error.log"; exit 1; fi
  sleep .6
done
for _ in {1..60}; do
  if curl --noproxy '*' -fsS --max-time 1 "$url/api/state" >/dev/null 2>&1; then
    printf '%s\n' "$signature" > "$data_dir/backend.version"
    if [ "${ROBOT_NO_OPEN:-0}" != 1 ]; then open "$url"; fi
    echo "本地工作台：$url"
    exit 0
  fi
  sleep .25
done
echo "无法连接本地控制台。日志：$data_dir/server.log"
echo '如果 macOS 拒绝后台访问下载目录，请将项目移到有权限读写的位置后再启动。'
tail -n 10 "$data_dir/server.log" 2>/dev/null || true
exit 1
