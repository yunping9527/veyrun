# Usage guide

[中文](../zh-CN/usage.md) · [English](usage.md) · [Home](../../README.en.md)

Choose a Linux machine prepared for AI, connect a model and give the agent a task. The workspace and VMs run locally. Remote models, subscription tools and websites accessed during tasks still require a network connection.

## Desktop: install, then connect a model

The offline app includes the runtime and custom Debian / Kali images. First launch verifies and prepares the environment, without manual VM setup, Linux installation, SSH configuration or Node / QEMU installation. API users configure an endpoint, key and model; local-model users configure an endpoint and model; subscription users separately install and authorize the relevant CLI. See [installation](installation.md).

## Choose a task mode

| Mode | Interaction | Best suited to |
| --- | --- | --- |
| Autonomous | Set a goal at creation, then follow status and results | Letting the agent choose its steps and keep working |
| Chat | Send follow-up messages and revise instructions through the composer | Working through a task conversationally |

Autonomous tasks have no preset total step limit. Context compaction, checkpoints, retries and no-progress detection support continued execution. Completion, persistent lack of progress or a need for human help leads to the corresponding state; this is not a promise of success on every task or uninterrupted operation forever. Chat tasks have per-turn step limits and accept further messages for another turn.

Both modes use the same VM tools. Autonomous mode does not add system permissions, and chat mode retains desktop and root terminal access.

## Choose the agent's computer

Select a VM above the session list before creating a session. The binding becomes fixed after its first message. Switching VMs shows that machine's sessions.

Built-in custom Debian and Kali templates support up to five independent instances through Settings → Virtual machines. Each has its own disk, files and configuration. Each VM runs one task at a time, subject to host resources.

The agent can capture the actual foreground screen, use keyboard, mouse and application controls, access files, and run root commands or an interactive terminal. It can combine programmatic interfaces with graphical interaction. System components provide the operation channels; the model chooses the actions.

## Connect a model or subscription tool

| Connection | Requirements | Configuration |
| --- | --- | --- |
| Codex subscription tool | Available Codex CLI and account authorization | Subscription tools under Models |
| Cursor subscription tool | Available Cursor CLI and account authorization | Subscription tools under Models |
| Remote API | OpenAI-compatible endpoint, key and model | API under Models |
| Local model | Running Ollama or a compatible service | API under Models |

Subscription integrations call the official CLIs, which handle model access and account allowances. Veyrun does not convert a subscription into a general API or guarantee shared desktop and CLI credentials. Install the CLI separately and follow detection and sign-in prompts in settings.

Use a tool's default model or select an available model in model settings. Reasoning effort depends on tool and model support. The task-area selector switches between an API and subscription tools; specific subscription models are configured in model settings.

Screenshot input is enabled by default when image support is confirmed. A model or tool without image input cannot directly interpret desktop screenshots; other supported tools and text results remain available.

## Start and inspect the result

1. Start the VM and confirm its desktop is visible.
2. Select a configured model connection.
3. Create an autonomous or chat task, including the goal, expected output and completion criteria.
4. Follow execution status, the VM desktop and files. Respond when assistance is requested.

Examples include opening a website and organizing public information, installing and using software in the VM, or creating local files and checking the result. Specify output formats and save locations so completion is easier to assess.

The file panel browses the guest filesystem. Sessions support search, renaming, groups, archives and batch actions; archived sessions are managed in settings. Closing the desktop window leaves tasks running, while quitting the app, shutting down or system sleep affects execution.

[Installation and image restoration](installation.md) · [Validated capabilities and limits](validation.md)

## Appearance

Choose Light, Dark or System in Settings → General → Appearance. The preference is saved locally across launches and synchronized with native desktop window colors. System mode follows operating system appearance changes.
