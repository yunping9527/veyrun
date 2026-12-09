# 基于 DeepSeek Harness 的 VMDSH

[English](README.md) | 中文

VMDSH 的实现使用 [upstream.json](upstream.json) 记录的官方 DeepSeek Harness 源码。桌面版与 Web 版保留 DSH 的界面、主题、会话展示、设置和原生 Agent 运行时。此前的 OpenCode 源码原型停止使用。

VMDSH 启动后直接进入主界面，无需登录 DeepSeek 账号。侧边栏保留标准设置按钮，模型设置分为 API 接入和 Codex/Cursor 订阅接入；API 页签通过来源下拉框选择 API 或本地模型，自动检测 Ollama 和 LM Studio；订阅默认使用 `auto`，登录之前也可以保存偏好。桌面版和 Web 版均停用产品账号菜单、余额通知和账号计费模型，已有凭据和会话数据保留。

## 开发启动

使用根目录清单要求的 Node.js 版本和固定的 pnpm 版本：

```sh
pnpm install --frozen-lockfile
pnpm run veyrun:desktop
# Or the shared Web application:
pnpm run veyrun:web
```

启动命令编译开发产物，不生成安装包。成功构建后，可添加 `--skip-build` 复用产物。开发数据保存在 `.local/veyrun/`，不会采用已安装 DSH 的账号和会话目录；设置 `VEYRUN_HOME` 可明确指定其他数据目录。发布安装包使用远程 CI 构建，本机使用开发预览。

要为两种任务模式选择独立的上下文压缩模型，请在被 Git 忽略的 `.local/veyrun/compaction.json` 中保存 `{"provider":"subscription-cursor","model":"grok-4.7-high"}`，然后重启开发预览。该模型必须存在于已安装 Cursor CLI 的列表中，且登录状态就绪。`VEYRUN_COMPACTION_PROVIDER` 和 `VEYRUN_COMPACTION_MODEL` 成对覆盖该文件；同时设为空字符串可恢复跟随对话模型。默认不指定独立路由。此设置保留任务模型，并把摘要历史发送给选定的提供方。摘要预算和失败行为见[订阅接入参考](../packages/llm/llm-subscription/README.zh.md)。

如需使用更强模型监督自主任务，在已忽略的 `.local/veyrun/supervisor.json` 保存 `{"provider":"subscription-cursor","model":"grok-4.7-high"}`，然后重启。`VEYRUN_SUPERVISOR_PROVIDER` 和 `VEYRUN_SUPERVISOR_MODEL` 成对覆盖该文件，两项都留空可关闭独立监督。此配置独立于会话压缩，不改变执行模型。Cursor 需要已登录且模型列表包含该模型。监督根据任务指令与真实虚拟机结果复核，可以为未完成的工作提供新方向并控制完成判断；证据、限制和失败行为见[虚拟机监督说明](../packages/computer-use/veyrun-vm/README.zh.md#understand-the-implementation)。标准模式不调用监督。

## 虚拟机任务

在侧边栏选择虚拟机后，新建标准模式或全自主模式会话。两种模式均可在该虚拟机内使用 root 命令、持续终端、浏览器、桌面可访问性、截图和键鼠操作。设置支持硬件管理和从定制镜像创建虚拟机。界面停用本机文件夹和权限选择。虚拟机任务通过 VMDSH 桌面端或 Web 使用；上游 SDK 配置仍保留 DSH 的宿主机工具。任务恢复、运行依赖和限制见[虚拟机服务说明](../packages/computer-use/veyrun-vm/README.zh.md)。

开发时可通过 `VEYRUN_VM_DATA_DIR` 或已忽略的 `.local/veyrun/vm-runtime.json` 复用已有虚拟机数据。同一数据目录只能由一个后端运行；运行时接入现有 QEMU 进程，不复制磁盘。在替换验收前保留原应用和数据，[实施计划](plan.md) 记录待完成的发布工作。

上游代码保留仓库根目录的 MIT 许可证。本目录新增的自有代码采用 [Veyrun 非商业许可证](LICENSE)。

## 远程控制

会话行通过蓝色的 **标准** 与紫色的 **全自主** 标签区分模式。远程控制使用固定版本的官方 Agents Anywhere Bridge，按[接入说明](../integrations/agents-anywhere/README.zh.md)构建后，通过桌面版插件管理器安装。每台安装设备连接自己的账号，凭据、Connector 状态和设备历史不进入仓库。

## 产品名称与安装包

通过 `VEYRUN_PRODUCT_NAME` 自定义界面和桌面产品名称，`VEYRUN_ARTIFACT_NAME` 设置小写安装包文件名前缀，默认分别为 `VMDSH`、`vmdsh`。改名保持数据身份与目录不变。开发预览与正式包使用同一张 macOS Dock 图标。源码及开发预览使用 Electron，发布安装包使用远程 CI 构建。上游 DSH 打包流程依赖其 runner 和签名设施，不能直接当作旧 Veyrun 的预览发布流水线使用。此源码分支尚未验收包含虚拟机镜像与 QEMU 的独立安装包。开发仍指向旧 `.local/data` 时必须保留该数据。

安装后的 VMDSH 使用独立的 `VMDSH` 应用数据目录，不使用上游 DSH 的数据目录。可在其中的 `runtime.json` 通过 `homeDirectory`、`desktopDirectory`、`vmDataDirectory` 和 `vmWorkspaceDirectory` 指向已有绝对路径，显式启动环境变量优先。该文件保存在安装包和仓库之外。安装版运行时可复用已有的 QEMU 和虚拟机数据，尚未验收为新电脑可独立使用的完整分发包。
