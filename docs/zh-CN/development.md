# 开发说明

[中文](development.md) · [English](../en/development.md) · [返回首页](../../README.md)

## 项目结构

| 路径 | 职责 |
| --- | --- |
| `server.mjs` | 仅本机 HTTP、事件流、桌面 WebSocket 和 API |
| `lib/` | 任务、上下文、模型、虚拟机与镜像安装逻辑 |
| `web/` | 无框架网页、响应式样式、语言目录 |
| `desktop/` | Electron 主进程与应用图标 |
| `guests/` | Debian / Kali 的桌面控制与初始化组件 |
| `scripts/` | 构建、安装、验证和发行脚本 |
| `test/` | 应保留的自动回归测试 |
| `.local/` | 不发布的运行数据、镜像、临时验收材料 |

## 开发与验证

```sh
npm ci
npm test
npm start
npm run desktop
```

不要同时在 4318 端口启动多个服务。可用 `ROBOT_PORT` 选择其他本机端口，并用独立的 `ROBOT_DATA_DIR` 做隔离测试。自动测试不依赖现有用户账号；真实 VM 和模型验收会消耗资源，应使用独立机器与数据。

`/api/health` 提供应用标识、协议版本和数据路径，桌面版据此复用本地服务。退出桌面版只终止自己创建的后端。

Electron 使用 sandbox、contextIsolation，关闭 renderer 的 Node 能力；Web 和桌面共享相同 API。调用 guest 的 Python / shell 文件使用真实文件路径，所以构建当前关闭 ASAR；安装包只包含允许列表中的应用文件与运行依赖。

## 添加翻译

UI 文案使用 `web/i18n.js` 的 `t()`，英文译文位于 `web/locales/en.js`。静态 HTML 使用显式 `data-i18n` 及属性标记，模板内容也会翻译。动态状态在创建时翻译，不对 DOM 做全局文本替换，避免改变用户消息、模型回答与文件名。

语言设置保存在当前浏览器 / 桌面存储，支持 `auto`、`zh-CN` 和 `en`。桌面系统语言通过启动 URL 传入；Web 使用浏览器语言。新增文案后执行 `npm test` 检查目录覆盖与占位符。

修改布局后检查中文和英文在 320、390、768 和桌面宽度下的设置、下拉框、输入区和虚拟机画面。软键盘高度用 Visual Viewport 更新，不固定假设可见高度。

## 清理原则

保留 `test/`。可删除无用测试数据库、构建临时盘、截图和日志，但必须先检查进程占用、QCOW2 backing chain 和现有会话引用。不能仅按文件名带有 test 或 old 就删除。不要删除正在使用的 VM、基础镜像和密钥。

发布完成并校验远端文件大小与 SHA-256 后，可以清理打包展开目录、下载分卷副本及独立的演示数据。`dist/images/` 和 `dist/runtime/` 用于再次离线构建；`.local/data/` 保存实际会话、授权与虚拟机，不属于构建缓存。云端 Windows 构建直接使用 Actions 产物，不需要在本机额外保留 Windows 镜像副本。

## 离线桌面构建

`npm run desktop:dist` 先按 `desktop/runtime-lock.json` 打包固定运行组件，再打包镜像资源与 Electron。需要先准备当前 guest profile 的 `dist/images/`。开发环境升级运行依赖时，显式执行 `node scripts/package-runtime.mjs --update-lock`，完整验证后才能提交新 lock；安装用户无需 Homebrew。原始动态库、构建回执、SBOM 与许可证在打包的 `runtime/licenses/` 中。

`lib/desktop-setup.mjs` 管理初始化、校验和新数据默认配置。`desktop/setup.html` 仅显示本地准备状态；没有向网页暴露 Node 能力。不要用初始化覆盖既有用户设置。
