# DSH-based Veyrun implementation plan

> **For agentic workers:** implement one user-testable change at a time, verify it, and let the user test before starting the next change. Execute inline. Preserve the old application's VM disks, credentials and sessions. Use development previews on this Mac and build release installers on remote CI.

**Goal:** Replace the discarded OpenCode prototype with the real DSH Desktop/Web application and migrate Veyrun's VM workflows through its extension points.

**Architecture:** DSH owns the interface, model loop, durable sessions, streaming and compaction. Veyrun owns managed Linux VMs, guest-bound execution, subscription adapters and autonomous-task policy. Host process and filesystem providers must not be advertised as guest tools.

**Tech stack:** Official DeepSeek Harness 0.2.3-alpha.4, Electron, React, TypeScript, Cordis, pinned pnpm, existing QEMU/SSH/guest-desktop runtime.

## Task 1: replace the source foundation

- [x] Clone the official DSH repository on branch `veyrun-dsh`, retain MIT notices and record its revision.
- [x] Stop only the OpenCode preview processes and move the discarded checkout to Trash; retain its small implementation patch separately.
- [x] Install the locked dependencies with a supported Node.js runtime.
- [x] Add `veyrun/development.mjs` and `veyrun/dev.mjs`; launch supported DSH profiles with checkout-owned state.
- [x] Run `node --test veyrun/development.test.mjs` to check installed-profile isolation and explicit data selection: two passed.
- [x] Build with `pnpm run build:artifacts`, then launch `pnpm run veyrun:desktop --skip-build`: all eight artifact steps passed. Official Node 24.22.3 includes the required native headers; Electron and shared-texture addons are prepared. The actual DSH main window was inspected after choosing “Set up later” in onboarding, using private Veyrun data and no saved model credentials.
- [x] Run `pnpm run build:check` after the artifact build: both Host and Client aggregate checks passed. Development-state isolation tests passed again.

## First customization: remove product account login

- [x] Open Desktop directly without a product account or configured API key.
- [x] Disable product account services, onboarding, account model routes, notifications and account-linked telemetry in the Desktop/Web composition; preserve the shared Settings button and API-key providers.
- [x] Verify fresh-profile startup without an account or API key, direct Settings access, model configuration and custom API provider fields in the actual desktop application. Native startup tests passed; the full GUI regression passed with 15,541 tests and one skip. The updated development desktop is open for user testing.

## Second customization: API and subscription connections

- [x] Separate API and subscription settings while retaining provider drafts.
- [x] Connect local Codex/Cursor CLI status, browser login, model listing and persisted preferences through DSH extension points.
- [x] Verify the assembled desktop settings in light/dark and desktop/narrow layouts; API and subscription drafts survive tab switches, and signed-out auto preferences save. The full GUI regression passed with 15,544 tests and one skip; focused coverage passed with 534 tests, built subscription replay and 17 Chromium API settings cases passed. Real Cursor auto inference completed a DSH tool/result round trip. Codex remains signed out in the isolated development profile, so its authenticated inference has not been tested.

## Task 2: bind workspaces and tools to managed VMs

- [x] Add a Veyrun plugin with persisted workspace-to-VM bindings; replace project creation with selection from VM management.
- [x] Migrate the existing VM lifecycle without copying active disks or starting duplicate writers.
- [x] Route shell, filesystem, screenshots and desktop input to the bound guest through DSH providers and tools.
- [ ] Verify two distinct VM bindings, real root command output, current foreground screenshots, input and cancellation through the assembled application.

## Task 3: models, subscriptions and autonomous tasks

- [x] Migrate Cursor/Codex CLI adapters and local-model discovery as DSH model providers; preserve image-input capability and reasoning settings.
- [x] Implement autonomous continuation through DSH lifecycle plugins, with durable progress, cancellation, loop detection and a login-assistance resume action.
- [x] Verify multi-step tasks and continuation after a tool error; distinguish model decisions from transport/execution failures.

Current guest acceptance covers the retained Kali VM. A real local model completed guest file/command and browser tasks, then resumed a login-assistance wait after a desktop restart and finished with `LOGIN_RESUME_OK`. Unit checks cover host-folder rejection, serialized guest actions, repeated-outcome pause, transient request retries and user cancellation. The deleted Debian guest has not been recreated; a second live VM and long-duration unattended operation remain unverified.

## Task 4: replacement acceptance and release

- [ ] Migrate representative sessions and configuration into isolated copies, checking original data remains readable.
- [ ] Test Desktop/Web, VM management, guest tools, model sources and autonomous tasks before replacing the old application.
- [ ] Build installers remotely and verify published artifacts before updating downloads or removing the original project.

## Conversation modes, remote control and cleanup

- [x] Project saved conversation modes into sidebar rows without retaining every Session; distinguish standard and autonomous using blue and purple badges and eight locales. Focused workspace tests passed (173 tests).
- [x] Vendor the compatible official Agents Anywhere DSH bridge and Connector, retaining upstream notices and a pinned revision. Install through Desktop's plugin manager without bypassing profile ownership or compatibility checks.
- [x] Verify the assembled remote-control panel, a running Connector, successful model/permission RPC calls and session inventory synchronization. A phone-originated message has not been tested.
- [x] Archive the previous uncommitted source privately, verify 48 obsolete release copies against GitHub sizes and SHA-256 digests, then remove those copies and obsolete dependencies/reference source. Approximately 4 GB reclaimed; active VM data remains in place.
- [ ] Publish this source branch after the applicable checks; do not overwrite the unrelated previous implementation's main branch or old installer downloads.
