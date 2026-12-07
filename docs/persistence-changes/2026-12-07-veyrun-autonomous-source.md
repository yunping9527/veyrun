---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-07-veyrun-autonomous-source

English | [中文](2026-12-07-veyrun-autonomous-source.zh.md)

## Summary

Adds the producer-owned veyrun-autonomy message source for autonomous guest continuation.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

Existing source variants and payloads are unchanged. The new literal kind is additive and carries the existing context notice form. Current and prior V4 readers preserve unknown nonempty producer kinds; without this plugin, the notice remains ordinary message content and cannot start an autonomous policy. Restoring prior records still uses their original kinds. No Session header version change is required.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/session/session-format-v3-to-v4/tests/message-sources.spec.ts: 11 tests passed, including veyrun-autonomy migration and native restoration. The autonomy and recovery tests passed all 12 tests.

<a id="dev-note"></a>
## Dev Note

None.
