# Desktop appearance

The approved reference is the user's current Grok Build/Cursor window: a flat neutral canvas, slightly contrasting sidebar, small consistent icons, compact navigation and a centered rounded composer. Preserve Veyrun's VM selection, autonomous/chat task choice, task management and workspace tools.

Provide Light and Dark appearances plus a System preference. Store the choice locally, apply before the first frame and follow OS changes only in System mode. Desktop window chrome uses the same preference. Keep Chinese/English labels, keyboard focus, reduced motion and mobile layouts accessible.

## Implementation plan

- [x] Update `web/style.css` in place: neutral theme tokens, 300px default sidebar, compact navigation, centered composer, subtle controls, consistent menus/settings and narrow-screen overrides. Replace the existing automatic-only dark block with an explicit theme selector.
- [x] Update `web/index.html`, `web/ui.js` and `web/locales/en.js`: initialize appearance before paint, add theme preview choices in General settings, improve the sidebar header/footer and empty composer layout. Preserve draft isolation and existing task creation rules.
- [x] Update `desktop/main.cjs`, add `desktop/preload.cjs`: provide a narrow appearance bridge, persist the desktop preference and synchronize native window colors. Do not expose filesystem or general IPC access to the renderer.
- [x] Run syntax checks and `npm test`. Use an isolated preview service/data directory with no VM autostart and no copied images for UI validation. Check both themes, persistence, system changes, settings, menus, sidebar resizing, representative task content and Chinese/English narrow layouts.
- [x] Launch the actual Electron desktop against the preview service, inspect its screenshot and leave the result open for review. Preserve VM processes, credentials and untracked promotional drafts. Reload the idle local backend after isolated validation so it serves the new bootstrap asset.

Execute sequentially in this session. The user has approved the reference and requested implementation; no additional design approval is needed.

## Validation

- All 65 Node tests pass, including four appearance behavior tests. Syntax checks and `git diff --check` pass.
- Inspected the actual Electron window in Light and Dark. Manual choice survives reload; the native desktop preference is saved. OS-following behavior is covered by the appearance tests without changing the host OS setting.
- Verified the centered task-type menu with keyboard selection, model dropdown, VM selection, sidebar drag/collapse, per-mode draft restoration, sample chat history, workspace panel and General settings.
- Inspected English at 390 × 844 and the native desktop at approximately 812 × 646. No browser console errors were reported in the isolated preview.
- The isolated preview used an empty model configuration, two clearly labelled sample sessions and no VM images. No model execution was triggered for UI checks.
- Reloaded the idle service on port 4318 to provide `/theme.js`; both existing QEMU PIDs remained unchanged and both VMs report ready. The final desktop window uses the real workspace, Chinese and Dark appearance.
- No release installer was rebuilt or published for this UI change.
