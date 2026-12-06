# Project workflow

- Build release installers on remote CI runners. Do not run local installer packaging, generate release image bundles locally, or download large CI artifacts onto this workstation unless the user explicitly changes this preference.
- Local source editing, tests, browser previews and `npm run desktop` development previews are allowed. These do not require building an installer.
- Remote release workflows are `.github/workflows/windows-preview.yml` and `.github/workflows/macos-preview.yml`. Follow their verification gates instead of falling back to local packaging.
- Reuse verified remote image and runtime artifacts for application-only updates. Guest profile changes require matching rebuilt and validated images.
- Remove obsolete local release outputs only after verifying the remote file sizes and SHA-256 digests. Preserve active VM disks, backing images, credentials and session data under `.local/data/`.
