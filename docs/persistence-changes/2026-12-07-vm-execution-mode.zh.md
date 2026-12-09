---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-07-vm-execution-mode

[English](2026-12-07-vm-execution-mode.md) | 中文

## 概述

增加 veyrun/execution-mode，持久化虚拟机会话的当前执行策略和待切换模式。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-07-vm-execution-mode
baseline: false
changes:
  - root: "event:veyrun/execution-mode"
    previous: null
    after: "7faf65550daf7041030ab5a35e72e1090ec4a3279fc5e33aafe45147c72c2f2d"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

不修改已有事件载荷。新读取器在缺少该事件时从原始模式推导初始策略。旧读取器拒绝未知的必需事件，避免静默恢复错误的执行策略。该事件不可忽略，会话头版本不变。

<a id="verification"></a>
## 验证

虚拟机自主执行、恢复、Loader 组合、输入框控件、标题标签和侧边栏行共 138 项针对性测试通过，覆盖工具执行后的安全切换、取消待切换状态以及投影检查点恢复。

<a id="dev-note"></a>
## 开发备注

无。
