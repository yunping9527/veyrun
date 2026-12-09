---
kind: upgrade-guide
description: "Reasoning-only and blank pi-ai completions fail with EMPTY_RESPONSE instead of ending a turn successfully."
---

# Reasoning-only completions require an answer

English | [中文](guide.zh.md)

## Change

The pi-ai adapter previously accepted a completed `stop` containing only reasoning or blank text as successful. It now returns `EMPTY_RESPONSE` unless the reply contains nonblank answer text or a tool call. Failed completions preserve usage without publishing successful replay state. The default normal retry policy retries the request; exhausted retries fail the turn. Output-token limits continue to use `max-tokens`.

## Migration

1. If you consume the adapter directly, handle `EMPTY_RESPONSE` as a failed attempt and retain reasoning separately from answer text.
2. If your profile specifies `retryPolicy.retryableCodes`, include `EMPTY_RESPONSE` to enable recovery. No configuration change is needed with the default normal policy.
3. Confirm that a reasoning-only `stop` triggers retry or failure and that a reply with answer text or a tool call still succeeds.
