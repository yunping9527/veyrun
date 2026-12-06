# Validation and limitations

[简体中文](../zh-CN/validation.md) · [Home](../../README.en.md)

Validation is recorded separately for each release. The original macOS guest-operation results refer to v0.2.0 on Apple Silicon and macOS 26; the Windows preview has its own evidence. Passing these checks does not establish that every application, website or task works without failure.

## macOS v0.3.0 desktop appearance update

[Remote build 47616044801](https://github.com/yunping9527/veyrun/actions/runs/47616044801) passed 66 regression tests and 21 installed-app checks on macOS ARM64. Three subscription CLI integration tests were skipped because the runner has no Codex / Cursor CLI installed; all 69 regression tests passed on the development Mac. Checks include complete DMG verification, installed-app signature, bundled Node and resources, fresh and cached initialization of both images, renderer isolation, VM selection, Light / Dark / System synchronization, chat and subscription menus, a narrow native window, appearance persistence and normal shutdown. All 34 published assets were matched against remote sizes and SHA-256 digests; the 24 download parts reconstructed the original 3,123,657,084-byte DMG. See the release's [check report](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-macos-preview.1/macos-check-report.json) and [build provenance](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-macos-preview.1/build-provenance.json).

The application and UI were updated; guest image content, profile versions and runtime are verified copies of v0.2.0. This run did not re-test all guest operations or model tasks, and no second fresh physical Mac was used. Release screenshots contain only an empty CI workspace. The installer remains ad-hoc signed and not Apple-notarized.

## Windows x64 experimental preview

[Windows CI run 47553966908](https://github.com/yunping9527/veyrun/actions/runs/47553966908) passed 38 integration checks on a Windows virtual runner. Both amd64 Linux systems booted under TCG, and passed root commands, Chinese fonts, complete desktop capture, terminal input/output, browser interactions, third-party editor focus and Chinese input/save, pointer movement, concurrent HTTPS requests, proxy reconnection and shutdown. The installer passed silent install in a path with spaces and Chinese characters, installed workspace startup with both systems present, normal application exit, and uninstall preserving the workspace database. The matching source has 61 passing regression tests.

**No physical Windows PC was tested.** Physical WHPX acceleration, real-model Windows tasks and long unattended Windows runs remain unverified. This preview supports API models; Windows Codex / Cursor subscription adapters are unavailable. See the [Windows guide](windows-preview.md) and the release's `windows-check-report.json`.

## Verified

- All 59 automated tests passed, covering scheduling, context compaction, retries, no-progress loops, uncertain action results, image input, session management and VM isolation.
- Both custom Debian and Kali images were independently booted and rebooted. Root commands, 1280×800 screenshots and VNC display were checked.
- Direct tool checks included foreground capture, clicks, dragging, scrolling, modal windows, interactive terminals, Ctrl+C, UTF-8 files, Chinese fonts and IME events.
- Real-model tasks have saved files in Mousepad, filled and searched browser forms, downloaded and read files, run root commands and captured screenshots. These are specific successful cases rather than exhaustive coverage.
- Desktop checks covered isolated initialization, included runtime components, reused services, window closing, app-owned service shutdown and interrupted setup retries.
- Chinese, English, dark mode, desktop, tablet and 390px / 320px mobile layouts were checked. Mobile checks primarily used browser emulation.

## Limitations

- The macOS v0.2.0 desktop build requires Apple Silicon and macOS 26+. It has not been tested on a second clean physical Mac. Intel Macs and older macOS are unsupported.
- Third-party applications, websites and host input methods have not been exhaustively tested. Model decisions, changing pages, permission dialogs and service errors can still cause failures.
- Autonomous tasks have no overall step cap, and use checkpoints, retries and loop detection. Months or years of uninterrupted execution have not been verified. Sleep, lid closure and power loss can interrupt execution.
- The app uses ad-hoc signing without Apple Developer ID signing or notarization. Manual approval may be needed on first launch.
- The service binds to `127.0.0.1`. A mobile layout does not provide remote phone access.
- Users install local models themselves. Remote providers receive task content and enabled screenshots. Subscription CLIs require separate installation and sign-in. Model image support and reasoning controls vary.

When reporting a bug, include the application version, macOS / chip, model, reproduction steps, and expected versus actual behavior. Remove credentials, accounts and private file contents from logs and screenshots first.

## Public demo run

An isolated data directory, fresh Debian VM and Cursor Auto completed opening the Debian website, clicking Why Debian, taking screenshots and producing English summaries. A separate local-webpage task wrote its file but became blocked after four invalid model actions; browser-button verification did not complete. Progress was retained. This is a known preview limitation. The public GIF edits actual screenshots and omits waiting time.

Before distribution, both prepared images were mounted read-only and checked across home directories, configuration, temporary files, logs and login files. The checked personal username markers and nonempty login-key/browser-history files were absent. Personal directory names were removed from bundled Homebrew metadata. The source excludes local runtime data.
