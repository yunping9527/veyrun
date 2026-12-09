---
kind: upgrade-guide
description: "Supervised autonomous Sessions record independent verification and no longer accept executor-only completion."
---

# Independent virtual-machine supervision

English | [中文](guide.zh.md)

## Change

Autonomous presets with both `supervisorProvider` and `supervisorModel` now verify completion, account-assistance requests and stalled execution through an independent model. `vm_task complete` requests verification instead of directly completing the task. Review failures leave a visible error and unfinished checkpoint. The required `veyrun/supervision` event records auxiliary requests and verdicts; older readers refuse Sessions containing it. Standard mode and unconfigured presets retain their behavior.

Supervised tasks reuse persistent goals and cross-turn continuation, with `maxGoalRounds: null` for unlimited rounds; older readers reject these goals. A single technical blocker no longer stops work: the same obstacle requires at least three consecutive turns before ending as `blocked`. Explicit refusals stop immediately; supervisor failures remain `error`. Blocked goals wait for new human input.

## Migration

1. Configure both route fields on guest-tools to opt in, or leave both empty. Development launchers can read ignored `.local/veyrun/supervisor.json`; see the [launcher guide](../../../../veyrun/README.md).
2. Keep an updated reader for Sessions containing supervision events. No VM disk or model migration is required. See the [persistence acknowledgement](../../../persistence-changes/2026-12-08-vm-supervision.md).
3. Verify a harmless guest task: an unsupported completion claim should receive concrete instructions, followed by acceptance only after observed verification. Check the [supervision limits](../../../../packages/computer-use/veyrun-vm/README.md#understand-the-implementation) for timeout and unproductive recovery settings.
4. Custom guest-tools compositions must provide `goals`, `agents`, `sessionProjections` and `systemPrompt`, and load goal-round-driver. Verify that an unfinished response enters a new goal turn.
5. Update consumers that classified `VM_SUPERVISION_STALLED` errors to recognize the existing `blocked` turn outcome and read the logged reason notice. Historical failed turns remain unchanged.
