---
kind: upgrade-guide
description: "Veyrun 桌面版与 Web 版使用提供方 API Key，不再提供 DeepSeek 产品账号登录。"
---

# Veyrun 无需产品账号即可启动

[English](guide.md) | 中文

## 变更

Veyrun 桌面版直接打开工作区。桌面版和 Web 版不再提供 DeepSeek 产品账号登录、账号计费模型、余额通知和关联账号的埋点。已有凭据和会话仍保存在磁盘中，本地 Host 身份验证保持启用。

## 迁移

1. 打开“设置 → 模型”，配置要使用的提供方 API Key。已有 API Key 继续有效。
2. 重启应用，确认无需登录即可打开工作区。通过侧边栏底部的设置按钮管理模型。
