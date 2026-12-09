---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-07-vm-execution-mode

English | [中文](2026-12-07-vm-execution-mode.zh.md)

## Summary

Adds veyrun/execution-mode to persist a VM conversation’s effective policy and pending selection.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

No existing event payload changes. New readers derive the initial policy from the original preset when this event is absent. Older readers reject the unknown required event rather than silently restoring the wrong execution policy. The event remains non-ignorable and does not change the Session header version.

<a id="verification"></a>
## Verification

138 focused tests passed across VM autonomy, recovery, Loader composition, composer controls, header labels and sidebar rows. Coverage includes safe switching after an in-flight tool, pending cancellation and projection checkpoint restoration.

<a id="dev-note"></a>
## Dev Note

None.
