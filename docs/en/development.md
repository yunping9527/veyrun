# Development

[中文](../zh-CN/development.md) · [English](development.md) · [Home](../../README.en.md)

## Layout

| Path | Responsibility |
| --- | --- |
| `server.mjs` | Loopback HTTP, events, desktop WebSocket and APIs |
| `lib/` | Tasks, context, models, VMs and image installation |
| `web/` | Framework-free UI, responsive styles and translations |
| `desktop/` | Electron main process and app icons |
| `guests/` | Debian / Kali control and bootstrap components |
| `scripts/` | Build, installation, verification and release tools |
| `test/` | Maintained automated regression tests |
| `.local/` | Unpublished runtime data, images and temporary acceptance files |

## Run and verify

```sh
npm ci
npm test
npm start
npm run desktop
```

Avoid multiple services on port 4318. Use `ROBOT_PORT` for another local port and a separate `ROBOT_DATA_DIR` for isolated tests. Unit tests do not rely on user accounts. Real VM and model acceptance consumes resources; use disposable instances and data.

`/api/health` exposes the application identifier, protocol version and data directory for local service reuse. Desktop Quit terminates only its own backend.

Electron enables renderer sandboxing and context isolation, with Node integration disabled. Desktop and web share the same APIs. Guest Python / shell tools use real paths, so ASAR is currently disabled. The package uses a file allow-list and production dependencies.

## Translations

UI strings use `t()` from `web/i18n.js`, with English in `web/locales/en.js`. Static HTML has explicit `data-i18n` and attribute markers, including template content. Dynamic labels are translated when created. Global DOM text replacement is avoided to preserve user messages, model replies and filenames.

Language preference is local to the browser or desktop profile: `auto`, `zh-CN` or `en`. Desktop passes the system preference in its launch URL; web uses browser preferences. Run `npm test` after adding labels to check catalog coverage and placeholders.

Check Chinese and English layouts at 320, 390, 768 and desktop widths, including settings, menus, input and the VM screen. Visual Viewport changes update available height when mobile keyboards appear.

## Cleanup

Keep `test/`. Disposable test databases, build disks, screenshots and logs can be removed only after checking open files, QCOW2 backing chains and session references. Names containing test or old do not prove a file is disposable. Never remove live VMs, backing images or keys.

After publishing and checking remote file sizes and SHA-256 digests, expanded packaging directories, duplicate download parts and isolated demo data can be removed. Keep `dist/images/` and `dist/runtime/` for another offline build. `.local/data/` contains real sessions, authorization and VMs; it is not a build cache. Windows cloud builds use Actions artifacts directly and do not need additional Windows image copies on the local machine.

## Offline desktop builds

`npm run desktop:dist` stages the runtime from `desktop/runtime-lock.json`, then packages image resources and Electron. Prepare matching `dist/images/` first. To deliberately update build inputs, run `node scripts/package-runtime.mjs --update-lock` and perform full acceptance before committing the new lock. End users need no Homebrew. Build receipts, SBOMs and notices are retained under bundled `runtime/licenses/`.

`lib/desktop-setup.mjs` manages preparation, verification and fresh-data defaults. `desktop/setup.html` only displays local progress, with no Node API exposed to the page. Never replace existing settings during initialization.
