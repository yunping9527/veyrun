---
kind: upgrade-guide
description: "受监督的自主会话记录独立验证，不再仅凭执行模型声明完成。"
---

# 独立虚拟机监督

[English](guide.md) | 中文

## 变更

同时配置 `supervisorProvider` 和 `supervisorModel` 的自主模式通过独立模型复核完成、账号协助请求和停滞执行。`vm_task complete` 改为请求验证，不直接完成任务。复核失败时显示错误并保留未完成进度。必需的 `veyrun/supervision` 事件记录独立请求与判断，旧版读取器会拒绝包含此事件的会话。标准模式和未配置监督的模式保持原有行为。

监督任务复用持久化目标与跨回合续跑，使用 `maxGoalRounds: null` 表示不限轮次；旧版读取器无法接受这种目标。一次技术阻塞不再停止任务，同一障碍至少连续三轮确认后才以 `blocked` 结束。明确拒绝立即停止，监督调用失败仍以 `error` 结束。受阻目标等待新的人类输入。

## 迁移

1. 在虚拟机工具中同时配置两个模型通道字段以启用，或都留空。开发启动器可读取已忽略的 `.local/veyrun/supervisor.json`，见[启动说明](../../../../veyrun/README.zh.md)。
2. 使用更新后的读取器访问含监督事件的会话，不需要迁移虚拟机磁盘或模型，见[持久化确认](../../../persistence-changes/2026-12-08-vm-supervision.zh.md)。
3. 验证一个无害虚拟机任务：缺乏证据的完成声明应收到具体指示，只有观察验证后才被接受。超时与无进展恢复配置见[监督限制](../../../../packages/computer-use/veyrun-vm/README.zh.md#understand-the-implementation)。
4. 自定义接入需增加 `goals`、`agents`、`sessionProjections`、`systemPrompt` 依赖，并加载 goal-round-driver；确认回答未完成时会进入新的目标回合。
5. 将原来按 `VM_SUPERVISION_STALLED` 错误分类的读取端改为识别已有的 `blocked` 回合结果，并读取记录的原因通知。历史失败回合保持原样。
