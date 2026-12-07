---
kind: upgrade-guide
description: "Veyrun replaces host projects and permission selection with VM-bound conversations."
---

# Virtual machines replace host workspaces

English | [中文](guide.zh.md)

## Change

Veyrun's two task modes are Standard and Autonomous. Both have full access inside their selected Linux VM. The permission selector, host folder picker and host filesystem/process tools are absent. Existing host-folder conversations remain stored but are not displayed as virtual machine conversations.

## Migration

Select a VM above the conversation list before starting a task. Manage its power and hardware in Settings → Virtual machines. Reuse an existing data directory through the local development configuration; never run the old and new backends together. Autonomous mode supports human login confirmation, loop detection, bounded transport recovery and restart recovery. Explicitly stopped tasks stay stopped. See the [VM package](../../../../packages/computer-use/veyrun-vm/README.md) for runtime prerequisites and verification limits.
