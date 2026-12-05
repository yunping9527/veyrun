# Validation and limitations

[简体中文](../zh-CN/validation.md) · [Home](../../README.en.md)

This is the validation scope for the v0.2.0 preview on Apple Silicon and macOS 26. Passing these checks does not establish that every application, website or task works without failure.

## Verified

- All 59 automated tests passed, covering scheduling, context compaction, retries, no-progress loops, uncertain action results, image input, session management and VM isolation.
- Both custom Debian and Kali images were independently booted and rebooted. Root commands, 1280×800 screenshots and VNC display were checked.
- Direct tool checks included foreground capture, clicks, dragging, scrolling, modal windows, interactive terminals, Ctrl+C, UTF-8 files, Chinese fonts and IME events.
- Real-model tasks have saved files in Mousepad, filled and searched browser forms, downloaded and read files, run root commands and captured screenshots. These are specific successful cases rather than exhaustive coverage.
- Desktop checks covered isolated initialization, included runtime components, reused services, window closing, app-owned service shutdown and interrupted setup retries.
- Chinese, English, dark mode, desktop, tablet and 390px / 320px mobile layouts were checked. Mobile checks primarily used browser emulation.

## Limitations

- The desktop build currently requires Apple Silicon and macOS 26+. It has not been tested on a second clean physical Mac. Intel and older macOS are unsupported.
- Third-party applications, websites and host input methods have not been exhaustively tested. Model decisions, changing pages, permission dialogs and service errors can still cause failures.
- Autonomous tasks have no overall step cap, and use checkpoints, retries and loop detection. Months or years of uninterrupted execution have not been verified. Sleep, lid closure and power loss can interrupt execution.
- The app uses ad-hoc signing without Apple Developer ID signing or notarization. Manual approval may be needed on first launch.
- The service binds to `127.0.0.1`. A mobile layout does not provide remote phone access.
- Users install local models themselves. Remote providers receive task content and enabled screenshots. Subscription CLIs require separate installation and sign-in. Model image support and reasoning controls vary.

When reporting a bug, include the application version, macOS / chip, model, reproduction steps, and expected versus actual behavior. Remove credentials, accounts and private file contents from logs and screenshots first.

## Public demo run

An isolated data directory, fresh Debian VM and Cursor Auto completed opening the Debian website, clicking Why Debian, taking screenshots and producing English summaries. A separate local-webpage task wrote its file but became blocked after four invalid model actions; browser-button verification did not complete. Progress was retained. This is a known preview limitation. The public GIF edits actual screenshots and omits waiting time.

Before distribution, both prepared images were mounted read-only and checked across home directories, configuration, temporary files, logs and login files. The checked personal username markers and nonempty login-key/browser-history files were absent. Personal directory names were removed from bundled Homebrew metadata. The source excludes local runtime data.
