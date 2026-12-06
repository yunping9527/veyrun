# 打包与发布

[中文](releases.md) · [English](../en/releases.md) · [返回首页](../../README.md)

## 构建位置

项目后续发行统一使用远程构建，本机只做开发、测试和桌面预览，不生成安装包或镜像分卷。远程流程分别为 `.github/workflows/windows-preview.yml` 与 `.github/workflows/macos-preview.yml`，不回退到本地打包。

仅更新应用时复用经过校验的远端镜像与运行组件。以下打包命令用于构建机内部，产物由构建机直接上传发行页。不要为发布重新把几 GB 文件从开发电脑传到远端。

## 分开发布三类文件

源码仓库只保存代码、文档、图标和测试。不要把 `.local/`、`node_modules/`、`dist/`、密钥、登录信息、数据库或用户磁盘提交进去；`.gitignore` 已排除这些目录。

```sh
npm run release:source
npm run desktop:dist
npm run images:package
```

产物分别为 `dist/Veyrun-版本-source.tar.gz`、`dist/desktop/` 内的 离线 DMG、`dist/images/` 内的镜像及清单。桌面离线版内置运行组件和两套镜像，用户下载一个 DMG 即可准备环境。更新应用不会覆盖数据目录，但下载安装包会再次包含成品镜像；源码用户仍可使用单独镜像包。

## 镜像分包

成品 QCOW2 已压缩，再套 ZIP 的收益有限。默认按 64 MiB 分卷，便于下载重试，并使每个文件低于 GitHub Releases 的 2 GiB 限制。本次发行包含 Debian 13 卷、Kali 32 卷，安装器会自动拼接。

`veyrun-images.json` 记录格式版本、系统 profile 版本、完整镜像及分卷的 SHA-256 和长度。所有分包和清单放到同一 Release，用户下载后保持同目录。

安装时用桌面菜单，或执行：

```sh
npm run images:install -- /下载目录/veyrun-images.json
```

安装器校验每卷、完整镜像、QCOW2 格式、独立磁盘与虚拟容量，并验证与当前应用 profile 兼容。所有验证通过才注册定制镜像。用户不需要手动解压或合并。改变 guest profile 后需重新构建并发布配套镜像。

分卷是传输层，不能代替 QCOW2 内部压缩。打包输出本身也占磁盘；可在发布归档并校验后删除可再生成的 `dist/`，保留正在使用的数据目录。

## 离线运行组件

`desktop/runtime-lock.json` 固定 QEMU、OpenSSL、所有非系统动态库、固件、键盘映射和许可证文件的原始版本与 SHA-256。构建阶段执行 `npm run runtime:package`，若本机构建输入与 lock 不符会停止，不能默默带入不同版本。安装后的用户无需这些构建依赖。

构建器把 Homebrew 动态库引用改成应用内相对路径，单独签名 QEMU 并保留 Hypervisor 权限，再将运行目录和 `dist/images/` 作为应用资源。运行时强制使用内置路径，不使用宿主的 QEMU / OpenSSL 覆盖变量。首次启动校验资源、在数据目录准备镜像和默认配置；后续复用校验过的模板。

离线 DMG 约 3.1 GB，超过 GitHub Releases 单文件 2 GiB 限制。执行 `node scripts/package-desktop-download.mjs` 生成 `dist/download/` 下的分卷、SHA-256 清单、JSON 描述及校验恢复脚本。每卷小于 2 GiB。将这些文件放在同一 Release，用户下载到同一目录后恢复完整 DMG。镜像分包供源码用户使用。不要上传含用户数据的工作目录。

当前固定组件构建要求 macOS 26+；要支持旧版 macOS，需在对应部署目标上构建并重新验证运行组件，而非让用户自己解决动态库问题。

## 桌面签名

当前构建为 Apple Silicon，使用本机 ad-hoc 签名，未配置 Developer ID 和 Apple 公证。首次打开可由用户在「系统设置 → 隐私与安全性」手动允许。签名与公证可减少首次打开的阻力；不要把证书或凭证写入仓库。

本地验证可以复用已下载的 Electron：

```sh
npm run desktop:dist -- --config.electronDist=node_modules/electron/dist
```

安装包保留 Electron 自带许可证及第三方声明。应用依赖由 lockfile 固定；Linux 镜像包含许多独立软件包，分发时须保留各包版权声明，并按其许可证履行源码提供等义务。镜像中的声明位于 `/usr/share/doc/`。

自有代码使用 [PolyForm Noncommercial 1.0.0](../../LICENSE)，禁止商用。第三方软件不受此限制覆盖；参见 [THIRD_PARTY.md](../../THIRD_PARTY.md)。发布说明必须明确预览版状态和[验证范围](validation.md)，不能将部分实测写成所有操作均无故障。

[GitHub Releases 文件限制](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) · [Electron 签名说明](https://www.electronjs.org/docs/latest/tutorial/code-signing)

## macOS 应用远程更新

在 GitHub Actions 运行 **macOS remote desktop preview**。`desktop/macos-bootstrap.json` 固定上一版公开安装包的清单和完整 SHA-256；ARM64 构建机下载后只提取运行组件及镜像。打包前必须通过当前系统配置版本与所有资源文件校验。修改系统配置后，需要重新准备并验证镜像，再更新固定来源。

流程构建当前源码，挂载新 DMG，把应用复制到带空格和中文的路径，验证签名，并用独立数据运行安装后检查。两套镜像初始化、设置、主题切换及保存通过后，再分卷并恢复完整安装包。全部上传文件的长度与 SHA-256 一致后才公开草稿，禁止覆盖已发布版本。

Actions 中的小型报告和截图保留五天；公开发行页长期提供校验清单与构建来源。未变化的第三方对应源码继续链接 v0.2.0 归档。开发者工作目录、密钥与用户虚拟机磁盘不会进入远程构建。
