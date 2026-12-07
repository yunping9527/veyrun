/** Reusable foreground display and input for a single guest. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { VMView, VMFrame } from '@deepseek-ai/dsh-api-remotes/client'
import type { VMClient } from './vm-client.ts'
import type { VMT } from './vm-locales.ts'
import { VMFiles } from './VMFiles.tsx'
import css from './VirtualMachines.module.css'

/** Display the foreground guest frame and send scaled input to that same guest.
 * @param props - guest identity, client commands and localized copy.
 * @returns desktop controls, shared by the sidebar and settings preview.
 */
export function VMDesktop({ client, vm, t }: { client: VMClient; vm: VMView; t: VMT }) {
  const [frame, setFrame] = useState<VMFrame>()
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')
  const [files, setFiles] = useState(false)
  const [typing, setTyping] = useState(false)
  const [retry, setRetry] = useState(0)
  const controller = useRef<AbortController>(null)
  useEffect(() => {
    const abort = new AbortController(); controller.current = abort
    let timer: ReturnType<typeof setTimeout>
    async function capture() {
      try {
        const next = await client.frame(vm.id, abort.signal)
        if (!abort.signal.aborted) { setFrame(next); setError(undefined) }
      } catch (reason) {
        if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason))
      }
      if (!abort.signal.aborted) timer = setTimeout(() => { void capture() }, 1500)
    }
    if (vm.running) void capture()
    return () => { abort.abort(); clearTimeout(timer) }
  }, [client, vm.id, vm.running, retry])
  const input = (action: Record<string, unknown>) => {
    const signal = controller.current?.signal
    if (signal === undefined || signal.aborted || !vm.running || error !== undefined) return
    void client.input(vm.id, action, signal).catch((reason: unknown) => {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : String(reason))
    })
  }
  const start = useCallback(() => { void client.start(vm.id) }, [client, vm.id])
  const retryCapture = useCallback(() => { setRetry(value => value + 1) }, [])
  const toggleFiles = useCallback(() => { setFiles(value => !value) }, [])
  const toggleTyping = useCallback(() => { setTyping(value => !value) }, [])
  if (!vm.running) return <div className={css.desktopEmpty}>
    <p>{t('stopped')}</p>
    <Button variant="outline" onClick={start}>{t('start')}</Button>
  </div>
  return <div className={css.desktop} data-vm-desktop={vm.id}>
    {error !== undefined && <div className={css.desktopError}><p role="alert" className={css.error}>{error}</p>
      <Button variant="outline" size="sm" onClick={retryCapture}>{t('retry')}</Button></div>}
    <div className={css.screenStage}>
      {frame === undefined ? <p role="status">{t('loading')}</p> : <img className={css.screen} src={frame.dataURL}
        alt={`${vm.name} · ${t('preview')}`} tabIndex={error === undefined ? 0 : -1} aria-disabled={error !== undefined}
        onClick={(event) => {
          const image = event.currentTarget, rect = image.getBoundingClientRect()
          image.focus(); input({ action: 'click', x: Math.round((event.clientX - rect.left) * image.naturalWidth / rect.width), y: Math.round((event.clientY - rect.top) * image.naturalHeight / rect.height), observed: JSON.parse(frame.observed) })
        }} onWheel={(event) => { input({ action: 'scroll', direction: event.deltaY > 0 ? 'down' : 'up', ticks: 3 }) }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          const names: Record<string, string> = { Escape: 'Escape', Enter: 'Return', Backspace: 'BackSpace', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', ' ': 'space' }
          if (event.key.length > 1 && names[event.key] === undefined && event.key !== 'Tab') return
          event.preventDefault(); event.stopPropagation()
          const key = names[event.key] ?? event.key
          input({ action: 'keys', keys: `${event.ctrlKey || event.metaKey ? 'ctrl+' : ''}${event.altKey ? 'alt+' : ''}${event.shiftKey ? 'shift+' : ''}${key}` })
        }} />}
    </div>
    <div className={css.desktopControls}>
      <div className={css.inline}>
        <Button size="sm" variant={files ? 'outline' : 'ghost'} aria-expanded={files} onClick={toggleFiles}>{t('files')}</Button>
        <Button size="sm" variant={typing ? 'outline' : 'ghost'} aria-expanded={typing} onClick={toggleTyping}>{t('textInput')}</Button>
      </div>
      {files && <VMFiles key={vm.id} client={client} id={vm.id} t={t} />}
      {typing && <><p className={css.hint}>{t('inputHint')}</p>
        <form className={css.inline} onSubmit={(event) => { event.preventDefault(); if (text && frame !== undefined && error === undefined) { input({ action: 'type', text }); setText('') } }}>
          <input aria-label={t('type')} value={text} onChange={(event) => { setText(event.target.value) }} />
          <Button type="submit" variant="outline" disabled={!text || frame === undefined || error !== undefined}>{t('send')}</Button>
        </form></>}
    </div>
  </div>
}
