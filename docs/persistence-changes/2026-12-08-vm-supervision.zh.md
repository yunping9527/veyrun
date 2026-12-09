---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-08-vm-supervision

[English](2026-12-08-vm-supervision.md) | 中文

## 概述

增加 veyrun/supervision，保留独立任务复核的准确请求、有效判断和失败记录。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-08-vm-supervision
baseline: false
changes:
  - root: "event:veyrun/supervision"
    previous: null
    after: "40095c05e4ebfcadb5e867552ddebd9651ac465b518802e204de940276b182ec"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

现有载荷和会话头版本保持不变。新版读取器接受没有监督记录的日志。该事件为必需事件：旧版会拒绝未知事件，避免在缺少复核历史时还原自主会话。执行模型消息和虚拟机操作仍是常规会话事件，监督记录不直接改变对话重建。

<a id="verification"></a>
## 验证

41 个使用真实 AgentLoop 与 Loader 组合的免密测试通过，覆盖无证据完成声明、循环改向、取消、超时、登录协助、有界证据和标准模式。真实 Cursor grok-4.7-high 测试拒绝缺少证据的完成声明，引导测试文件写入和读取验证，随后确认完成。

<a id="dev-note"></a>
## 开发备注

无。
