/** noVNC raw channel over the application's authenticated, ordered duplex Remote stream. */
import type { RemoteStreamHandle } from '@deepseek-ai/dsh-typert-protocol'

/** Adapt an authenticated duplex Remote stream to noVNC's binary WebSocket interface. */
export class VMDesktopChannel extends EventTarget implements WebSocket {
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSING = 2
  readonly CLOSED = 3
  readonly bufferedAmount = 0
  readonly extensions = ''
  readonly url = 'dsh-remote:veyrunVM/desktop'
  binaryType: BinaryType = 'arraybuffer'
  protocol = 'binary'
  readyState: WebSocket['readyState'] = WebSocket.CONNECTING
  onopen: WebSocket['onopen'] = null
  onmessage: WebSocket['onmessage'] = null
  onerror: WebSocket['onerror'] = null
  onclose: WebSocket['onclose'] = null
  /** Terminal transport error, retained for the desktop's retry prompt. */
  failure: string | undefined

  constructor(private readonly stream: RemoteStreamHandle<string, string>) { super() }

  /** Start only after noVNC installs its handlers, so the first RFB greeting cannot be lost. */
  async run(): Promise<void> {
    try {
      for await (const encoded of this.stream) {
        if (this.readyState === WebSocket.CLOSED) return
        if (this.readyState === WebSocket.CONNECTING) {
          this.readyState = WebSocket.OPEN
          this.onopen?.call(this, new Event('open'))
        }
        const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
        this.onmessage?.call(this, new MessageEvent('message', { data: bytes.buffer }))
      }
      if (this.readyState !== WebSocket.CLOSED) throw new Error('Desktop connection closed')
    } catch (error) {
      if (this.readyState === WebSocket.CLOSED) return
      this.failure = error instanceof Error ? error.message : String(error)
      this.onerror?.call(this, new Event('error'))
    } finally { this.close() }
  }

  /** noVNC reuses its send buffer; copy each command before asynchronous transport takes ownership. */
  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    if (typeof data === 'string' || data instanceof Blob) throw new TypeError('Desktop input must be binary')
    const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)
    if (this.readyState !== WebSocket.OPEN) throw new Error('Desktop connection is not open')
    try {
      // The Remote stream carries JSON; 16 KiB items fit its uplink flow-control window.
      for (let offset = 0; offset < bytes.length; offset += 16384) {
        this.stream.send(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 16384))))
      }
    }
    catch (error) {
      this.failure = error instanceof Error ? error.message : String(error)
      this.onerror?.call(this, new Event('error'))
      this.close()
    }
  }

  /** Closing a view never replays input or shuts down the guest. */
  close(): void {
    if (this.readyState === WebSocket.CLOSED) return
    this.readyState = WebSocket.CLOSED
    this.stream.dispose()
    this.onclose?.call(this, new CloseEvent('close', { wasClean: this.failure === undefined }))
  }
}
