# Third-party components

Veyrun's original application code is available under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use is not permitted under that license. These restrictions apply only to original Veyrun code, not to independently licensed third-party software. No ownership of Debian, Kali Linux, Linux, QEMU, Electron or model providers is claimed.

| Component | License / notices | Use |
| --- | --- | --- |
| Electron, Node.js and Chromium | Electron's MIT license and bundled third-party notices; Node and Chromium include independently licensed components | Desktop shell and runtime |
| noVNC | MPL-2.0; see `@novnc/novnc` notices | Desktop display |
| Playwright | Apache-2.0 | Guest browser automation |
| ws | MIT | Local WebSocket transport |
| QEMU | GPL-2.0, with independently licensed files and firmware | Separate VM process |
| OpenSSL | Apache-2.0 | Guest provisioning |
| Runtime libraries | Their individual licenses, including GPL, LGPL, BSD and MIT | Bundled QEMU / OpenSSL dependencies |
| Debian / Kali packages | Each package's license and copyright notices | Guest operating systems |

The desktop distribution retains Electron's `LICENSE` and `LICENSES.chromium.html`. Bundled runtime notices, Homebrew receipts and SPDX bills of materials are in `Veyrun.app/Contents/Resources/runtime/licenses/`. Guest package notices are in `/usr/share/doc/` inside each Linux system. Dependency versions are fixed in `package-lock.json` and `desktop/runtime-lock.json`.

## Sources and changes

Veyrun launches QEMU as a separate process and uses stock Linux kernels. Guest customization scripts and control helpers are in [`guests/`](guests/) and [`lib/`](lib/). Runtime relocation and signing are implemented in [`scripts/package-runtime.mjs`](scripts/package-runtime.mjs); these operations change library load paths and signatures rather than QEMU source code.

Upstream source and license locations:

- [QEMU source releases](https://download.qemu.org/), [QEMU license](https://www.qemu.org/docs/master/about/license.html)
- [Homebrew formula sources](https://github.com/Homebrew/homebrew-core); the receipt and SPDX files identify the exact build inputs
- [OpenSSL source](https://www.openssl.org/source/)
- [Electron licenses](https://github.com/electron/electron/blob/main/LICENSE)
- [Node.js notices](https://github.com/nodejs/node/blob/main/LICENSE)
- [noVNC license](https://github.com/novnc/noVNC/blob/master/LICENSE.txt)
- [Playwright license](https://github.com/microsoft/playwright/blob/main/LICENSE)
- [ws license](https://github.com/websockets/ws/blob/master/LICENSE)
- [Debian source packages](https://sources.debian.org/) and [Debian snapshots](https://snapshot.debian.org/)
- [Kali package tracker](https://pkg.kali.org/) and [Kali packaging sources](https://gitlab.com/kalilinux/packages)

Redistribution of third-party binaries is governed by their own licenses, including any corresponding-source requirements. A Veyrun license does not replace those requirements or restrict rights granted by third-party licenses. Source-only releases do not include the runtime binaries, guest images, accounts or user data.

Veyrun is an independent project and is not affiliated with OpenAI, Cursor, Debian or Kali Linux. Users provide their own model credentials and comply with the relevant provider's terms.

## Versioned source indexes

- [Runtime source archives](docs/provenance/runtime-sources.json) list the source URLs, versions and upstream SHA-256 values recorded in Homebrew's SPDX documents. The build recipes are identified in the bundled `INSTALL_RECEIPT.json` records; local account paths are sanitized.
- [Guest binary package inventory](docs/provenance/guest-packages.json) records the exact installed Debian and Kali package versions and their source package names.
- [Guest source downloads](docs/provenance/guest-sources.json) provide the corresponding `.dsc` / original / Debian patch archives and SHA-256 values. All 1,197 recorded source package versions have corresponding source download entries; use the exact recorded version, not the latest branch.

Debian sources can also be retrieved using `apt-get source package=source-version` with the matching `deb-src` repository enabled, or from [Debian Snapshot](https://snapshot.debian.org/). Kali source history is available from its [packaging repositories](https://gitlab.com/kalilinux/packages). Preserve these inventories, licenses and any required corresponding source when redistributing binaries. The noncommercial Veyrun license does not apply to these upstream sources.

The binary release also mirrors the pinned upstream archives as `Veyrun-0.2.0-third-party-sources.tar.partNN`, with `third-party-sources.json` and `third-party-sources.SHA256SUMS`. Download every source part into one folder, verify the part checksums, concatenate the numbered parts in order, then extract the resulting TAR. These are development and redistribution materials; desktop users do not need them. The archive includes the exact upstream downloads, their index, guest customization helpers and runtime packaging scripts. Upstream license terms remain in force.

```sh
shasum -a 256 -c third-party-sources.SHA256SUMS
cat Veyrun-0.2.0-third-party-sources.tar.part* > Veyrun-0.2.0-third-party-sources.tar
tar -xf Veyrun-0.2.0-third-party-sources.tar
```

## Windows preview components

The Windows preview uses native MSYS2 UCRT64 QEMU / OpenSSL packages and their transitive DLL dependencies. The Windows runtime includes component licenses and `runtime/licenses/msys2-packages.json`, recording installed versions, source archive URLs and source checksums. Matching MSYS2 source archives are published beside the Windows installer. The portable Windows OpenSSH client comes from [PowerShell / Win32-OpenSSH](https://github.com/PowerShell/Win32-OpenSSH) and includes upstream license files. The JavaScript JPEG encoder is [jpeg-js](https://github.com/jpeg-js/jpeg-js), BSD-3-Clause.

Windows guests are separately built amd64 Debian / Kali images. Their installed package inventory is `/usr/share/veyrun/package-index.json`; matching sources from the same signed apt indexes are provided as `veyrun-debian-amd64-corresponding-source.tar.gz` and `veyrun-kali-amd64-corresponding-source.tar.gz` (split when needed). They are distinct from the v0.2.0 ARM64 inventory above. Build scripts use stock Linux kernels with the project's desktop and instance initialization configuration.
