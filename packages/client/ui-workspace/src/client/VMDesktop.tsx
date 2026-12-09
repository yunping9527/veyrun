/** Reusable foreground display and input for a single guest. */
import type RFB from '@novnc/novnc/lib/rfb'
import { VMDesktopChannel } from './vm-desktop-channel.ts'
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { VMView } from '@deepseek-ai/dsh-api-remotes/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { VMClient } from './vm-client.ts'
import type { VMT } from './vm-locales.ts'
import { VMFiles } from './VMFiles.tsx'
import { VMTerminal } from './VMTerminal.tsx'
import css from './VirtualMachines.module.css'

/** Display the foreground guest frame and send scaled input to that same guest.
 * @param props - guest identity, client commands and localized copy.
 * @returns desktop controls, shared by the sidebar and settings preview.
 */
export function VMDesktop({ client, vm, t, sessionId }: { client: VMClient; vm: VMView; t: VMT; sessionId?: SessionId }) {
  const [connected, setConnected] = useState(false)
  const screen = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')
  const [files, setFiles] = useState(false)
  const [typing, setTyping] = useState(false)
  const [retry, setRetry] = useState(0)
  const [switching, setSwitching] = useState(false)
  const selecting = useRef(false)
  const controller = useRef<AbortController>(null)
  useEffect(() => {
    if (!vm.running || vm.interfaceMode === 'terminal' || screen.current === null) return
    const abort = new AbortController(); controller.current = abort
    setConnected(false); setError(undefined)
    const target = screen.current
    let channel: VMDesktopChannel | undefined
    let desktop: RFB | undefined
    const ready = () => { setConnected(true) }
    const disconnected = () => {
      if (!abort.signal.aborted) { setConnected(false); setError(channel?.failure ?? t('desktopDisconnected')) }
    }
    void (async () => {
      try {
        const { RFB } = await import('./novnc.ts')
        if (abort.signal.aborted) return
        channel = new VMDesktopChannel(client.desktop(vm.id, abort.signal))
        desktop = new RFB(target, channel, { shared: true })
        desktop.scaleViewport = true
        desktop.resizeSession = false
        desktop.addEventListener('connect', ready)
        desktop.addEventListener('disconnect', disconnected)
        void channel.run()
      } catch (reason) {
        channel?.close()
        if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason))
      }
    })()
    return () => {
      abort.abort()
      desktop?.removeEventListener('connect', ready)
      desktop?.removeEventListener('disconnect', disconnected)
      desktop?.disconnect(); channel?.close()
    }
  }, [client, vm.id, vm.running, vm.interfaceMode, retry, t])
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
  const selectMode = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    const mode = event.currentTarget.value
    if (mode !== 'desktop' && mode !== 'terminal') return
    if (selecting.current || mode === vm.interfaceMode) return
    selecting.current = true; setSwitching(true)
    void client.setInterfaceMode(vm.id, mode).finally(() => { selecting.current = false; setSwitching(false) })
  }, [client, vm.id, vm.interfaceMode])
  return <div className={css.desktop} data-vm-desktop={vm.id}>
    <div className={css.interfaceToolbar}>
      <div className={css.interfaceSwitch} role="group" aria-label={t('interfaceLabel')} aria-busy={switching}>
        {(['desktop', 'terminal'] as const).map(mode => <Button key={mode} size="sm" variant="ghost"
          aria-pressed={vm.interfaceMode === mode} disabled={switching} title={t('interfaceHint')}
          value={mode} onClick={selectMode}>{t(mode === 'desktop' ? 'interfaceDesktop' : 'interfaceTerminal')}</Button>)}
      </div>
      {switching && <span role="status" className={css.hint}>{t('interfaceSwitching')}</span>}
      <p className={css.hint}>{t('interfaceHint')}</p>
    </div>
    {!vm.running ? <div className={css.desktopEmpty}>
      <p>{t('stopped')}</p>
      <Button variant="outline" onClick={start}>{t('start')}</Button>
    </div> : vm.interfaceMode === 'terminal' ? <VMTerminal key={sessionId ?? vm.id} client={client} id={vm.id}
      {...sessionId === undefined ? {} : { sessionId }} t={t} /> : <>
      {error !== undefined && <div className={css.desktopError}><p role="alert" className={css.error}>{error}</p>
        <Button variant="outline" size="sm" onClick={retryCapture}>{t('retry')}</Button></div>}
      <div className={css.screenStage}>
        {!connected && error === undefined && <p role="status" className={css.desktopLoading}>{t('loading')}</p>}
        <div className={css.screen} ref={screen} role="application" aria-label={`${vm.name} · ${t('preview')}`} />
      </div>
    </>}
    <div className={css.desktopControls}>
      {vm.running && <div className={css.inline}>
        <Button size="sm" variant={files ? 'outline' : 'ghost'} aria-expanded={files} onClick={toggleFiles}>{t('files')}</Button>
        {vm.interfaceMode === 'desktop' && <Button size="sm" variant={typing ? 'outline' : 'ghost'} aria-expanded={typing} onClick={toggleTyping}>{t('textInput')}</Button>}
      </div>}
      {files && <VMFiles key={vm.id} client={client} id={vm.id} t={t} />}
      {typing && vm.interfaceMode === 'desktop' && <><p className={css.hint}>{t('inputHint')}</p>
        <form className={css.inline} onSubmit={(event) => { event.preventDefault(); if (text && connected && error === undefined) { input({ action: 'type', text }); setText('') } }}>
          <input aria-label={t('type')} value={text} onChange={(event) => { setText(event.target.value) }} />
          <Button type="submit" variant="outline" disabled={!text || !connected || error !== undefined}>{t('send')}</Button>
        </form></>}
    </div>
  </div>
}
