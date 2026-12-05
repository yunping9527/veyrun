# Windows experimental desktop

[中文](../zh-CN/windows-preview.md) · [English](windows-preview.md)

This preview targets **Windows 11 x64 PCs with Intel or AMD processors**. It has not been tested on a physical Windows PC. Automated checks run on GitHub's Windows virtual runners; they do not prove compatibility with every graphics driver, processor, antivirus product or Windows configuration. Windows on ARM is not supported in this build.

The Windows release contains native x64 QEMU, firmware, a portable SSH client, OpenSSL, the desktop runtime, and separate **amd64 Debian 13 and Kali Linux** images. It does not emulate the macOS ARM64 images. Your Mac installation and its VM disks remain separate.

## Download and install

Download the [Windows experimental downloader](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-windows-preview.1/Veyrun-Windows-Experimental-Downloader.zip) from the [Windows release](https://github.com/yunping9527/veyrun/releases/tag/v0.3.0-windows-preview.1). Unzip it, then double-click `Download-Veyrun-Windows.cmd`. It downloads checked parts, verifies and restores the installer, and starts it. Correct previously downloaded parts are reused. Internet is needed for this download; Linux preparation after installation uses the bundled resources.

The preview installer is unsigned. Windows SmartScreen may show a warning. Check that the download comes from this project's release page before deciding whether to run it. Installing for your own Windows user does not require a separate QEMU, Node, OpenSSL or SSH installation. Allow at least **25 GiB free disk space and 8 GiB RAM**; 16 GiB RAM is recommended. Downloads, unpacking, images, and writable VM disks each use storage.

## Acceleration

Enable hardware virtualization in the PC's firmware and the **Windows Hypervisor Platform** optional Windows feature, then restart. The app first attempts WHPX acceleration. If WHPX cannot initialize, it attempts TCG software emulation, which can be substantially slower. CPU flags, nested virtualization and security software can still affect operation. This hardware path has not been tested on a physical PC.

First launch verifies the native runtime and system images, creates the local workspace and starts Debian. Each VM gets its own SSH key and writable disk. Guests have passwordless sudo for root terminal operations; the app does not require root access to the Windows host. Desktop capture, keyboard/mouse input, application inspection, files and browser operations use the same guest interfaces as the Mac build.

## Model configuration

**Use a local or remote model's compatible API for this first Windows preview.** Image-capable models can receive desktop screenshots. Codex / Cursor subscription adapters currently depend on macOS process isolation and are unavailable in this Windows build. They are shown as unsupported rather than connected. Windows subscription adapters will require a separate implementation and verification.

## Data and limitations

Installed workspace data lives in `%APPDATA%\Veyrun\data`. Upgrading or uninstalling the app retains that data. Do not remove base images used by live VM disks. On Windows, quitting the app requests a graceful VM shutdown; keep it open while tasks run.

Automated release checks cover runtime integrity, both x86 kernels booting on a Windows runner, root commands, Chinese fonts, desktop screenshots, interactive terminal I/O, a browser page and button, application inspection, HTTPS proxy access and shutdown. Installer checks cover silent installation and launching the installed desktop. They do not cover real-model quality, all third-party applications, long unattended runs or physical hardware acceleration.

Matching Linux and native-runtime source bundles, package versions, licenses and checksums accompany the release. Veyrun's own code remains under PolyForm Noncommercial; third-party components keep their respective licenses.
