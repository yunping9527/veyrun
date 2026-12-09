---
kind: upgrade-guide
description: "新保存的 Ollama 模型检测到思考开关时，默认显式关闭思考模式。"
---

# 本地模型使用明确的思考模式

[English](guide.md) | 中文

## 变更

此前本地模型设置省略思考控制，由 Ollama 选择默认模式。现在，如果元数据报告思考能力且模板包含 `enable_thinking`，新保存的模型会发送明确的模式。`llm-local` 配置项 `ollamaThinking` 默认为 false。保存的 pi-ai 路由使用 `reasoning: off`，提供 `off: none` 和 `high: high`，并开启 `compat.supportsReasoningEffort`。high 档开启 Ollama 的布尔思考模式，不代表更高的推理预算。

## 迁移

1. 在模型设置中重新保存已有的 Ollama 模型，采用明确的模式选择。已有路由在重新保存前保持不变。
2. 如果希望新保存的模型默认开启思考，在保存前将 `llm-local` 行的 `ollamaThinking` 设置为 true。输入框也可以为每次请求选择已保存模型的 off 或 high 档。
3. 确认本地多步任务在工具返回后会输出最终正文。未检测到开关的模型与其他本地服务保持原有行为。
