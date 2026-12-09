/** Guest-only file browser, import drop target and prepared native exports. */
import { useCallback, useEffect, useRef, useState, type MouseEvent, type DragEvent } from 'react'
import { Button, type PreparedFileDrag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { VMDirectory, VMTransfer } from '@deepseek-ai/dsh-api-remotes/client'
import type { VMClient } from './vm-client.ts'
import type { VMT } from './vm-locales.ts'
import { droppedTrees, exportedTree, pickedTrees } from './vm-transfer.ts'
import css from './VirtualMachines.module.css'

/** One component owns cancellation and releases every prepared temporary export. */
export function VMFiles({ client, id, t }: { client: VMClient; id: string; t: VMT }) {
  const [path, setPath] = useState('')
  const [draft, setDraft] = useState(path)
  const [directory, setDirectory] = useState<VMDirectory>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState('')
  const [output, setOutput] = useState<{ name: string; url: string; drag?: PreparedFileDrag | undefined }>()
  const lifetime = useRef(new AbortController())
  const running = useRef(false), mounted = useRef(true)
  const filePicker = useRef<HTMLInputElement>(null), folderPicker = useRef<HTMLInputElement>(null)
  const release = useRef<() => void>(() => {})
  useEffect(() => {
    const controller = new AbortController(); lifetime.current = controller; mounted.current = true
    return () => { mounted.current = false; lifetime.current.abort(); release.current() }
  }, [])
  async function operate(action: (signal: AbortSignal) => Promise<void>) {
    if (running.current || lifetime.current.signal.aborted) return
    running.current = true; setBusy(true); setError(undefined); setNotice('')
    const signal = lifetime.current.signal
    try { await action(signal) }
    catch (reason) { if (!signal.aborted) setError(reason instanceof Error ? reason.message : String(reason)) }
    finally {
      running.current = false
      if (mounted.current) {
        if (signal.aborted) lifetime.current = new AbortController()
        setBusy(false)
      }
    }
  }
  async function browse(target: string, offset = 0, signal = lifetime.current.signal) {
    const view = await client.files(id, target, offset, signal)
    signal.throwIfAborted()
    setDirectory(previous => offset === 0 || previous?.path !== view.path ? view : { ...view, items: [...previous.items, ...view.items] })
    setPath(view.path); setDraft(view.path)
  }
  useEffect(() => { void operate(signal => browse('', 0, signal)) }, [client, id])
  async function upload(trees: Promise<VMTransfer[]>, target: string, signal: AbortSignal) {
    const values = await trees
    for (const tree of values) { signal.throwIfAborted(); await client.upload(id, target, tree, signal) }
    await browse(target, 0, signal)
    setNotice(`${t('uploaded')} · ${values.length}`)
  }
  const limits = directory === undefined ? undefined : directory
  const choose = (files: File[]) => {
    if (limits === undefined) return
    void operate(signal => upload(pickedTrees(files, signal, limits.maxBytes, limits.maxEntries), path, signal))
  }
  async function exportFile(name: string, signal: AbortSignal) {
    const tree = await client.download(id, `${path === '/' ? '' : path}/${name}`, signal)
    const exported = exportedTree(tree)
    const drag = await client.dragActions?.prepare(exported.source, signal)
    if (signal.aborted) { drag?.release(); return }
    const url = URL.createObjectURL(exported.blob)
    release.current()
    release.current = () => { drag?.release(); URL.revokeObjectURL(url) }
    setOutput({ name: exported.name, url, drag })
    setNotice(t('exportReady'))
  }
  const parent = useCallback(() => {
    void operate(signal => browse(path.slice(0, path.lastIndexOf('/')) || '/', 0, signal))
  }, [path, operate, browse])
  const pickFiles = useCallback(() => { filePicker.current?.click() }, [])
  const pickFolder = useCallback(() => { folderPicker.current?.click() }, [])
  const refresh = useCallback(() => { void operate(signal => browse(path, 0, signal)) }, [operate, browse, path])
  const cancel = useCallback(() => { lifetime.current.abort(); setNotice(t('cancelled')) }, [t])
  const openDirectory = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const name = event.currentTarget.dataset['name']
    if (name !== undefined) void operate(signal => browse(`${path === '/' ? '' : path}/${name}`, 0, signal))
  }, [operate, browse, path])
  const exportEntry = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const name = event.currentTarget.dataset['name']
    if (name !== undefined) void operate(signal => exportFile(name, signal))
  }, [operate, exportFile])
  const more = useCallback(() => {
    void operate(signal => browse(path, directory?.nextOffset ?? 0, signal))
  }, [operate, browse, path, directory?.nextOffset])
  const dragOut = useCallback((event: DragEvent<HTMLButtonElement>) => {
    const drag = output?.drag
    if (drag?.start(event.dataTransfer, event.currentTarget) !== true) {
      event.preventDefault(); drag?.release()
      if (output !== undefined) setOutput({ ...output, drag: undefined })
    }
  }, [output])
  return <section className={css.files} aria-label={t('files')}
    onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = busy ? 'none' : 'copy' } }}
    onDrop={(event) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault(); event.stopPropagation()
      if (busy || limits === undefined) return
      const signal = lifetime.current.signal
      const trees = droppedTrees(event.dataTransfer, signal, limits.maxBytes, limits.maxEntries)
      void operate(() => upload(trees, path, signal))
    }}>
    <form className={css.filePath} onSubmit={(event) => { event.preventDefault(); void operate(signal => browse(draft, 0, signal)) }}>
      <Button size="sm" variant="ghost" disabled={busy || path === '/'} onClick={parent}>{t('parent')}</Button>
      <input aria-label={t('guestPath')} value={draft} disabled={busy} onChange={(event) => { setDraft(event.target.value) }} />
      <Button size="sm" variant="outline" type="submit" disabled={busy}>{t('go')}</Button>
    </form>
    <div className={css.inline}>
      <Button size="sm" variant="outline" disabled={busy || limits === undefined} onClick={pickFiles}>{t('uploadFiles')}</Button>
      <Button size="sm" variant="outline" disabled={busy || limits === undefined} onClick={pickFolder}>{t('uploadFolder')}</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={refresh}>{t('refresh')}</Button>
      {busy && <Button size="sm" variant="ghost" onClick={cancel}>{t('cancel')}</Button>}
    </div>
    <input hidden ref={filePicker} type="file" multiple onChange={(event) => { choose(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
    <input hidden ref={(node) => { folderPicker.current = node; node?.setAttribute('webkitdirectory', '') }} type="file" multiple onChange={(event) => { choose(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = '' }} />
    <p className={css.hint}>{t('dropHint')}{limits !== undefined && <> · {t('transferLimits')
      .replace('{size}', String(Math.round(limits.maxBytes / 1048576))).replace('{entries}', String(limits.maxEntries))}</>}</p>
    <div className={css.fileList} aria-busy={busy}>
      {directory?.items.map(item => <div className={css.fileRow} key={item.name}>
        {item.kind === 'directory' ? <Button variant="ghost" size="sm" className={css.fileName} disabled={busy} data-name={item.name} onClick={openDirectory}><span>{item.name}/</span></Button>
          : <span className={css.fileName}>{item.name}</span>}
        {['directory', 'file'].includes(item.kind) && <Button variant="ghost" size="sm" disabled={busy} aria-label={`${t('export')} ${item.name}`} data-name={item.name} onClick={exportEntry}>{t('export')}</Button>}
      </div>)}
      {directory?.items.length === 0 && <p className={css.hint}>{t('emptyFolder')}</p>}
      {directory?.nextOffset != null && <Button size="sm" variant="ghost" disabled={busy} onClick={more}>{t('moreFiles')}</Button>}
    </div>
    {busy && <span role="status" className={css.hint}>{t('transferring')}</span>}
    {error !== undefined && <p role="alert" className={css.error}>{error}</p>}
    {notice && <p role="status" className={css.ready}>{notice}</p>}
    {output !== undefined && <div className={css.exportRow}>
      {output.drag !== undefined && <Button size="sm" variant="outline" className={css.dragFile} draggable aria-label={t('dragOut')}
        onDragStart={dragOut}>{t('dragOut')}</Button>}
      <a className={css.download} href={output.url} download={output.name} onClick={(event) => {
        const actions = client.fileActions
        if (actions === undefined) return
        event.preventDefault()
        void operate(async () => {
          const result = await actions.save({ url: output.url, name: output.name }, 'download')
          if (mounted.current) setNotice(t(result.status === 'cancelled' ? 'cancelled' : 'downloaded'))
        })
      }}>{t('download')} · {output.name}</a>
      <p className={css.hint}>{t('exportHint')}</p>
    </div>}
  </section>
}
