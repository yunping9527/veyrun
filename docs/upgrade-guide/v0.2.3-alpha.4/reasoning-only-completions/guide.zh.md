---
kind: upgrade-guide
description: "pi-ai 只有推理或空白内容的完成响应会以 EMPTY_RESPONSE 失败，而不再成功结束本轮。"
---

# 只有推理的完成响应需要回答

[English](guide.md) | 中文

## 变更

pi-ai 适配器之前会将只有推理或空白文本的已完成 `stop` 视为成功。现在，除非回复包含非空白回答文本或工具调用，否则会返回 `EMPTY_RESPONSE`。失败的完成响应保留用量，但不发布成功的回放状态。默认的普通重试策略会重试请求；重试耗尽后，本轮失败。输出 token 达到上限仍使用 `max-tokens`。

## 迁移

1. 如果直接使用适配器，将 `EMPTY_RESPONSE` 作为失败尝试处理，并将推理与回答文本分开保留。
2. 如果 profile 指定了 `retryPolicy.retryableCodes`，请加入 `EMPTY_RESPONSE` 以启用恢复。使用默认普通策略时无需更改配置。
3. 确认只有推理的 `stop` 会触发重试或失败，而包含回答文本或工具调用的回复仍能成功。
