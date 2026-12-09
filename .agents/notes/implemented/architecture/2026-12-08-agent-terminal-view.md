# Agent Note: Follow actual Agent terminal output

Status: implemented

English | [中文](2026-12-08-agent-terminal-view.zh.md)

## Problem

An independent operator shell stays blank while the Agent executes through another PTY or one-shot SSH commands. Reusing the model's consuming output buffer would let a viewer hide output from the executor.

## Decision

The guest engine mirrors actual command and PTY bytes into a bounded in-memory history for each VM and Session. Persistent PTY output remains observable between model reads. The read-only Remote checks the conversation's VM binding; viewers never send input, resize the PTY, consume model output or own process lifetime. Shell output streams before command completion. Structured browser actions remain in tool cards.

## Alternatives considered

**Open another shell.** Its prompt and state do not show the Agent's commands.

**Share the consuming read buffer or terminal input.** A viewer could steal output, race model input or close ongoing work when the pane unmounts.

## Consequences

Closing a pane detaches only its viewer. Reopening replays recent bytes within configured limits. Backend restart and history eviction discard replay; slow viewers fail visibly and can reconnect without affecting execution. Terminal-view state is transient and adds no model-visible input or persisted Session event.
