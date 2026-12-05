# Windows 实验版

[中文](windows-preview.md) · [English](../en/windows-preview.md)

本版本面向 **Windows 11、Intel / AMD x64 电脑**，**未经真实 Windows 电脑测试**。自动检查在 GitHub 的 Windows 虚拟运行器上执行，不能证明所有显卡驱动、处理器、杀毒软件和 Windows 配置都兼容。此版本不支持 Windows ARM 电脑。

安装包内置 Windows x64 QEMU、固件、便携 SSH 客户端、OpenSSL、桌面运行环境，以及单独构建的 **amd64 Debian 13 和 Kali Linux** 镜像，不使用 Mac 版 ARM64 镜像进行跨架构模拟。现有 Mac 安装和虚拟磁盘独立保留。

## 下载与安装

从 [Windows 发行页](https://github.com/yunping9527/veyrun/releases/tag/v0.3.0-windows-preview.1)下载 [Windows 下载器](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-windows-preview.1/Veyrun-Windows-Experimental-Downloader.zip)。解压后双击 `Download-Veyrun-Windows.cmd`。它会下载分卷、校验并还原安装程序，再启动安装。已下载且校验正确的分卷会复用。下载需要联网，安装后的 Linux 初始化使用内置资源。

实验版安装程序尚未代码签名，Windows SmartScreen 可能提示警告，请先确认来自本项目的发行页面再决定是否运行。按当前用户安装，无需另装 QEMU、Node、OpenSSL 或 SSH。建议至少 **25 GiB 可用磁盘、8 GiB 内存**，推荐 16 GiB 内存。下载、解包、镜像和可写磁盘都会占用空间。

## 虚拟化加速

在电脑固件中开启硬件虚拟化，并在 Windows 可选功能中启用 **Windows 虚拟机监控程序平台（Windows Hypervisor Platform）**，然后重启。应用优先尝试 WHPX 加速；初始化失败时尝试 TCG 软件模拟，速度可能明显下降。CPU 特性、嵌套虚拟化和安全软件也可能影响运行。此硬件加速路径尚未在实体电脑验证。

首次启动会校验组件与镜像、创建工作台并启动 Debian。每台虚拟机独立生成 SSH 密钥和可写磁盘。Linux 中通过免密码 sudo 提供 root 终端能力，不需要 Windows 宿主机的管理员权限。截图、键鼠输入、应用检查、文件和浏览器操作沿用 Mac 版的系统接口。

## 模型配置

**首个 Windows 实验版请使用本地或远程模型提供的兼容 API。** 支持图片的模型可以接收桌面截图。Codex / Cursor 订阅适配目前依赖 macOS 进程隔离，在 Windows 实验版暂不可用，界面会显示不支持，不会显示已连接。Windows 订阅适配需要另行实现和验证。

## 数据与验证范围

安装后的工作台数据位于 `%APPDATA%\Veyrun\data`。升级、卸载会保留数据。不要删除正在被虚拟磁盘引用的基础镜像。Windows 退出应用时会请求正常关闭虚拟机，执行任务期间请保持应用运行。

自动发布检查覆盖运行环境校验、两套 x86 内核在 Windows 运行器启动、root 命令、中文字体、桌面截图、交互终端读写、浏览器页面与按钮、应用检查、HTTPS 代理访问及关机。安装包检查包括静默安装和启动已安装的桌面应用，不代表真实模型表现、全部第三方软件、长期无人值守运行和实体硬件加速均经过测试。

发行版会同时提供对应 Linux 与本机运行环境的源码包、组件版本、许可证及校验信息。项目自有代码仍为 PolyForm Noncommercial，第三方组件保留各自许可证。
