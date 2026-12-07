/** Local drop traversal and portable guest export formats. */
import { zipSync } from 'fflate/browser'
import type { VMTransfer, VMTransferEntry } from '@deepseek-ai/dsh-api-remotes/client'
import type { FileDragSource } from '@deepseek-ai/dsh-client-ui-primitives/client'

function encode(bytes: Uint8Array): string {
  let text = ''
  for (let offset = 0; offset < bytes.length; offset += 32768) text += String.fromCharCode(...bytes.subarray(offset, offset + 32768))
  return btoa(text)
}
function decode(data: string): Uint8Array<ArrayBuffer> { return Uint8Array.from(atob(data), character => character.charCodeAt(0)) }

/** Snapshot drop entries during the drop event, before Chromium clears DataTransfer.
 * @param transfer - active browser drop payload.
 * @param signal - caller lifetime.
 * @param maxBytes - total unencoded byte limit.
 * @param maxEntries - total file and directory limit.
 * @returns separate regular trees for each selected root.
 */
export function droppedTrees(transfer: DataTransfer, signal: AbortSignal, maxBytes: number, maxEntries: number): Promise<VMTransfer[]> {
  const roots = Array.from(transfer.items).filter(item => item.kind === 'file').map(item => ({ entry: item.webkitGetAsEntry(), file: item.getAsFile() }))
  return readRoots(roots, signal, maxBytes, maxEntries)
}
async function readRoots(
  roots: { entry: FileSystemEntry | null; file: File | null }[], signal: AbortSignal, maxBytes: number, maxEntries: number,
): Promise<VMTransfer[]> {
  let bytes = 0, count = 0
  async function add(entries: VMTransferEntry[], path: string, file: File | null): Promise<void> {
    signal.throwIfAborted()
    if (++count > maxEntries || (bytes += file?.size ?? 0) > maxBytes) throw new Error('Transfer exceeds the displayed limits')
    entries.push({ path, data: file === null ? null : encode(new Uint8Array(await file.arrayBuffer())) })
    signal.throwIfAborted()
  }
  async function visit(entry: FileSystemEntry, path: string, entries: VMTransferEntry[]): Promise<void> {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>{  (entry as FileSystemFileEntry).file(resolve, reject) })
      await add(entries, path, file)
    } else if (entry.isDirectory) {
      await add(entries, path, null)
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      while (true) {
        signal.throwIfAborted()
        const children = await new Promise<FileSystemEntry[]>((resolve, reject) =>{  reader.readEntries(resolve, reject) })
        if (children.length === 0) break
        for (const child of children) await visit(child, `${path ? path + '/' : ''}${child.name}`, entries)
      }
    }
  }
  const result: VMTransfer[] = []
  for (const root of roots) {
    const entries: VMTransferEntry[] = []
    if (root.entry !== null) { await visit(root.entry, '', entries); result.push({ name: root.entry.name, entries }) }
    else if (root.file !== null) { await add(entries, '', root.file); result.push({ name: root.file.name, entries }) }
  }
  return result
}
/** File/folder picker fallback uses webkitRelativePath; preserve each chosen root.
 * @param files - files supplied by the native browser picker.
 * @param signal - caller lifetime.
 * @param maxBytes - total unencoded byte limit.
 * @param maxEntries - total file and directory limit.
 * @returns separate trees preserving relative picker paths.
 */
export async function pickedTrees(files: File[], signal: AbortSignal, maxBytes: number, maxEntries: number): Promise<VMTransfer[]> {
  if (files.every(file => !file.webkitRelativePath)) {
    return readRoots(files.map(file => ({ entry: null, file })), signal, maxBytes, maxEntries)
  }
  const trees = new Map<string, VMTransfer>()
  let total = 0, count = 0
  for (const file of files) {
    signal.throwIfAborted()
    total += file.size
    if (total > maxBytes) throw new Error('Transfer exceeds the displayed limits')
    const [name, ...parts] = file.webkitRelativePath.split('/')
    if (!name) continue
    let tree = trees.get(name)
    if (tree === undefined) { tree = { name, entries: [{ path: '', data: null }] }; trees.set(name, tree); count++ }
    for (let end = 1; end < parts.length; end++) {
      const path = parts.slice(0, end).join('/')
      if (!tree.entries.some(entry => entry.path === path)) { tree.entries.push({ path, data: null }); count++ }
    }
    tree.entries.push({ path: parts.join('/'), data: encode(new Uint8Array(await file.arrayBuffer())) }); count++
    if (count > maxEntries) throw new Error('Transfer exceeds the displayed limits')
  }
  signal.throwIfAborted()
  return [...trees.values()]
}
/** Files stay original; browser folder exports use ZIP; Desktop receives a real directory tree.
 * @param tree - validated guest export.
 * @returns native drag source and browser download fallback.
 */
export function exportedTree(tree: VMTransfer): { source: FileDragSource; blob: Blob; name: string } {
  const root = tree.entries[0]
  if (root === undefined) throw new Error('Empty file transfer')
  if (root.data !== null) {
    const blob = new Blob([decode(root.data)], { type: 'application/octet-stream' })
    return { source: { kind: 'blob', blob, name: tree.name, mediaType: blob.type }, blob, name: tree.name }
  }
  const files: Record<string, Uint8Array> = {}
  const entries = tree.entries.map(entry => ({ path: entry.path, bytes: entry.data === null ? null : decode(entry.data) }))
  for (const entry of entries) files[`${tree.name}${entry.path ? '/' + entry.path : ''}${entry.bytes === null ? '/' : ''}`] = entry.bytes ?? new Uint8Array()
  const blob = new Blob([zipSync(files)], { type: 'application/zip' })
  return { source: { kind: 'directory', entries, blob, name: tree.name, mediaType: blob.type }, blob, name: `${tree.name}.zip` }
}
