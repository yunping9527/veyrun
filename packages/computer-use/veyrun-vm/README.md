---
description: "Managed virtual machines, desktop controls and autonomous tasks."
kind: "package-reference"
---

# @deepseek-ai/dsh-veyrun-vm

English | [中文](README.zh.md)

## Summary

Managed Linux virtual machines, guest desktop control and task continuation for Veyrun. The application owns one VM pool; a Session's immutable workspace identity selects its guest. Host project folders are refused.

The composer’s Standard / Autonomous control changes execution policy while preserving the Agent, tools, history, model and VM binding. Idle selections apply without starting work. In-flight selections apply at the next model-step or settled-turn boundary, after current tools finish. Standard disables autonomous continuation and restart recovery; both modes retain root access. The Session projection restores the effective and pending policy on resume.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

## Use this package

The Web bundle composes this service, its recovery plugin, and two presets: standard and autonomous. Both expose root guest shell, persistent terminal, structured Chromium controls, desktop accessibility, screenshots and keyboard/mouse input. The model receives screenshots unless its adapter explicitly declares no image input. A text-only model retains terminal and structured controls.

Configure `dataDirectory` and `workspaceDirectory` in the application patch. VM data contains disks, images and private SSH credentials; it must never be committed. A local development path can be selected with `VEYRUN_VM_DATA_DIR` or ignored `.local/veyrun/vm-runtime.json`. The default remains `.local/vm-data` within this checkout. QEMU, its firmware and SSH are required on the host. Do not point two backends at the same data directory; a SQLite exclusive lock refuses the second owner. Existing QEMU instances are adopted through their control sockets rather than duplicated.

Settings supports up to five guests created from prepared Veyrun images. Preparing an unavailable image remains an explicit deployment prerequisite. Retired instances stay retired; starting this fork does not recreate the user's deleted Debian guest.

Operator file transfer uses the same per-VM SSH queue. `files`, `upload` and `download` are owner-only Remote methods. `fileTransferMaxBytes` defaults to 32 MiB and `fileTransferMaxEntries` to 2000 per tree; values are returned with directory listings. Import stages one root inside the destination filesystem, then atomically publishes it without replacement. Failure before publication removes the stage. Exports include ordinary files and directories; symlinks and special files are refused. Cancellation does not undo an already-published root.

## Understand the implementation

`runtime/` contains the original Veyrun guest engine and provisioning sources, excluding VM disks, images, credentials and user task data. Linux guest profiles provide root execution, desktop status, accessibility and input. Only the managed guest tools are included in the product's two presets; host process and filesystem tools are disabled.

Autonomous tasks persist checkpoints outside the model context. Supervised tasks also use the existing Session goal service and race-fenced round driver: committed human instructions create an unlimited goal, corrections extend its retained objective, and an unfinished reply ends one turn before the driver queues the next. The current objective is refreshed in model context after compaction. Goal revisions invalidate stale continuations and reviews. Guest-tools now require `goals`, `agents`, `sessionProjections` and `systemPrompt` in custom compositions, plus the goal-round-driver for automatic rounds. A final progress reply continues execution until `vm_task complete`; `wait_login` displays the existing human-question interface and resumes after confirmation. Without an independent supervisor, identical action/outcome cycles and repeated replies without execution pause the task. Both modes preserve truncated responses and their `max-tokens` turn outcome, then queue a new turn through normal compaction to continue the unfinished answer. `outputRetryLimit` defaults to two continuations per human message; exhausting it leaves the limit visible and pauses unsupervised work; supervised tasks request an independent recovery decision. Truncated tool calls are never executed. Check model context and output settings if recovery fails. A new human message starts another attempt. Temporary model transport failures have bounded retries; authentication failures remain visible. Recovery activates interrupted running or waiting Sessions on application restart. Explicit user cancellation remains stopped.

Configure `supervisorProvider` and `supervisorModel` together on the guest-tools preset to enable independent supervision in autonomous mode; both empty retain the original behavior. The standard preset carries the same configuration for later mode switches. Completion requests, account-assistance requests, repeated observations and every `supervisorReviewInterval` settled results trigger a separate model call after current tools settle. A reply that would end autonomous work is also reviewed. The supervisor receives the original human instructions, corrections, recent actual guest results, executor claims and the prior review. Up to `supervisorMaxImages` retained screenshots accompany those results. Requests and validated verdicts are logged as `veyrun/supervision`; executor-facing directions use normal durable notices. Private model reasoning is not retained as a verdict. The supervisor is prompted to return a compact JSON verdict. Equivalent string-list instructions and evidence objects containing a sequence number are normalized to the canonical string and integer-list fields; copied record text and flags are discarded. Evidence still must reference supplied guest results. Malformed JSON, invented references, and failed verification remain errors.

