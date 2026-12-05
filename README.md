# Veyrun

<p><img src="desktop/icon.png" width="64" alt="Veyrun"></p>

[![Tests](https://github.com/yunping9527/veyrun/actions/workflows/test.yml/badge.svg)](https://github.com/yunping9527/veyrun/actions/workflows/test.yml)

[简体中文](README.md) · [English](README.en.md)

**v0.2.0 预览版 · 源码公开，禁止商用** · [下载](https://github.com/yunping9527/veyrun/releases) · [测试范围](docs/zh-CN/validation.md) · [反馈问题](https://github.com/yunping9527/veyrun/issues)

Veyrun 是 macOS 26+ 的 Apple Silicon Mac 上的本地 AI 工作台，同时提供 Web 和 macOS 桌面版。AI 在独立 Debian 或 Kali Linux 虚拟机中使用桌面、浏览器、文件和 root 终端。模型可选本地 Ollama、OpenAI 兼容 API、Codex CLI 或 Cursor CLI。

服务只监听 `127.0.0.1`，无需远程应用服务器。聊天任务和自主任务拥有相同的系统操作能力。

## 产品演示

![Veyrun 中文工作台：AI 在虚拟机中浏览 Debian 网站](docs/assets/workspace-zh-CN.jpg)

![真实模型浏览器任务与界面演示](docs/assets/demo.gif)

演示使用独立的空白数据目录与全新虚拟机。GIF 由真实界面截图剪辑，省略等待时间；展示 Cursor Auto 实际打开 Debian 官网、截图和完成回复。截图中的会话与文件均为演示数据，不包含宿主桌面或个人账号。它展示一次任务，不能代表所有任务都能成功。

## 桌面版下载

**Apple Silicon · macOS 26+ · v0.2.0 预览版**

**[下载 macOS 安装包下载器](https://github.com/yunping9527/veyrun/releases/download/v0.2.0/Veyrun-0.2.0-macOS-Downloader.zip)** · [所有发行文件](https://github.com/yunping9527/veyrun/releases/tag/v0.2.0)

解压后运行 `Open-Veyrun-Installer.command`。下载器会下载全部分卷，校验并合并成完整 DMG，然后打开安装器。也可以在终端输入 `zsh `，把脚本拖入终端，再按回车运行。全程只使用 macOS 自带工具。

完整安装包约 3.1 GB，已内置两套系统和运行环境。模型需自行配置；首次打开可能需要在 macOS「隐私与安全性」手动允许。参阅[完整安装步骤](docs/zh-CN/installation.md)和[发行文件校验清单](https://github.com/yunping9527/veyrun/releases/download/v0.2.0/SHA256SUMS)。

## 快速开始

桌面离线版内置固定版本的 Node、QEMU、固件、OpenSSL 和 Debian / Kali 镜像，无需 Homebrew 或额外安装运行依赖。首次打开会自动校验、准备两套系统并启动默认 Debian，随后配置模型即可使用。

使用上面的下载器获取并校验安装包，详细步骤见[安装文档](docs/zh-CN/installation.md)。离线包包含全部运行环境。

以下为源码 Web 版安装方式，需要 QEMU、OpenSSL 和 Node.js 24+：

```sh
git clone https://github.com/yunping9527/veyrun.git
cd veyrun
brew install node qemu openssl
npm ci
./start-veyrun.command
```

浏览器访问 <http://127.0.0.1:4318>，也可运行 `npm start`。

1. 在「设置 → 虚拟机设置」启动现有机器，或点击「新建虚拟机」选择定制 Debian / Kali，总计最多 5 台。
2. 在「模型设置」配置 API 或订阅工具；检测到模型支持图片时默认开启截图输入。
3. 在会话顶部选择虚拟机后新建任务。首条消息发送后，虚拟机绑定固定。

源码不包含镜像和运行数据。发行镜像的安装方法见[安装说明](docs/zh-CN/installation.md)，也可以自行构建。额外实例只使用与当前版本匹配的定制镜像。

## macOS 桌面版

将 DMG 中的 **Veyrun.app** 拖入 Applications。桌面离线版自带 Node 运行时、QEMU 11.1.4、配套固件、OpenSSL 3.6.5 和两套版本匹配的 Linux 镜像，无需另装 Node.js、QEMU 或 OpenSSL，也不用手动导入镜像。已运行的 Web 服务会被复用，没有服务时由桌面版启动。

首次打开会显示准备进度，失败时可直接重试，已有磁盘和设置保留。后续启动复用已校验镜像，默认两台虚拟机已登记，可在设置中管理。模型 API 凭证或订阅授权由用户配置；订阅 CLI 当前仍是可选的单独安装工具。

菜单可打开浏览器、设置、数据目录和定制系统镜像安装器。关闭窗口后应用与任务继续运行；「退出 Veyrun」会停止桌面版启动的服务。复用的 Web 服务不受退出影响。

```sh
npm run desktop
npm run desktop:dist
```

产物在 `dist/desktop/`。本地构建为 ad-hoc 签名，尚未经过 Apple Developer ID 签名和公证；首次打开可能需要在「系统设置 → 隐私与安全性」手动允许。

## 多语言和 H5

支持简体中文和英文。Web 默认跟随浏览器语言，桌面版默认跟随 macOS 首选语言；其他语言回退为英文。在「设置 → 通用 → 语言」可手动选择或恢复跟随系统。用户输入、模型回答、会话名称和文件内容保留原文。

响应式网页适配手机、平板、安全区、触控和软键盘视口变化。H5 适配不会把本地服务开放到局域网或公网，服务仍默认仅允许本机访问。

## 主要功能

- **系统控制**：自动进入 Xfce，免密码 root 命令与交互终端、实际前台截图、键鼠、AT-SPI 应用控件、Chromium、文件读写、中文字体和宿主输入法输入。
- **任务模式**：聊天任务按轮限制步数，可持续发送消息；自主任务没有总步数上限，支持无进展循环检测、持久化等待和重试，遇到真人事项请求协助。
- **模型**：本地／远程 API、Codex / Cursor 订阅、Auto、具体模型、支持时的思考强度、图片检测、流式执行状态。
- **上下文**：检查点压缩、近期动作回执、历史检索、上下文溢出重试和未知结果核对。
- **会话管理**：搜索、分组、重命名、归档、多选和批量操作；归档内容在设置中管理。
- **独立实例**：独立磁盘、密钥和配置；每台同时运行一个会话，不同机器可分别运行，受宿主内存约束。
- **文件**：浏览整个虚拟机文件系统；每个上传／下载文件不超过 100 MB。Debian 产物目录 `/home/robot/output`，Kali 为 `/home/veyrun/output`。

## 数据和发布

源码默认数据目录为项目 `.local/data/`，安装后的桌面版默认为 `~/Library/Application Support/Veyrun/data/`，升级应用不会替换数据。可用 `ROBOT_DATA_DIR` 指定目录。密钥、订阅登录、SQLite、运行磁盘和日志不能加入公开仓库。

成品镜像已经压缩为 QCOW2，不必让用户手动解压。镜像打包脚本分卷并生成 SHA-256 清单，安装器负责校验和拼接。源码、桌面离线安装包、系统镜像分别发布。离线安装包自身包含镜像，体积约 3.1 GB；源码用户仍可单独下载镜像。大于 2 GiB 的离线 DMG 在 GitHub Releases 中分卷提供，并附校验恢复脚本。

```sh
npm run images:package
npm run images:install -- /path/to/veyrun-images.json
npm run release:source
npm test
```

参阅[安装说明](docs/zh-CN/installation.md)、[发布说明](docs/zh-CN/releases.md)和[开发说明](docs/zh-CN/development.md)。

已实测系统接口、两种新实例启动和重启、中文输入、真实模型桌面与浏览器任务。软件操作正确性还取决于模型和应用，不保证所有应用或多年运行无故障。保持唤醒不会阻止合盖、掉电或主动关机。

Veyrun 自有代码采用 [PolyForm Noncommercial 1.0.0](LICENSE)，禁止商用，允许符合许可证条件的非商业使用、学习和修改。它属于源码公开项目，不是允许商用的 OSI 开源许可证。第三方软件继续遵循各自许可证，详见 [THIRD_PARTY.md](THIRD_PARTY.md)。
