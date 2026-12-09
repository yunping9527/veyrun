# Agent Note: Normalize equivalent supervisor verdict fields

Status: implemented

English | [中文](2026-12-08-supervisor-verdict-normalization.zh.md)

## Problem

A local supervisor can return valid JSON with a list of next steps and copied evidence records. Rejecting these equivalent field representations consumes a correction attempt; a later reply can become oversized, time out or contain invalid JSON, ending the task with `VM_SUPERVISION_FAILED` despite an interpretable first verdict.

## Decision

The supervisor input boundary joins string-list instructions and extracts integer sequence numbers from evidence objects. An explicit evidence kind must be `result`; copied text and status fields never become observations. The canonical durable verdict remains a string instruction and integer evidence list. Existing checks still require citations to supplied guest results and successful verification for completion. The logged raw response preserves the original representation.

The supervisor prompt includes a compact canonical example with task-neutral placeholders and directs the model to avoid copying record bodies. Concrete example instructions can be mistaken for task requirements by a local model. Invalid syntax, unsupported fields and invalid citations retain bounded correction and visible failure.

## Alternatives considered

**Reject every representation change.** A syntactic difference triggers another model call even when the instruction and citation identity can be preserved exactly.

**Repair incomplete JSON or trust copied evidence.** Guessing missing syntax or treating copied status as observed success can accept a decision the model did not produce or the guest did not verify.

## Consequences

The accepted model wire format expands while persisted verdict types and evidence authority remain unchanged. This removes avoidable format failures; it does not resolve incorrect plans, nonexistent controls or persistent invalid model output. Regression fixtures exercise recovery through the real Agent loop without replaying a user's task against external systems.
