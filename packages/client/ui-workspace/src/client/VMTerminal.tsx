/** Conversation panes follow the Agent PTY; settings retain an independent operator shell. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { VMClient } from './vm-client.ts'
import type { VMT } from './vm-locales.ts'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { VMAgentTerminalEvent } from '@deepseek-ai/dsh-veyrun-vm/types'
import css from './VirtualMachines.module.css'

const phaseCopy = { live: 'agentTerminalLive', closed: 'agentTerminalClosed', waiting: 'agentTerminalWaiting' } as const

/** Attach a root terminal only while the guest pane is visible.
 * @param props - guest identity, authenticated transport and localized text.
 * @returns terminal screen and reconnect feedback.
 */
export function VMTerminal({ client, id, t, sessionId }: { client: VMClient; id: string; t: VMT; sessionId?: SessionId }) {
  const element = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string>()
  const [connected, setConnected] = useState(false)
  const [retry, setRetry] = useState(0)
  const [status, setStatus] = useState<Extract<VMAgentTerminalEvent, { kind: 'state' }>>({ kind: 'state', phase: 'waiting', truncated: false })
  const reconnect = useCallback(() => { setRetry(value => value + 1) }, [])
  useEffect(() => {
    const node = element.current
    if (node === null) return
    const abort = new AbortController()
    let dispose: (() => void) | undefined
    setError(undefined); setConnected(false)
    void (async () => {
      try {
        const ready = () => { setConnected(true) }
        const failed = (reason: string) => { setConnected(false); setError(reason) }
        if (sessionId !== undefined) {
          const { attachAgentTerminal } = await import('./vm-agent-terminal-screen.ts')
          if (abort.signal.aborted) return
          dispose = attachAgentTerminal(node, client.watchTerminal(id, sessionId, abort.signal), abort.signal,
            t('agentTerminalLabel'), ready, failed, setStatus)
        } else {
          const { attachTerminal } = await import('./vm-terminal-screen.ts')
          if (abort.signal.aborted) return
          dispose = attachTerminal(node, client.terminal(id, abort.signal), abort.signal, t('terminalLabel'), ready, failed)
        }
      } catch (reason) { if (!abort.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason)) }
    })()
    return () => { abort.abort(); dispose?.() }
  }, [client, id, sessionId, retry, t])
  return <div className={css.terminalPane} data-vm-terminal={id}>
    {error !== undefined && <div className={css.desktopError}>
      <p role="alert" className={css.error}>{t(sessionId === undefined ? 'terminalClosed' : 'agentTerminalDisconnected')} {error}</p>
      <Button size="sm" variant="outline" onClick={reconnect}>{t('retry')}</Button>
    </div>}
    {!connected && error === undefined && <p role="status" className={css.hint}>{t('loading')}</p>}
    {connected && sessionId !== undefined && <p role="status" className={css.hint}>
      {t(phaseCopy[status.phase])}
      {status.truncated && <> · {t('agentTerminalTruncated')}</>}
    </p>}
    <div className={css.terminalScreen} ref={element} />
  </div>
}
