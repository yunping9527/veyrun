# Agents Anywhere 集成

[English](README.md) | 中文

本目录收录官方 DSH Bridge 及其 Python Connector，固定版本见 [UPSTREAM.json](UPSTREAM.json)。上游运行时行为保持不变，本地源码仅规范化末尾空行，按随附的 Apache-2.0 [LICENSE](LICENSE) 分发并保留上游声明。构建改用 npm、提交依赖锁文件，并允许运行必需的 uv 和 esbuild 安装脚本；未使用的 koffi 安装脚本保持禁用。

当前 npm 发布版面向较旧的 Cordis/React。这里的源码版本声明并支持 VMDSH 使用的 DSH 0.2.3-alpha.4 基线。不得禁用宿主的兼容性检查。

在 VMDSH 仓库安装常规依赖并完成开发构建后，关闭开发桌面版，运行 `npm run veyrun:remote`。命令会构建 Bridge 并输出本地包地址。打开 VMDSH → **插件** → **添加插件**，粘贴该地址，安装并启用。重启 VMDSH 后，在设置上方打开 **远程控制**，连接 Agents Anywhere Cloud 或自建服务器。桌面应用独占其保留的 profile，拒绝外部 CLI 修改。独立配置的 Web profile 可通过受支持的 `dsh plugin --profile web add` 命令安装同一地址。

插件在连接设备时准备 Python 和 Connector 依赖。账号、设备凭据和传输的历史保存在插件本地数据目录及选定的 Agents Anywhere 后端，不进入 Git。远程会话继续由 VMDSH 使用原有的虚拟机绑定及模型设置执行。手机消息和服务器同步需要已登录的远程连接，应使用用户账号验证。
