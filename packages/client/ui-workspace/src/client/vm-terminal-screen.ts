/** xterm lifecycle and bounded guest input over an authenticated duplex Remote. */
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import type { RemoteStreamHandle } from '@deepseek-ai/dsh-typert-protocol'
import '@xterm/xterm/css/xterm.css'

/** Open an independent operator terminal; disposing closes only this shell.
 * @param node - canvas container.
 * @param stream - guest SSH PTY stream.
 * @param signal - view lifetime.
 * @param label - accessible input label.
 * @param connected - first output notification.
 * @param failed - retained failure notification.
 * @param readOnly - render output without sending keystrokes or resizing the Agent's PTY.
 * @returns idempotent resource disposer.
 */
export function attachTerminal(node: HTMLElement, stream: RemoteStreamHandle<string, string>, signal: AbortSignal,
  label: string, connected: () => void, failed: (message: string) => void, readOnly = false): () => void {
  const terminal = new Terminal({ cursorBlink: !readOnly, disableStdin: readOnly, convertEol: readOnly,
    fontSize: 13, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    scrollback: 2000 })
  const fit = new FitAddon(); terminal.loadAddon(fit); terminal.open(node)
  const updateColors = () => {
    const style = getComputedStyle(node)
    terminal.options.theme = { background: style.backgroundColor, foreground: style.color,
      cursor: style.color, cursorAccent: style.backgroundColor }
  }
  const colors = new MutationObserver(updateColors)
  colors.observe(document.body, { attributes: true, attributeFilter: ['style', 'data-ds-dark-theme'] }); updateColors()
  terminal.textarea?.setAttribute('aria-label', label)
  let disposed = false
  const alive = () => !disposed && !signal.aborted
  let acknowledge: (() => void) | undefined
  const send = (message: object) => {
    if (!alive() || readOnly) return
    try { stream.send(JSON.stringify(message)) }
    catch (reason) { failed(reason instanceof Error ? reason.message : String(reason)); dispose() }
  }
  const input = terminal.onData((data) => {
    for (let offset = 0; offset < data.length; offset += 8192) send({ type: 'input', data: data.slice(offset, offset + 8192) })
  })
  // xterm's canvas grid must report its actual cell dimensions to the guest PTY.
  const resize = () => {
    const size = fit.proposeDimensions()
    if (size === undefined || size.cols < 2 || size.rows < 1) return
    const cols = Math.min(400, size.cols), rows = Math.min(200, size.rows)
    terminal.resize(cols, rows); send({ type: 'resize', cols, rows })
  }
  const observer = new ResizeObserver(resize)
  const dispose = () => {
    if (disposed) return
    disposed = true; observer.disconnect(); colors.disconnect(); input.dispose(); stream.dispose(); acknowledge?.(); terminal.dispose()
  }
  observer.observe(node); resize()
  void (async () => {
    try {
      let first = true
      for await (const encoded of stream) {
        if (!alive()) return
        const bytes = Uint8Array.from(atob(encoded), value => value.charCodeAt(0))
        await new Promise<void>((resolve) => { acknowledge = resolve; terminal.write(bytes, resolve) })
        acknowledge = undefined
        if (!alive()) return
        if (first) { first = false; connected(); if (!readOnly) terminal.focus() }
      }
      if (alive()) throw new Error('Guest terminal closed')
    } catch (reason) { if (alive()) failed(reason instanceof Error ? reason.message : String(reason)) }
    finally { dispose() }
  })()
  return dispose
}
