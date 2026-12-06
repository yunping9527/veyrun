# Veyrun

<p><img src="desktop/icon.png" width="64" alt="Veyrun"></p>

[![Tests](https://github.com/yunping9527/veyrun/actions/workflows/test.yml/badge.svg)](https://github.com/yunping9527/veyrun/actions/workflows/test.yml)

[简体中文](README.md) · [English](README.en.md)

**macOS v0.3.0 预览版 · Windows 实验版 · 源码公开，禁止商用** · [下载](https://github.com/yunping9527/veyrun/releases) · [测试范围](docs/zh-CN/validation.md) · [反馈问题](https://github.com/yunping9527/veyrun/issues)

**给 AI 一个任务，也给它一台真正可以操作的电脑。**

Veyrun 让 AI 在本地的定制 Linux 虚拟机里自主执行任务：操作软件、浏览网站、安装工具、运行命令，并把结果留在这台机器里。你可以实时查看桌面和执行状态，也可以接入自己已有的 Codex / Cursor 订阅工具。

提供 Web 和 **Apple Silicon Mac、macOS 26+** 桌面版，并提供 [Windows 11 x64 实验版](#windows-实验版)。工作台与虚拟机都运行在本机，无需部署远程应用服务器；模型可以使用本地模型、远程 API 或订阅工具，Windows 实验版目前仅支持 API。

## 四个核心能力

### 1. 自主执行任务，让 AI 自己推进工作

给出目标后，AI 持续观察环境、决定下一步并执行，根据结果继续推进。自主任务没有预设的总步数上限，配合上下文压缩、检查点、错误重试和无进展循环检测，支持需要多轮操作的持续任务，不需要你逐步下达操作指令。

你可以查看它的执行状态和操作结果。遇到登录、验证码等需要真人处理的事项时，它可以请求协助；检测到持续无进展时会停止。另有聊天任务，支持像日常 Agent 一样持续发送消息、补充要求，两种模式拥有相同的虚拟机操作能力。

### 2. 为 AI 定制完整的 Linux 操作环境

内置经过系统配置和控制组件定制的 **Debian 与 Kali Linux**。开机自动进入桌面，提供免密码 root 命令能力，无需用户逐台安装和配置系统。AI 拥有虚拟机内的系统操作能力，操作发生在独立虚拟机中。

- **看见桌面、操作图形软件**：获取实际前台画面，通过截图、键盘、鼠标和应用控件操作浏览器及桌面应用。
- **调用终端和系统能力**：执行命令、安装软件、读写文件、管理进程，将程序接口与桌面操作结合起来完成任务。
- **保留一台可持续使用的机器**：应用安装、工作文件和环境配置保存在独立磁盘中。用户可实时查看虚拟机桌面，必要时辅助操作。

这套定制基于标准 Linux 内核，重点是预配置系统、桌面控制接口与 AI 工具的集成。它为模型提供完整的操作通道；具体操作是否正确仍取决于模型与应用，详见[测试范围](docs/zh-CN/validation.md)。

### 3. 接入 Codex / Cursor 订阅工具，也支持 API 与本地模型

除了填写 API 地址和密钥，你还可以通过 **Codex CLI 或 Cursor CLI** 接入自己已授权的订阅账号，让订阅工具提供模型能力，由 Veyrun 调度虚拟机执行操作。无需为了接入这些工具另外填写模型 API Key；可用模型、额度与权限以对应工具和账号为准。

模型设置提供订阅工具检测、登录入口、连接状态和模型选择；在工具支持时可配置思考强度。订阅 CLI 需单独安装并授权，桌面端已登录不一定代表 CLI 已授权。你也可以使用本地 Ollama 或 OpenAI 兼容 API；确认支持图片输入时，默认向模型提供截图。

### 4. 安装一个桌面应用，整套环境自动准备

**不用自己安装虚拟机软件、安装 Linux、配置 SSH，也不用逐项安装运行依赖。** macOS 桌面离线包已包含 Node、QEMU、固件、OpenSSL，以及两套定制系统镜像。首次启动会自动校验组件、准备镜像、登记虚拟机并启动默认 Debian，应用内即可查看桌面、管理任务和操作文件。

使用 API 时，准备模型服务地址、API Key 和模型即可开始；使用本地服务时填写对应地址和模型；使用订阅工具时安装并授权 Codex / Cursor CLI。环境准备交给 Veyrun，用户只需选择自己的模型接入方式。

从选择模式、配置模型到开始任务，见[使用指南](docs/zh-CN/usage.md)。

## 产品演示

![Veyrun 中文工作台：AI 在虚拟机中浏览 Debian 网站](docs/assets/workspace-zh-CN.jpg)

![真实模型浏览器任务与界面演示](docs/assets/demo.gif)

演示使用独立的空白数据目录与全新虚拟机。GIF 由真实界面截图剪辑，省略等待时间；展示 Cursor Auto 实际打开 Debian 官网、截图和完成回复。截图中的会话与文件均为演示数据，不包含宿主桌面或个人账号。它展示一次任务，不能代表所有任务都能成功。

## 桌面版下载

**Apple Silicon · macOS 26+ · v0.3.0 预览版**

**[下载 macOS 安装包下载器](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-macos-preview.1/Veyrun-0.3.0-preview.1-macOS-Downloader.zip)** · [所有发行文件](https://github.com/yunping9527/veyrun/releases/tag/v0.3.0-macos-preview.1)

解压后运行 `Open-Veyrun-Installer.command`。下载器会下载全部分卷，校验并合并成完整 DMG，然后打开安装器。也可以在终端输入 `zsh `，把脚本拖入终端，再按回车运行。全程只使用 macOS 自带工具。

完整安装包约 3.1 GB，已内置两套系统和运行环境。模型需自行配置；首次打开可能需要在 macOS「隐私与安全性」手动允许。参阅[完整安装步骤](docs/zh-CN/installation.md)和[发行文件校验清单](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-macos-preview.1/SHA256SUMS)。

## 快速开始

桌面离线版内置固定版本的 Node、QEMU、固件、OpenSSL 和 Debian / Kali 镜像，无需 Homebrew 或额外安装运行依赖。首次打开会自动校验、准备两套系统并启动默认 Debian，随后配置模型即可使用。

使用上面的下载器获取并校验安装包，详细步骤见[安装文档](docs/zh-CN/installation.md)。离线包包含全部运行环境。

以下为 macOS 源码 Web 版安装方式，需要 QEMU、OpenSSL 和 Node.js 24+：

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

## Windows 实验版

**Windows 11 · Intel / AMD x64 · 未经真实 Windows 电脑测试**

[下载 Windows 实验版下载器](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-windows-preview.1/Veyrun-Windows-Experimental-Downloader.zip) · [所有 Windows 发行文件](https://github.com/yunping9527/veyrun/releases/tag/v0.3.0-windows-preview.1) · [安装、加速与已知限制](docs/zh-CN/windows-preview.md)

内置专门构建的 x86_64 Debian / Kali Linux 与 Windows 运行环境。解压发行页的 Windows 下载器，双击其中的 CMD，即可下载并校验安装包。启用 Windows 虚拟机监控程序平台可使用 WHPX 加速；不可用时尝试较慢的软件模拟。

此首版以在线 Windows 运行器的自动检查为发布门槛，尚无实体电脑验证。**当前通过 API 使用模型，Windows Codex / Cursor 订阅接入暂未支持。** 安装包未签名，建议至少 25 GiB 可用空间。macOS 新版下载入口见上方。

## macOS 桌面版

将 DMG 中的 **Veyrun.app** 拖入 Applications。桌面离线版自带 Node 运行时、QEMU 11.1.4、配套固件、OpenSSL 3.6.5 和两套版本匹配的 Linux 镜像，无需另装 Node.js、QEMU 或 OpenSSL，也不用手动导入镜像。已运行的 Web 服务会被复用，没有服务时由桌面版启动。

首次打开会显示准备进度，失败时可直接重试，已有磁盘和设置保留。后续启动复用已校验镜像，默认两台虚拟机已登记，可在设置中管理。模型 API 凭证或订阅授权由用户配置；订阅 CLI 当前仍是可选的单独安装工具。

菜单可打开浏览器、设置、数据目录和定制系统镜像安装器。关闭窗口后应用与任务继续运行；「退出 Veyrun」会停止桌面版启动的服务。复用的 Web 服务不受退出影响。

源码开发预览运行 `npm run desktop`。发行安装包由 [macOS 远程构建流程](https://github.com/yunping9527/veyrun/actions/workflows/macos-preview.yml) 生成并上传，无需从开发电脑传输大包。详见[打包说明](docs/zh-CN/releases.md)。

在「设置 → 通用 → 外观」选择浅色、深色或跟随系统，选择会保存并同步桌面窗口。当前采用 ad-hoc 签名，尚未经过 Apple Developer ID 签名和公证；首次打开可能需要在「系统设置 → 隐私与安全性」手动允许。

## 多语言和 H5

支持简体中文和英文。Web 默认跟随浏览器语言，桌面版默认跟随系统首选语言；其他语言回退为英文。在「设置 → 通用 → 语言」可手动选择或恢复跟随系统。用户输入、模型回答、会话名称和文件内容保留原文。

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

源码默认数据目录为项目 `.local/data/`。安装后的桌面版在 macOS 使用 `~/Library/Application Support/Veyrun/data/`，Windows 使用 `%APPDATA%\Veyrun\data`，升级应用不会替换数据。可用 `ROBOT_DATA_DIR` 指定目录。密钥、订阅登录、SQLite、运行磁盘和日志不能加入公开仓库。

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
