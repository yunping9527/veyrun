---
description: "Managed virtual machines, desktop controls and autonomous tasks."
kind: "package-reference"
---

# @deepseek-ai/dsh-veyrun-vm

English | [中文](README.zh.md)

## Summary

Managed Linux virtual machines, guest desktop control and task continuation for Veyrun. The application owns one VM pool; a Session's immutable workspace identity selects its guest. Host project folders are refused.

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

Autonomous tasks persist checkpoints outside the model context. A final progress reply continues execution until `vm_task complete`; `wait_login` displays the existing human-question interface and resumes after confirmation. Identical action/outcome cycles and repeated replies without execution pause the task. Both modes preserve truncated responses and their `max-tokens` turn outcome, then queue a new turn through normal compaction to continue the unfinished answer. `outputRetryLimit` defaults to two continuations per human message; exhausting it leaves the limit visible and pauses autonomous work. Truncated tool calls are never executed. Check model context and output settings if recovery fails. A new human message starts another attempt. Temporary model transport failures have bounded retries; authentication failures remain visible. Recovery activates interrupted running or waiting Sessions on application restart. Explicit user cancellation remains stopped.

Guest operations are serialized per VM, so different conversations do not send simultaneous mutating actions. Screenshot metadata comes from the captured foreground frame; input can reject a changed foreground or display size. Errors do not imply that a command rolled back. Inspect the guest before retrying actions whose outcome is uncertain.

## Model Experience

### Guest tools

#### What the model sees

The model sees `vm_shell`, `vm_terminal`, `vm_computer` and `vm_task`, plus the preset's normal planning tools. Commands run as root in the bound guest. Screenshots consume image context; structured browser and accessibility output reduces that cost. Checkpoints do not replace the Session log or DSH compaction.

#### Token effect

Tool schemas and execution results consume ordinary conversation context; screenshots also consume image context.

#### KV Cache effect

Tool schemas and mode instructions are stable within the Session. Progress notices, tool results and screenshots append to the durable conversation and may trigger normal DSH compaction.

## Known Limitations and Deferred Work

- Image recognition and task completion depend on the configured model. Current end-to-end guest verification covers the existing Apple Silicon Kali VM, not every Linux application or Windows host. No multi-year endurance claim is made. A stopped host cannot execute tasks; recovery begins when the application is running again. Desktop preview currently shares the guest action queue and can wait behind a long command. Use the persistent terminal for long-running installations.


### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
