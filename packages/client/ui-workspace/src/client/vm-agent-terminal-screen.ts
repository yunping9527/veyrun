/** Render the actual Agent stream without opening or controlling another shell. */
import type { RemoteStreamHandle } from '@deepseek-ai/dsh-typert-protocol'
import type { VMAgentTerminalEvent } from '@deepseek-ai/dsh-veyrun-vm/types'
import { attachTerminal } from './vm-terminal-screen.ts'

/** Attach a read-only view; state frames connect even before the first command.
 * @param node - terminal container.
 * @param stream - bound conversation's output stream.
 * @param signal - viewer lifetime.
 * @param label - accessible display label.
 * @param connected - connection notification.
 * @param failed - retained stream error notification.
 * @param state - replay and terminal state notification.
 * @returns disposer that detaches the viewer without closing the Agent PTY.
 */
export function attachAgentTerminal(node: HTMLElement, stream: RemoteStreamHandle<VMAgentTerminalEvent, never>, signal: AbortSignal,
  label: string, connected: () => void, failed: (message: string) => void,
  state: (event: Extract<VMAgentTerminalEvent, { kind: 'state' }>) => void): () => void {
  const output: RemoteStreamHandle<string, string> = {
    send: () => {}, end: () => {}, dispose: () => { stream.dispose() },
    async *[Symbol.asyncIterator]() {
      for await (const event of stream) {
        if (signal.aborted) return
        if (event.kind === 'output') yield event.data
        else { state(event); yield '' }
      }
    },
  }
  return attachTerminal(node, output, signal, label, connected, failed, true)
}