The supervisor either verifies completion with cited guest results, gives concrete next steps, requests human account assistance or reports a concrete blocker. Nonzero guest exits, missing citations and nonexistent evidence cannot verify completion. A `wait` verdict with missing or failed evidence instead requests a fresh read-only observation and diagnosis; the original response and effective verdict remain logged. This counts as no progress, preserves human constraints and refusals, and never establishes completion or a live operation. Failed observations cannot reset recovery even when the model claims progress. Zero-exit output still needs semantic review. Only a confirmed login request opens the existing assistance button. The configured executor model and root permissions stay unchanged. `supervisorInputChars` bounds serialized evidence: human instructions are retained in full or the review fails visibly; older observations may be excerpted or omitted. Missing verification must be collected through the guest tools. The independent route receives this evidence, so choose a provider permitted to process the task data.

`supervisorTimeoutMs`, `supervisorRetryLimit` and `supervisorOutputChars` bound each review. A missing or invalid supervisor route reports `VM_SUPERVISOR_CONFIG` before a new autonomous task starts; if the route becomes invalid during work, review reports the same error without retrying it. If a goal round cannot start for this configuration error, the goal becomes blocked and keeps the diagnostic. Exhausted reviews fail the turn with `VM_SUPERVISION_FAILED`; there is no fallback to self-declared success. `supervisorRecoveryLimit` detects repeated unproductive exchanges rather than limiting task lifetime. A verified milestone resets recovery only with changed guest observations. Technical blocked verdicts carry a stable obstacle key and require `supervisorBlockedTurns` consecutive distinct turns (default and minimum three) before stopping; repeated reviews within one turn count once. Changed obstacles, verified progress and new human input reset the audit. A `wait` verdict must cite results showing a live operation and does not consume unproductive recovery; the executor observes that same operation. Explicit safety or authorization refusals stop immediately without bypass instructions. A confirmed blocker ends as `blocked` with a durable reason and unfinished checkpoint. Review failures remain `error`. Neither automatically resumes without new human instructions. User cancellation and standard-mode selection disarm continuation; plugin disposal also disarms its goals.

Agent operations are serialized per VM, so different conversations do not send simultaneous mutating actions. Operator VNC display/input and the separately ordered text-input path stay independent of that queue, keeping the desktop responsive during long Agent commands. Live desktop streams use the existing authenticated Remote Gateway and connect only to the selected VM’s QEMU VNC endpoint; they expose no public listener. Closing the view or service closes its socket. Manual input can interleave with Agent actions on the same guest. Screenshot metadata comes from the captured foreground frame; input can reject a changed foreground or display size. Errors do not imply that a command rolled back. Inspect the guest before retrying actions whose outcome is uncertain.

## Desktop and terminal interfaces

The VM-wide interface selector reuses the same disk and files. Terminal mode stops the display manager and sets the boot target to `multi-user.target`; switching back starts the graphical desktop. Graphical applications close during this transition. Mode changes wait for queued guest operations, use `commandTimeoutMs` for service changes and readiness waits, verify readiness before persisting, and attempt rollback on failure. Each conversation receives the effective interface in its logged system prompt. Terminal mode allows root commands, persistent terminals, file transfers and structured headless Chromium; desktop input and image capture return an explicit unavailable result. Headless Chromium uses a separate browser profile, so desktop website logins are not shared.

The conversation sidebar follows that Session's actual Agent PTY and streams `vm_shell` commands and output while they execute. Its read-only `watchTerminal` stream validates the VM binding, keeps viewer reads separate from model reads, and never sends keyboard or resize input to the Agent. Hiding or reconnecting the pane leaves execution running. Recent raw bytes replay from memory; `terminalReplayBytes` defaults to 262144 per Session and `terminalReplaySessions` to 100 retained Sessions. Old history expires on eviction or backend restart; truncation is visible, and a slow viewer reconnects without interrupting execution. Structured browser operations remain in the conversation's tool cards. Settings retains an independent operator root SSH PTY, closed with its view. Explicit goal retry preserves the Session and objective, clears failed recovery counters, and starts a fresh attempt only after the user clicks. It does not replay old tool calls.

## Model Experience

### Guest tools

#### What the model sees

The model sees `vm_shell`, `vm_terminal`, `vm_computer` and `vm_task`, plus the preset's normal planning tools. Commands run as root in the bound guest. Screenshots consume image context; structured browser and accessibility output reduces that cost. Checkpoints do not replace the Session log or DSH compaction.

#### Token effect

Tool schemas and execution results consume ordinary conversation context; screenshots also consume image context. Supervision makes separate calls on its configured route; only concise review directions enter the executor context.

#### KV Cache effect

Tool schemas remain stable when switching execution policy; the next request records the new instructions through ordinary system-prompt updates. Progress notices, tool results and screenshots append to the durable conversation and may trigger normal DSH compaction.

## Known Limitations and Deferred Work

- Image recognition and task completion depend on the configured model. Current end-to-end guest verification covers the existing Apple Silicon Kali VM, not every Linux application or Windows host. No multi-year endurance claim is made. A stopped host cannot execute tasks; recovery begins when the application is running again. Live desktop and operator-terminal streams run independently of the Agent command queue.


### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
