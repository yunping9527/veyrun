---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-07-veyrun-autonomous-source

[English](2026-12-07-veyrun-autonomous-source.md) | 中文

## 概述

为虚拟机自主续跑增加生产者拥有的 veyrun-autonomy 消息来源。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-07-veyrun-autonomous-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-session-auto-resume-source"
    after: "1ff78c5752af76cf3adb9ade167b936403256dc1b8073d74a33a7a66ab20211e"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "33a589f6e1fa655d147bdf1dcbcadd0cf1c3f12025ff30817146842f34080d59"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-session-auto-resume-source"
    after: "b06bdae41512d0af39cae0442f3ef6dac501976e3c1a98eeafbcb15bfef19d1c"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "edb5f78b8b55300a50ee9215db2508a98b9581f9efb3cca8d251b83452c697e5"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

已有来源分支和载荷保持不变。新增的 kind 为可扩展联合类型增加一个字面量，使用已有的上下文 notice 形式。当前及此前的 V4 读取器保留未知的非空生产者 kind；未安装该插件时，通知仅作为普通消息内容保留，不能启动自主策略。恢复旧记录仍使用原有来源，不需要修改 Session 头版本。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/session/session-format-v3-to-v4/tests/message-sources.spec.ts：11 个测试通过，包含 veyrun-autonomy 的迁移和原生恢复。自主任务和恢复测试共 12 个通过。

<a id="dev-note"></a>
## 开发备注

无。
