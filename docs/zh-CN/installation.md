# 安装 Veyrun

[中文](installation.md) · [English](../en/installation.md) · [返回首页](../../README.md)

## 桌面离线版（推荐）

当前离线版支持 macOS 26 或更新版本的 Apple Silicon Mac，虚拟机为 ARM64。Node 运行时、固定版本 QEMU 11.1.4、配套固件、OpenSSL 3.6.5、运行动态库及 Debian / Kali 定制镜像全部内置。

从 [v0.3.0 下载页](https://github.com/yunping9527/veyrun/releases/tag/v0.3.0-macos-preview.1) 下载 `Veyrun-0.3.0-preview.1-macOS-Downloader.zip`，解压并运行 `Open-Veyrun-Installer.command`。脚本自动下载所需分卷、校验并恢复完整 DMG。也可在终端进入脚本所在目录运行 `zsh Open-Veyrun-Installer.command`。已有正确分卷会被复用，损坏分卷会重新下载，内容不同的既有 DMG 不会被覆盖。下载需要联网；恢复完成后的环境初始化可离线运行。

1. 打开 `Veyrun-版本-arm64-offline.dmg`，将 Veyrun.app 拖到 Applications。
2. 启动应用。首次打开会显示准备进度，自动校验组件、安装两套定制镜像、登记默认虚拟机并启动 Debian。
3. 配置模型 API，或选择订阅工具完成授权，即可开始使用。Kali 可从虚拟机设置一键启动。

不需要安装 Homebrew、Node、QEMU、OpenSSL，也不需要下载或手动导入镜像。订阅 CLI 是可选的模型接入方式，仍需自行安装及登录；直接使用 API 不需要 CLI。运行环境初始化无需联网，模型调用和网站访问按用户配置联网。

初次准备约需复制 2.79 GiB 镜像，请至少保留 16 GiB 可用空间；更多 VM、应用和任务文件会继续占用磁盘。后续启动复用已验证模板。准备被中断可重试，内容不同的既有镜像不会被覆盖，已有磁盘和设置保留。

当前安装包由远程 CI 构建，使用 ad-hoc 签名，未经过 Apple Developer ID 签名和公证。macOS 可能阻止来自互联网的安装包；可信来源的本地测试版本可按系统提示在「隐私与安全性」中允许打开。正式发行应完成 Developer ID 签名和公证。

关闭窗口后应用及任务仍在运行；菜单「退出 Veyrun」停止桌面版自己启动的服务。复用的 Web 服务不会被停止。菜单「显示 → 在浏览器中打开」可进入同一个工作台。已有 Web 服务时桌面版复用该服务与数据目录，不改变它的运行环境；要验证离线版的独立运行环境，请先退出 Web 服务。

## 源码 Web 版

源码 Web 版需要宿主安装 Node.js 24+、QEMU 和 OpenSSL。在项目目录执行：

```sh
brew install node qemu openssl
```

```sh
npm ci
npm run images:install -- /下载目录/veyrun-images.json
./start-veyrun.command
```

浏览器访问 <http://127.0.0.1:4318>。也可以用 `npm start` 前台启动；不要在同一个端口重复启动。源代码开发桌面版可运行 `npm run desktop`。

## 数据与磁盘

- 源码运行默认在项目 `.local/data/` 保存数据。
- 安装后的桌面版默认在 `~/Library/Application Support/Veyrun/data/` 保存数据，升级应用不会替换它。
- 桌面版复用现有服务时，会使用该服务的数据目录；可在菜单打开实际数据目录。
- 可通过 `ROBOT_DATA_DIR` 覆盖数据位置；其他进程启动时也需使用同一设置。

两个镜像下载约 2.79 GiB。安装会生成临时文件；还需为每台机器的独立磁盘、任务文件和日志预留空间。虚拟磁盘按实际写入增长，设置的虚拟容量不等于立即占用的宿主空间。不要删除正在使用的基础镜像，已有磁盘可能通过 QCOW2 backing chain 依赖它。

镜像缺少分包、校验失败或与应用版本不符时，安装器会停止。请重新下载同一版本的完整文件，再次安装。它不会覆盖内容不同的既有镜像。

## 语言与手机布局

Web 跟随浏览器首选语言，桌面版跟随 macOS 语言。支持中文和英文，其他语言回退英文。在「设置 → 通用 → 语言」可手动切换。

H5 为同一网页的响应式布局，支持手机、平板和触控。服务默认仅监听本机 `127.0.0.1`；手机访问需要另外设计安全连接，不会因布局适配自动开放网络。

## 自行构建镜像

镜像构建会下载官方系统包并运行隔离的构建虚拟机，耗时和空间高于安装成品。使用项目 profile 构建：

```sh
node scripts/build-debian-image.mjs
node scripts/build-kali-image.mjs
```

不要在已有用户磁盘上执行镜像封装或清理。相关脚本会拒绝覆盖相同版本的既有基础镜像。
