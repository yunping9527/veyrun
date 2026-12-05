# Veyrun

[简体中文](README.md) · [English](README.en.md)

**v0.2.0 preview · Source available for noncommercial use** · [Downloads](https://github.com/yunping9527/veyrun/releases) · [Validation](docs/en/validation.md) · [Issues](https://github.com/yunping9527/veyrun/issues)

Veyrun is a local AI workspace for Apple Silicon Macs running macOS 26 or newer, available on the web and as a macOS desktop app. Agents use a desktop, browser, files and a root terminal inside independent Debian or Kali Linux VMs. Connect local Ollama, an OpenAI-compatible API, Codex CLI or Cursor CLI.

The service listens on `127.0.0.1`. No remote application server is required. Chat and autonomous tasks have the same system tools.

## Quick start

The offline desktop package includes pinned Node, QEMU, firmware, OpenSSL and Debian / Kali images. No Homebrew or additional runtime installation is needed. First launch verifies and prepares both systems and starts Debian; configure your model to begin.

Download both `.dmg.part*` files, their `.parts.sha256` file and `Open-Veyrun-Installer.command` from the same [GitHub Release](https://github.com/yunping9527/veyrun/releases) into one folder. Run the command file to verify and restore the complete DMG, or use the terminal steps in [installation](docs/en/installation.md). Splitting only affects the download; the app still contains its runtime and both systems.

Source web runs require QEMU, OpenSSL and Node.js 24+:

```sh
brew install node qemu openssl
npm ci
./start-veyrun.command
```

Open <http://127.0.0.1:4318>, or run `npm start`.

1. In Settings → Virtual machines, start an existing VM or create one from custom Debian / Kali. The limit is five VMs in total.
2. Configure an API or subscription tool under Models. Screenshot input turns on when image support is confirmed.
3. Select a VM above the session list and create a task. Its VM binding is fixed after the first message.

Source archives do not contain images or runtime data. See [installation](docs/en/installation.md) to install release images or build them locally. Additional instances require templates matching the current application version.

## macOS desktop app

Drag **Veyrun.app** from the DMG into Applications. The offline app bundles Node, QEMU 11.1.4, firmware, OpenSSL 3.6.5 and matching Linux images. No separate Node, QEMU, OpenSSL or manual image import is required. The app reuses an existing web service, or starts its own when needed.

First launch shows preparation progress and supports retry after errors, while preserving existing disks and settings. Later launches reuse verified templates. Two built-in VMs are already registered. Users supply model credentials or subscription authorization; subscription CLIs remain optional separate installations.

Native menus open the browser, settings, data folder and custom image installer. Closing the window leaves the app and tasks running. Quit Veyrun stops a service started by the app; a reused web service is unaffected.

```sh
npm run desktop
npm run desktop:dist
```

Builds are written to `dist/desktop/`. Local builds use ad-hoc signing and are not Developer ID signed or notarized. First launch may require manual approval under System Settings → Privacy & Security.

## Languages and mobile web

English and Simplified Chinese are supported. Web follows browser preferences; desktop follows macOS preferred languages. Unsupported languages fall back to English. Settings → General → Language supports manual selection and system defaults. User messages, model responses, session names and files retain their original content.

The responsive web UI supports phones, tablets, safe areas, touch and virtual keyboard viewport changes. Mobile layout does not expose the service to your LAN or the internet: it remains local by default.

## Features

- **System control:** automatic Xfce login, passwordless root commands and interactive terminal, actual foreground screenshots, keyboard/mouse, AT-SPI controls, Chromium, filesystem access, CJK fonts and host IME text input.
- **Task modes:** per-turn chat step limits and follow-up messages; autonomous tasks have no overall step limit, with no-progress loop detection, persistent waits, retries and requests for human assistance.
- **Models:** local/remote APIs, Codex / Cursor subscriptions, Auto or specific models, reasoning effort when supported, image detection and streaming activity.
- **Context:** checkpoint compaction, recent action receipts, historical recall, context overflow retries and uncertain-result verification.
- **Sessions:** search, groups, renaming, archives, multiple selection and batch actions. Archived sessions are managed in Settings.
- **Independent instances:** separate disks, keys and settings. One task runs per VM at a time; different VMs can run separately within host memory limits.
- **Files:** browse the entire guest filesystem; uploads/downloads are limited to 100 MB per file. Output is `/home/robot/output` on Debian and `/home/veyrun/output` on Kali.

## Data and releases

Source runs use `.local/data/`. Installed apps use `~/Library/Application Support/Veyrun/data/`, preserved across application upgrades. Override with `ROBOT_DATA_DIR`. Never publish keys, subscription logins, SQLite databases, writable VM disks or logs.

Prepared images are already compressed QCOW2. The packaging script splits them and writes SHA-256 manifests; the installer verifies and assembles them automatically. Publish source, the offline desktop installer and system images separately. The offline installer already contains the images and is approximately 4 GB. Source users can still download images separately. The DMG exceeds 2 GiB, so GitHub Releases provides verified download parts with a restore script.

```sh
npm run images:package
npm run images:install -- /path/to/veyrun-images.json
npm run release:source
npm test
```

See [installation](docs/en/installation.md), [releases](docs/en/releases.md) and [development](docs/en/development.md).

System tools, fresh boots and reboots of both images, Chinese input and real-model desktop/browser tasks have been tested. Correct operation still depends on the model and application; no guarantee covers every application or years of fault-free execution. Keep-awake does not prevent lid sleep, power loss or deliberate shutdown.

Original Veyrun code uses [PolyForm Noncommercial 1.0.0](LICENSE). Commercial use is not permitted; qualifying noncommercial use, study and modification are allowed under the license. This is source-available software, not an OSI-approved open-source license. Third-party software retains its own terms; see [THIRD_PARTY.md](THIRD_PARTY.md).
