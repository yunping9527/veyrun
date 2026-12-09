# Agent Note: VM terminal interface and explicit task recovery

Status: implemented

English | [中文](2026-12-08-vm-terminal-and-retry.zh.md)

## Problem

Command-driven guest work incurs unnecessary desktop overhead. A failed task also needs a visible recovery action that retains its conversation and objective without silently repeating operations.

## Decision

The VM interface selector changes the display manager and boot target on the existing guest. It shares the disk and files across both interfaces. The runtime serializes mode changes with Agent operations, persists only verified selections, attempts rollback after failure, and publishes the effective mode through the logged system prompt. Terminal mode rejects image capture and graphical input at execution; structured browser actions use separate headless Chromium state.

The operator terminal owns a separate root SSH PTY through an authenticated duplex Remote. Its view lifetime closes that shell without consuming the Agent's persistent terminal. Both directions propagate errors and cancellation; terminal input and resize messages are bounded.

Explicit goal retry preserves the Session and goal identity, resets failed recovery counters, and re-enters the existing goal continuation mechanism. Ordinary failed-generation retry uses the existing Session retry admission. Both paths expose a labeled action with pending feedback. Loading a failed task never starts a retry.

## Alternatives considered

**Hide the desktop preview only.** This leaves graphical services running and does not reduce guest overhead or establish command-only capabilities.

**Use the Agent terminal for operator input.** Shared prompts and foreground jobs would let manual input consume or interrupt the Agent's command stream.

**Replay failed tool calls.** A failed response can follow a successful side effect. Continuing from committed history lets the model inspect current guest state before another operation.

## Consequences

Switching to terminal mode closes graphical applications and affects all conversations bound to that VM. Desktop website logins are separate from the headless browser profile. Closing the terminal pane closes the operator shell; ongoing jobs belong in the Agent persistent terminal. Retry clears recovery state, preserves history, and does not guarantee that a persistent model or environment failure is resolved.
