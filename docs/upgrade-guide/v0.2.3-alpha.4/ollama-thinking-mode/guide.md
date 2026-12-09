---
kind: upgrade-guide
description: "Newly saved Ollama models with a detected thinking toggle default to explicit non-thinking mode."
---

# Explicit thinking mode for local models

English | [中文](guide.zh.md)

## Change

Local model settings previously omitted reasoning controls, leaving Ollama to choose its default. Newly saved models whose metadata reports thinking capability and whose template exposes `enable_thinking` send an explicit mode. The `llm-local` configuration field `ollamaThinking` defaults to false. The saved pi-ai route uses `reasoning: off`, offers `off: none` and `high: high`, and enables `compat.supportsReasoningEffort`. The high level enables Ollama's boolean thinking mode; it does not promise a stronger reasoning budget.

## Migration

1. Re-save an existing Ollama model in Models settings to adopt explicit mode selection. Existing saved routes remain unchanged until saved again.
2. Set `ollamaThinking: true` on the `llm-local` row before saving if newly saved models should start with thinking enabled. The composer can select the saved model's off or high setting per request.
3. Confirm that a multi-step local task returns a final answer after its tool results. Models without a detected toggle and other local servers retain their existing behavior.
