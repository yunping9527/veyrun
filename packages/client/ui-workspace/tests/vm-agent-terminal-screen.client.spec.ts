// @vitest-environment jsdom
/** Agent viewing never sends input and keeps ordered raw bytes, including split UTF-8. */
import type { VMAgentTerminalEvent } from '@deepseek-ai/dsh-veyrun-vm/types'
import { expect, it, vi } from 'vitest'
import { attachAgentTerminal } from '../src/client/vm-agent-terminal-screen.ts'

const display = vi.hoisted(() => ({
  write: vi.fn(), focus: vi.fn(), options: {} as Record<string, unknown>, data: undefined as ((text: string) => void) | undefined,
}))
vi.mock('@xterm/xterm', () => ({ Terminal: class {
  options: Record<string, unknown>
  constructor(options: Record<string, unknown>) { display.options = options; this.options = options }
  loadAddon() {}
  open() {}
  onData(callback: (text: string) => void) { display.data = callback; return { dispose: vi.fn() } }
  resize() {}
  dispose() {}
  focus() { display.focus() }
  write(bytes: Uint8Array, callback: () => void) { display.write([...bytes]); callback() }
} }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { proposeDimensions() { return { cols: 80, rows: 24 } } } }))

it('connects an empty Agent terminal, follows exact bytes, and leaves all keyboard and resize input local', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const abort = new AbortController(), state = vi.fn(), ready = vi.fn(), failed = vi.fn()
  const stream = {
    send: vi.fn(), end: vi.fn(), dispose: vi.fn(),
    async *[Symbol.asyncIterator](): AsyncGenerator<VMAgentTerminalEvent> {
      yield { kind: 'state', phase: 'waiting', truncated: false }
      yield { kind: 'output', data: '5L2g5aW9DQo=' }
      yield { kind: 'state', phase: 'closed', truncated: false }
      await new Promise<void>((resolve) => { abort.signal.addEventListener('abort', () => { resolve() }, { once: true }) })
    },
  }
  let dispose: (() => void) | undefined
  try {
    dispose = attachAgentTerminal(document.createElement('div'), stream, abort.signal, 'AI terminal', ready, failed, state)
    await vi.waitFor(() => { expect(state).toHaveBeenCalledTimes(2) })
    display.data?.('DO_NOT_SEND\r\x03')
    expect(stream.send).not.toHaveBeenCalled()
    expect(display.options).toMatchObject({ disableStdin: true, cursorBlink: false, convertEol: true })
    expect(display.write.mock.calls.flatMap(call => call[0] as number[])).toEqual([228, 189, 160, 229, 165, 189, 13, 10])
    expect(ready).toHaveBeenCalledOnce(); expect(failed).not.toHaveBeenCalled(); expect(display.focus).not.toHaveBeenCalled()
  } finally { abort.abort(); dispose?.(); vi.unstubAllGlobals() }
  expect(stream.dispose).toHaveBeenCalledOnce()
})
