# Veyrun

<p><img src="desktop/icon.png" width="64" alt="Veyrun"></p>

[![Tests](https://github.com/yunping9527/veyrun/actions/workflows/test.yml/badge.svg)](https://github.com/yunping9527/veyrun/actions/workflows/test.yml)

[简体中文](README.md) · [English](README.en.md)

**macOS v0.3.0 preview · Windows experimental preview · Source available for noncommercial use** · [Downloads](https://github.com/yunping9527/veyrun/releases) · [Validation](docs/en/validation.md) · [Issues](https://github.com/yunping9527/veyrun/issues)

**Give AI a task—and a computer it can actually operate.**

Veyrun lets AI carry out tasks inside a local, customized Linux VM: operate applications, browse websites, install tools and run commands, with results saved on that machine. Watch its desktop and execution status, and connect your existing Codex or Cursor subscription tools.

Available on the web and as a desktop app for **Apple Silicon Macs running macOS 26+**, with a separate [Windows 11 x64 experimental preview](#windows-experimental-preview). The workspace and VMs run locally, with no remote application server to deploy. Choose a local model, a remote API or a subscription tool; the Windows preview currently supports APIs only.

## Four core capabilities

### 1. Autonomous execution that keeps the task moving

Give the agent a goal. It observes the environment, chooses and executes its next action, then uses the result to continue. Autonomous tasks have no preset total step limit. Context compaction, checkpoints, error retries and no-progress loop detection support sustained tasks without requiring instructions for every operation.

Follow execution status and results as it works. The agent can request help with human-only steps such as sign-in or verification, and stops when persistent lack of progress is detected. Chat tasks support ongoing messages and revised instructions. Both modes have the same VM operation tools.

### 2. A complete Linux environment customized for AI operation

Built-in **Debian and Kali Linux** images include system configuration and integrated control components. They enter the desktop automatically and provide passwordless root commands, without a manual OS installation for each machine. Agents operate inside independent VMs.

- **See the desktop and use graphical apps:** capture the actual foreground screen and interact through screenshots, keyboard, mouse and application controls.
- **Use terminal and system tools:** execute commands, install software, read and write files, and manage processes, combining programmatic interfaces with desktop interaction.
- **Keep a persistent machine:** installed apps, working files and environment configuration live on independent disks. Users can watch the desktop and assist when needed.

The customization uses stock Linux kernels and focuses on system provisioning, desktop control interfaces and agent tools. It gives the model complete operation channels; correct decisions still depend on the model and application. See the [validation scope](docs/en/validation.md).

### 3. Connect Codex / Cursor subscriptions, APIs or local models

Alongside API endpoints and keys, connect an authorized subscription account through **Codex CLI or Cursor CLI**. The subscription tool supplies model access while Veyrun dispatches actions to the VM. No separate model API key is needed for these integrations. Available models, allowances and permissions depend on the tool and account.

Model settings include tool detection, sign-in, connection status and model selection, plus reasoning effort where supported. Subscription CLIs require separate installation and authorization; a desktop login does not always authorize its CLI. Local Ollama and OpenAI-compatible APIs are also supported. Screenshot input is enabled by default when image support is confirmed.

### 4. Install one desktop app; the environment prepares itself

**No manual VM software installation, Linux setup, SSH configuration or dependency assembly.** The offline macOS app bundles Node, QEMU, firmware, OpenSSL and both custom system images. First launch verifies components, prepares images, registers the VMs and starts the default Debian machine. View the desktop, manage tasks and access files from the app.

For an API, supply the service endpoint, API key and model. For a local service, enter its endpoint and model. For subscriptions, install and authorize the Codex or Cursor CLI. Veyrun handles the machine environment; you choose the model connection.

See the [usage guide](docs/en/usage.md) to choose a task mode, connect a model and start working.

## See it in action

![Veyrun workspace: an agent browsing Debian inside a VM](docs/assets/workspace-en.jpg)

![Real-model browser task and interface walkthrough](docs/assets/demo.gif)

Captured using an isolated, empty data directory and a fresh VM. The GIF edits real UI screenshots and omits waiting time; it shows Cursor Auto actually opening the Debian website, taking a screenshot and finishing its reply. All sessions and files are demo data. No host desktop or personal accounts are shown. One successful example does not guarantee success on other tasks.

## Desktop downloads

**Apple Silicon · macOS 26+ · v0.3.0 preview**

**[Download the macOS installer downloader](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-macos-preview.1/Veyrun-0.3.0-preview.1-macOS-Downloader.zip)** · [All release files](https://github.com/yunping9527/veyrun/releases/tag/v0.3.0-macos-preview.1)

Unzip and run `Open-Veyrun-Installer.command`. It downloads all parts, verifies and combines them into the complete DMG, then opens the installer. Alternatively, type `zsh ` in Terminal, drag the script into Terminal and press Return. It uses only tools included with macOS.

The complete installer is approximately 3.1 GB and includes both systems and the runtime. Bring your own model configuration. First launch may require manual approval in macOS Privacy & Security. See [installation steps](docs/en/installation.md) and [release checksums](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-macos-preview.1/SHA256SUMS).

## Quick start

The offline desktop package includes pinned Node, QEMU, firmware, OpenSSL and Debian / Kali images. No Homebrew or additional runtime installation is needed. First launch verifies and prepares both systems and starts Debian; configure your model to begin.

Use the downloader above to obtain and verify the installer. See [installation](docs/en/installation.md) for details. The offline app includes its complete runtime.

macOS source web runs require QEMU, OpenSSL and Node.js 24+:

```sh
git clone https://github.com/yunping9527/veyrun.git
cd veyrun
brew install node qemu openssl
npm ci
./start-veyrun.command
```

Open <http://127.0.0.1:4318>, or run `npm start`.

1. In Settings → Virtual machines, start an existing VM or create one from custom Debian / Kali. The limit is five VMs in total.
2. Configure an API or subscription tool under Models. Screenshot input turns on when image support is confirmed.
3. Select a VM above the session list and create a task. Its VM binding is fixed after the first message.

Source archives do not contain images or runtime data. See [installation](docs/en/installation.md) to install release images or build them locally. Additional instances require templates matching the current application version.

## Windows experimental preview

**Windows 11 · Intel / AMD x64 · Not tested on a physical Windows PC**

[Download the Windows preview downloader](https://github.com/yunping9527/veyrun/releases/download/v0.3.0-windows-preview.1/Veyrun-Windows-Experimental-Downloader.zip) · [All Windows release files](https://github.com/yunping9527/veyrun/releases/tag/v0.3.0-windows-preview.1) · [Installation, acceleration and limitations](docs/en/windows-preview.md)

Bundles separately built x86_64 Debian / Kali Linux guests and a native Windows runtime. Unzip the release's Windows downloader and double-click its CMD file to download and verify the installer. WHPX acceleration requires Windows Hypervisor Platform; slower software emulation is attempted when it is unavailable.

Publication requires automated checks on a Windows virtual runner. No physical PC has been tested. **Use model APIs in this first build; Windows Codex / Cursor subscription adapters are not yet supported.** The installer is unsigned. Keep at least 25 GiB free. The updated macOS download is linked above.

## macOS desktop app

Drag **Veyrun.app** from the DMG into Applications. The offline app bundles Node, QEMU 11.1.4, firmware, OpenSSL 3.6.5 and matching Linux images. No separate Node, QEMU, OpenSSL or manual image import is required. The app reuses an existing web service, or starts its own when needed.

First launch shows preparation progress and supports retry after errors, while preserving existing disks and settings. Later launches reuse verified templates. Two built-in VMs are already registered. Users supply model credentials or subscription authorization; subscription CLIs remain optional separate installations.

Native menus open the browser, settings, data folder and custom image installer. Closing the window leaves the app and tasks running. Quit Veyrun stops a service started by the app; a reused web service is unaffected.

Use `npm run desktop` for source development previews. Release installers are built and uploaded by the [remote macOS workflow](https://github.com/yunping9527/veyrun/actions/workflows/macos-preview.yml), without uploading large packages from a development workstation. See [packaging guidance](docs/en/releases.md).

Settings → General → Appearance offers Light, Dark and System themes, saved and synchronized with native windows. The app is ad-hoc signed and is not Developer ID signed or notarized. First launch may require manual approval under System Settings → Privacy & Security.

## Languages and mobile web

English and Simplified Chinese are supported. Web follows browser preferences; desktop follows the system preferred languages. Unsupported languages fall back to English. Settings → General → Language supports manual selection and system defaults. User messages, model responses, session names and files retain their original content.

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

Source runs use `.local/data/`. Installed apps use `~/Library/Application Support/Veyrun/data/` on macOS and `%APPDATA%\Veyrun\data` on Windows, preserved across application upgrades. Override with `ROBOT_DATA_DIR`. Never publish keys, subscription logins, SQLite databases, writable VM disks or logs.

Prepared images are already compressed QCOW2. The packaging script splits them and writes SHA-256 manifests; the installer verifies and assembles them automatically. Publish source, the offline desktop installer and system images separately. The offline installer already contains the images and is approximately 3.1 GB. Source users can still download images separately. The DMG exceeds 2 GiB, so GitHub Releases provides verified download parts with a restore script.

```sh
npm run images:package
npm run images:install -- /path/to/veyrun-images.json
npm run release:source
npm test
```

See [installation](docs/en/installation.md), [releases](docs/en/releases.md) and [development](docs/en/development.md).

System tools, fresh boots and reboots of both images, Chinese input and real-model desktop/browser tasks have been tested. Correct operation still depends on the model and application; no guarantee covers every application or years of fault-free execution. Keep-awake does not prevent lid sleep, power loss or deliberate shutdown.

Original Veyrun code uses [PolyForm Noncommercial 1.0.0](LICENSE). Commercial use is not permitted; qualifying noncommercial use, study and modification are allowed under the license. This is source-available software, not an OSI-approved open-source license. Third-party software retains its own terms; see [THIRD_PARTY.md](THIRD_PARTY.md).
