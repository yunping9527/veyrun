## Windows x64 experimental preview / Windows x64 实验版

**This build has NOT been tested on a physical Windows PC. / 此版本未经真实 Windows 电脑测试。**

Targets Windows 11 x64 (Intel / AMD), with native Windows runtime and separate amd64 Debian 13 / Kali Linux guests. The macOS release remains available separately. Windows on ARM is not supported.

适用于 Windows 11 x64（Intel / AMD），内置 Windows 运行环境及专门构建的 amd64 Debian 13 / Kali Linux。Mac 版单独保留；此版本不支持 Windows ARM。

### Download / 下载

Download **Veyrun-Windows-Experimental-Downloader.zip**, unzip, then double-click `Download-Veyrun-Windows.cmd`. The helper downloads checked parts and restores the full installer. Keep at least 25 GiB free. The installer is unsigned and Windows may show a SmartScreen warning.

下载 **Veyrun-Windows-Experimental-Downloader.zip**，解压后双击 `Download-Veyrun-Windows.cmd`，自动下载分卷、校验并还原安装程序。建议至少 25 GiB 可用空间。安装程序尚未签名，Windows 可能提示 SmartScreen 警告。

Enable virtualization in firmware and the **Windows Hypervisor Platform** optional feature for hardware acceleration. TCG software emulation is attempted when WHPX is unavailable; performance can be substantially lower.

硬件加速需要在固件中开启虚拟化，并启用 **Windows 虚拟机监控程序平台**。WHPX 不可用时尝试 TCG 软件模拟，性能可能明显下降。

**Models: compatible local / remote APIs in this preview. Codex / Cursor subscription adapters are not yet supported on Windows.**

**本实验版通过兼容的本地 / 远程 API 配置模型，暂不支持 Windows Codex / Cursor 订阅适配。**

### Automated checks / 自动检查

The release workflow must pass native runtime and image verification, both Linux guests booting on a Windows virtual runner, root commands, Chinese fonts, complete desktop screenshots, interactive terminal I/O, a browser page and button, application inspection, external HTTPS proxy access, shutdown, installer build, silent installation and installed desktop launch. See `windows-check-report.json` for the actual results.

发布流程必须通过运行组件与镜像校验、两套 Linux 在 Windows 虚拟运行器启动、root 命令、中文字体、完整截图、交互终端、浏览器页面和按钮、应用检查、HTTPS 代理、关机、安装包构建、静默安装及安装后桌面启动。实际结果见 `windows-check-report.json`。

These checks do not establish physical-PC WHPX compatibility, real-model task quality, all third-party software support or long-term unattended reliability. Please report reproducible problems with Windows version, CPU, acceleration state and logs after removing credentials.

以上检查不代表实体电脑 WHPX 兼容性、真实模型任务质量、全部第三方软件或长期无人值守可靠性已通过验证。反馈问题时可附 Windows 版本、CPU、加速状态和去除凭据后的日志。

### Source / 源码

Own code: PolyForm Noncommercial 1.0.0. Third-party components retain their own licenses. Corresponding Linux sources and MSYS2 runtime sources accompany this release. Concatenate source `.partNN` files in numerical order to restore their `.tar.gz` archive, then extract it. Installed Linux package versions are listed in the system-specific package index. The portable SSH client includes its upstream license and source reference.

自有代码为 PolyForm Noncommercial 1.0.0，第三方组件遵循各自许可。此发行页同时提供对应 Linux 及 MSYS2 运行环境源码；源码 `.partNN` 分卷按编号拼接后恢复 `.tar.gz`，再解压。各系统的软件包版本见对应 package index。SSH 客户端内含上游许可证和源码引用。

[中文 Windows 说明](https://github.com/yunping9527/veyrun/blob/windows-preview/docs/zh-CN/windows-preview.md) · [English Windows guide](https://github.com/yunping9527/veyrun/blob/windows-preview/docs/en/windows-preview.md) · [Project](https://github.com/yunping9527/veyrun)
