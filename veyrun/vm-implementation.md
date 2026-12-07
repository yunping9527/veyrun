# VM workspace and autonomous mode implementation plan

> Execute inline. Preserve existing disks, images, credentials and sessions. Never open a second QEMU writer. The user has authorized the full implementation and local verification.

**Goal:** Present managed virtual machines as workspaces and give standard and autonomous agents complete control inside their bound VM.

**Architecture:** A Veyrun plugin owns VM bindings and guest tools, reusing the existing guest engine. DSH owns sessions, streaming and compaction. Only guest tools are composed into the two product presets; host filesystem and process tools are absent. Internal workspace directories contain identity metadata only.

1. [x] Replace native model selects with the shared DSH menu treatment, including keyboard navigation, current selection and narrow-window layouts.
2. [x] Embed the existing VM runtime and guest profile sources. Add lifecycle ownership, cached readiness, a cross-process backend lock and serialized guest actions.
3. [x] Add a typed VM remote service for listing, configuring, creating, starting and stopping VMs, desktop frames and login-assistance resume.
4. [x] Create one durable workspace identity per VM, refuse sessions outside those identities and bind each session's tools to its VM.
5. [x] Replace directory picking with VM selection; add VM settings and a live desktop view. Hide host paths and permission selection.
6. [x] Compose standard and autonomous presets with VM shell, files, terminal, browser and desktop tools. Preserve full guest permissions in both.
7. [x] Implement autonomous continuation, durable progress, explicit completion, login assistance, cancellation, repeated-failure detection and restart recovery through DSH plugins.
8. [x] Run focused unit, keyless browser and real guest checks. Verify that commands and file writes occur in the guest; screenshots match the foreground and desktop input changes it. Run a short real-model task and a deterministic autonomous-continuation scenario.
9. [x] Build current source, run aggregate checks, inspect light/dark and constrained layouts, open the updated desktop and report verified behavior and limitations.

## Verification

- Artifact build: 8 steps passed; latest Host and Client aggregate checks: 2 passed.
- Focused VM/workspace/model tests: 612 passed. Autonomous lifecycle and restart-supervisor tests: 10 passed. Guest runtime ownership and queue tests: 2 passed. New VM settings, selection, creation-limit and scaled-input component tests: 4 passed.
- GUI regression: 15,467 tests passed and one skipped on the first complete run. Migration-related failures were corrected, then all 18 affected files passed with 171 tests. No unrelated failing checks were dismissed.
- Built model menus: 2 browser cases passed in replay mode, including light/dark, 390px layout, dropdown bounds and Escape. Cordis configuration: 448 files passed; UI locale and export documentation checks passed.
- Real retained Kali: root UID 0, guest file write/read/cleanup, Chromium navigation and title, foreground screenshot at 1280×800, keyboard/URL input and persistent root terminal verified. The QEMU process remained unchanged.
- Actual DSH Desktop with the configured local model: standard guest commands/files completed; autonomous browser task completed explicitly. A login-assistance task persisted through desktop shutdown, resumed its wait after restart, accepted confirmation, executed `LOGIN_RESUME_OK`, and saved a completed checkpoint.
- Existing Kali is the only retained live guest. A second live VM, all third-party applications, Windows hosting and prolonged unattended operation are not validated. The original application, VM disk, credentials and sessions remain intact; no installer or release was published.
