# VMDSH customization

Read [README.md](README.md) and [plan.md](plan.md) for this fork. Preserve DSH layouts and shared UI components. Put VMDSH behavior in plugins and retain DSH's Agent loop.

Use `pnpm run veyrun:desktop` or `pnpm run veyrun:web` for isolated development. Preserve active VM disks, credentials and sessions; never start two disk writers. Build release installers and image bundles on remote CI. Use the development preview on this Mac; do not package local installers unless requested again. Local source builds, tests and development previews are allowed. Never publish workstation data.
