## 简体中文

新版 macOS 桌面预览：更简洁的任务栏、居中的输入框、统一的菜单与设置，以及浅色 / 深色 / 跟随系统主题。外观选择会保存，并同步应用窗口颜色。

**Apple Silicon · macOS 26+**。下载 `Veyrun-0.3.0-preview.1-macOS-Downloader.zip`，解压并运行 `Open-Veyrun-Installer.command`，自动下载、校验和恢复完整离线 DMG。将 Veyrun 拖入 Applications；更新前退出旧应用，已有数据会保留。完整包仍包含 Debian、Kali 和固定运行环境，无需自行安装 QEMU 或 Node。

本版由 GitHub macOS ARM64 运行器构建。发布门槛包含应用回归测试、资源完整性、DMG 校验、安装后的应用启动、两套镜像初始化、沙箱、主题切换及重启保存、窄窗口和正常退出。`macos-check-report.json` 与 `build-provenance.json` 提供结果和构建来源。运行器只使用空白测试数据，截图不包含个人账号或宿主桌面。

系统镜像和运行组件复用经过校验的 v0.2.0 内容，本次没有修改系统配置，也没有重新验证所有虚拟机或模型操作。没有在另一台全新实体 Mac 上安装验证；长期自主任务的成功仍取决于模型和任务。应用采用 ad-hoc 签名，未经过 Apple 公证，首次打开可能需要在「隐私与安全性」允许。

运行组件及系统软件的精确版本、许可证和对应源码见 [第三方说明](https://github.com/yunping9527/veyrun/blob/main/THIRD_PARTY.md) 与 [v0.2.0 对应源码归档](https://github.com/yunping9527/veyrun/releases/tag/v0.2.0)。这些第三方软件遵循各自许可证；Veyrun 自有代码禁止商用。

## English

A redesigned macOS desktop preview with compact navigation, a centered composer, consistent menus and settings, and Light / Dark / System appearances. Your preference is saved and synchronized with native window colors.

**Apple Silicon · macOS 26+**. Download `Veyrun-0.3.0-preview.1-macOS-Downloader.zip`, extract it and run `Open-Veyrun-Installer.command`. It downloads, verifies and reconstructs the offline DMG. Drag Veyrun to Applications. Quit the previous app before updating; workspace data is preserved. Debian, Kali and the pinned runtime remain included.

Built on a GitHub macOS ARM64 runner. Publication requires regression tests, resource hashes, DMG verification, installed-app launch, initialization of both images, renderer sandbox checks, theme changes and persistence, narrow layout and normal shutdown. See `macos-check-report.json` and `build-provenance.json`. All screenshots use an empty CI workspace without personal accounts or the host desktop.

This app-only update reuses verified v0.2.0 images and runtime; it does not re-certify every guest or model operation. Installation on another fresh physical Mac has not been tested. The app is ad-hoc signed and is not Apple-notarized; manual approval may be needed on first launch.

Exact third-party versions, licenses and corresponding sources remain in the [third-party notices](https://github.com/yunping9527/veyrun/blob/main/THIRD_PARTY.md) and [v0.2.0 source archives](https://github.com/yunping9527/veyrun/releases/tag/v0.2.0). Third-party licenses remain separate from Veyrun's noncommercial license.
