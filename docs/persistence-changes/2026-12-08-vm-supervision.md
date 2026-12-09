---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-08-vm-supervision

English | [中文](2026-12-08-vm-supervision.zh.md)

## Summary

Adds veyrun/supervision to retain exact independent task review requests, validated verdicts and failures.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

Existing payloads and the Session header version are unchanged. New readers accept logs without supervision records. The event is required: older readers reject unknown events rather than reconstructing an autonomous session without its review history. Executor messages and guest operations remain ordinary Session events; supervision records do not directly alter conversation reconstruction.

<a id="verification"></a>
## Verification

41 focused keyless AgentLoop and real Loader composition tests passed, including unsupported completion claims, cycle redirection, cancellation, timeouts, login assistance, bounded evidence and standard mode. A real Cursor grok-4.7-high smoke rejected an unsupported completion claim, directed fixture write/read verification and then accepted completion.

<a id="dev-note"></a>
## Dev Note

None.
