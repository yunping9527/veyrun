# Agent Note: Veyrun guest file transfer

Status: implemented

English | [中文](2026-12-07-veyrun-guest-file-transfer.zh.md)

## Problem

The guest preview is a screenshot, so dragging a pictured file cannot carry the real file bytes to the host. A permanent text field also consumes the limited desktop preview area.

## Decision

The existing preview keeps a compact Files & transfer control and optional text input. The file panel browses guest-only paths and sends dropped trees over the existing SSH queue. Import stages one root in the destination filesystem and publishes it with Linux `renameat2(RENAME_NOREPLACE)`; cancellation never implies that an already-published root rolled back. Transfer limits belong to VM service configuration.

The existing file-drag owner prepares directory trees in private desktop temporary storage and passes a real folder to Electron's native drag operation. Its aggregate storage cap, cleanup and delivered-file retention also cover folders. Browser folder downloads use ZIP. Local model display names remain independent of inference IDs, and Veyrun product naming is configured by the fork launcher and packaging configuration.

## Alternatives considered

**Drag from screenshot pixels.** The image carries no file identity or bytes, so this cannot provide a native file transfer.

**Archive-only folder export.** ZIP is a portable browser fallback, while the desktop bridge can retain actual folder semantics by extending its existing temporary-file owner.

## Consequences

Ordinary files, nested Unicode names and empty folders are represented explicitly. Symlinks and device files are refused. The default transfer cap is 32 MiB and 2000 entries; transfer cancellation and existing-name conflicts remain visible. Native destination filenames must be supported by the host. The browser folder picker cannot represent an entirely empty selection; directory drops can. VM disks and user sessions remain owned by their existing data directory and cannot be deleted as source cleanup.
