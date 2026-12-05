# Packaging and releases

[中文](../zh-CN/releases.md) · [English](releases.md) · [Home](../../README.en.md)

## Publish three separate artifacts

Keep only code, documentation, icons and tests in the source repository. Never commit `.local/`, `node_modules/`, `dist/`, keys, login information, databases or writable user disks. These directories are excluded by `.gitignore`.

```sh
npm run release:source
npm run desktop:dist
npm run images:package
```

Outputs are `dist/Veyrun-version-source.tar.gz`, offline DMG packages in `dist/desktop/`, and image files with their manifest in `dist/images/`. The offline desktop app includes its runtime and both images in one DMG. App upgrades preserve the data directory, but downloading an offline update includes the images again. Source users can still use separate image bundles.

## Image parts

Prepared QCOW2 images are already compressed; wrapping them in ZIP offers limited benefit. Parts default to 64 MiB for retryable downloads, below the GitHub Releases 2 GiB per-file limit. This release contains 13 Debian parts and 32 Kali parts; the installer assembles them automatically.

`veyrun-images.json` stores the format version, guest profile version, image and part lengths, and SHA-256 checksums. Publish all files together and tell users to keep downloaded files in one folder.

Install with the desktop menu or:

```sh
npm run images:install -- /downloads/veyrun-images.json
```

The installer checks parts, the assembled image, QCOW2 format, standalone backing status, virtual size and profile compatibility before registering the template. No manual extraction or assembly is needed. Guest profile changes require rebuilding and releasing matching images.

Splitting is a transport step, separate from QCOW2 compression. Packaging output consumes additional disk space. After archiving and verifying release artifacts, regenerated `dist/` output can be removed; retain live data directories.

## Offline runtime

`desktop/runtime-lock.json` pins original versions and SHA-256 hashes of QEMU, OpenSSL, every non-system library, firmware, keymaps and notices. `npm run runtime:package` rejects build inputs that differ from this lock. End users need none of these build dependencies.

The packager relocates Homebrew libraries to bundle-relative paths, signs QEMU with the Hypervisor entitlement and includes runtime and `dist/images/` as resources. Runtime paths take precedence over host QEMU / OpenSSL overrides. First launch verifies resources and prepares templates and defaults in the data directory; later launches reuse verified templates.

The offline DMG is about 3.1 GB, above GitHub Releases' 2 GiB per-file limit. Run `node scripts/package-desktop-download.mjs` to create parts, checksums, a manifest and a restore command in `dist/download/`. Each part is below 2 GiB. Publish all these files together. Separate image parts serve source users. Do not publish working directories with user data.

The current runtime requires macOS 26+. Supporting older macOS requires rebuilding and verifying the runtime for that deployment target, rather than leaving users to resolve library compatibility.

## Desktop signing

The current Apple Silicon build uses local ad-hoc signing, with no Developer ID signing or Apple notarization. Users may manually approve a trusted copy under System Settings → Privacy & Security. Signing and notarization can simplify first launch. Keep credentials outside the repository.

A local build can reuse downloaded Electron:

```sh
npm run desktop:dist -- --config.electronDist=node_modules/electron/dist
```

Packages retain Electron licenses and notices. Dependency versions are pinned by the lockfile. Linux images contain many independently licensed packages; retain their notices and comply with source-availability and other obligations for each license. Guest notices are in `/usr/share/doc/`.

Original code uses [PolyForm Noncommercial 1.0.0](../../LICENSE), which does not permit commercial use. Third-party licenses remain separate; see [THIRD_PARTY.md](../../THIRD_PARTY.md). Mark the release as a preview and link the [validation scope](validation.md); successful examples do not imply failure-free operation of every application.

[GitHub release file limits](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases) · [Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing)
