# macOS remote release implementation plan

**Goal:** Publish the redesigned desktop from a verified macOS ARM64 CI build without generating large files on the development workstation.

**Architecture:** Download the pinned, previously verified v0.2.0 installer on the remote runner. Verify its manifest, every part and assembled DMG; extract only runtime and images, then validate them against current guest profiles. Package current application sources, smoke-test the installed app, prepare verified download parts and publish a new preview only after upload digest verification.

**Tech stack:** GitHub Actions macos-26 ARM64, Node.js 24, Electron Builder, Playwright Electron, GitHub CLI.

Execute sequentially in this session; implementation and publication are already authorized.

- [x] Add `scripts/reuse-macos-resources.mjs` and pinned `desktop/macos-bootstrap.json`. Reject unsafe manifests, verify cached/downloaded bytes, mount read-only and copy only runtime/images. Run tiny fixture tests in `test/macos-release.test.mjs`; no local image or installer generation.
- [x] Add `scripts/check-macos-package.mjs`: verify installed app signature and packaged files, launch with isolated CI data, confirm both images initialize, check sandboxing, settings, Light/Dark/System, persistence, narrow layout and normal shutdown. Save sanitized report and screenshots. Guest operation is unchanged and is not re-certified by UI tests.
- [x] Add `.github/workflows/macos-preview.yml`: tests, remote bootstrap, resource checks, app packaging, packaged smoke test, split and reassemble/hash the DMG, publish draft assets and verify every remote size/digest before opening downloads. Keep diagnostics briefly; delete intermediate large files on the runner.
- [x] Add bilingual release notes and update build guidance. Run `npm test`, syntax checks, `git diff --check` and privacy scans. Commit only application, tests, CI and documentation; exclude untracked articles and local data.
- [x] Push and dispatch remote workflow. Inspect actual logs and repair any failed stage until all checks and publication succeed.
- [x] Verify public release assets and remote test results without downloading large artifacts locally. Update bilingual download links and validation evidence after publication.

## Verified result

Remote run `47616044801` built and published `v0.3.0-macos-preview.1` from `8ef9edc73e1f65713be31bd607870df94d8a2127`. It passed 66 regression tests and 21 installed-app checks; three subscription CLI integration tests were skipped because those optional tools are absent on the runner. All 69 regression tests passed on the development Mac. All 34 public asset sizes and SHA-256 digests match; the 24 installer parts reconstruct the original 3,123,657,084-byte DMG. Public downloader returns HTTP 200. Only small reports, images, downloader and source archive were downloaded for final inspection; no installer or images were built or downloaded on the development workstation.

The first run exposed different packaging metadata in the embedded and public image manifests. Reuse now compares image content hashes, sizes, virtual disk size and current guest profile identity, while still pinning the complete original DMG and public manifest. A regression test covers the distinction.
