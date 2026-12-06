# Install Veyrun

[中文](../zh-CN/installation.md) · [English](installation.md) · [Home](../../README.en.md)

## Offline desktop app (recommended)

The current offline build supports Apple Silicon Macs running macOS 26 or newer, with ARM64 guests. Node, QEMU 11.1.4, firmware, OpenSSL 3.6.5, runtime libraries and both custom Debian / Kali images are included.

Download `Veyrun-0.3.0-preview.1-macOS-Downloader.zip` from the [v0.3.0 release](https://github.com/yunping9527/veyrun/releases/tag/v0.3.0-macos-preview.1), unzip it and run `Open-Veyrun-Installer.command`. It downloads the required parts, verifies them and restores the complete DMG. You can also run `zsh Open-Veyrun-Installer.command` in Terminal. Correct existing parts are reused, corrupt parts are downloaded again, and a different existing DMG is never overwritten. Downloading requires internet; environment initialization after restoration works offline.

1. Open `Veyrun-version-arm64-offline.dmg` and drag Veyrun.app into Applications.
2. Start the app. First launch shows progress while verifying components, installing both images, registering the built-in VMs and starting Debian.
3. Configure a model API or authorize a subscription tool. Start Kali with one click in VM settings when needed.

No Homebrew, Node, QEMU, OpenSSL installation or separate image download/import is needed. Subscription CLIs remain optional separate installations with their own login. Direct API use needs no CLI. Environment preparation works offline; model calls and website visits use networking according to your settings.

First launch copies about 2.79 GiB of images. Keep at least 16 GiB free for installation and initial disks; additional VMs, applications and task files need more. Later launches reuse verified templates. Interrupted setup can be retried. Different existing image content is never overwritten, and existing disks and settings are preserved.

The current remotely built installer uses ad-hoc signing, without Apple Developer ID signing or notarization. macOS may block downloaded packages. For a trusted test build, follow macOS instructions in Privacy & Security to allow opening. Public releases should use Developer ID signing and notarization.

Closing the window leaves the app and tasks running. Quit Veyrun stops only its own backend. A reused web service stays running. View → Open in browser opens the same workspace. When an existing web service is detected, desktop uses that service and data without changing its runtime. Stop the web service first when verifying standalone offline operation.

## Source web version

Source web runs need host Node.js 24+, QEMU and OpenSSL. From the project directory:

```sh
brew install node qemu openssl
```

```sh
npm ci
npm run images:install -- /downloads/veyrun-images.json
./start-veyrun.command
```

Open <http://127.0.0.1:4318>. Alternatively, `npm start` runs in the foreground; avoid starting a second service on the same port. `npm run desktop` launches the development desktop app.

## Data and storage

- Source runs store data in the project's `.local/data/`.
- Installed apps default to `~/Library/Application Support/Veyrun/data/`, retained across app upgrades.
- When reusing a service, desktop uses that service's data directory. The native menu opens the actual directory.
- Override the location with `ROBOT_DATA_DIR`; other processes must use the same setting when needed.

Both image downloads total approximately 2.79 GiB. Installation needs temporary space, plus room for independent writable VM disks, task files and logs. Virtual disks grow with actual writes; virtual capacity is not immediate host disk usage. Never remove a live base image: existing disks may depend on its QCOW2 backing chain.

Missing parts, checksum errors or incompatible versions stop installation. Download all files from the same release and retry. The installer does not overwrite an existing image with different content.

## Languages and mobile layout

Web follows browser language preferences, while desktop follows macOS. English and Simplified Chinese are supported; other languages fall back to English. Override in Settings → General → Language.

Mobile web uses the same responsive interface with phone, tablet and touch support. The service still listens only on `127.0.0.1`. Access from another device needs a separately designed secure connection; responsive layout does not expose a network service.

## Build images locally

Building downloads official packages and runs an isolated build VM. It takes more time and storage than installing release images:

```sh
node scripts/build-debian-image.mjs
node scripts/build-kali-image.mjs
```

Never seal or clean a user VM disk. The builders refuse to overwrite an existing base image of the same version.
