// @vitest-environment jsdom
/** Live desktop byte order, ownership and failures across the authenticated Remote stream. */
import { expect, it, vi } from 'vitest'
import { VMDesktopChannel } from '../src/client/vm-desktop-channel.ts'

function fixture(items: string[], failure?: Error) {
  let finish: (() => void) | undefined
  const stream = {
    send: vi.fn((_item: string) => {}), end: vi.fn(), dispose: vi.fn(() => { finish?.() }),
    async *[Symbol.asyncIterator]() {
      for (const item of items) yield item
      if (failure !== undefined) throw failure
      await new Promise<void>((resolve) => { finish = resolve })
    },
  }
  return { stream, channel: new VMDesktopChannel(stream) }
}

it('opens before delivering the greeting, preserves byte order, and copies reused input buffers', async () => {
  const b = fixture(['UkZCIDAwMy4wMDgK', 'AP8B'])
  const events: string[] = [], received: number[][] = []
  b.channel.onopen = () => { events.push('open') }
  b.channel.onmessage = (event) => {
    events.push('message'); received.push([...new Uint8Array(event.data as ArrayBuffer)])
  }
  const running = b.channel.run()
  await vi.waitFor(() => { expect(received).toHaveLength(2) })
  expect(events).toEqual(['open', 'message', 'message'])
  expect(received[1]).toEqual([0, 255, 1])
  const input = new Uint8Array([1, 2, 255]); b.channel.send(input); input.fill(0)
  expect(b.stream.send).toHaveBeenCalledWith('AQL/')
  b.channel.close(); await running
  expect(b.stream.dispose).toHaveBeenCalledOnce()
  expect(b.channel.readyState).toBe(WebSocket.CLOSED)
})

it('splits large client buffers into bounded items and closes on carrier failure without replaying input', async () => {
  const b = fixture(['AA=='])
  const running = b.channel.run()
  await vi.waitFor(() => { expect(b.channel.readyState).toBe(WebSocket.OPEN) })
  b.channel.send(new Uint8Array(40000).fill(255))
  expect(b.stream.send).toHaveBeenCalledTimes(3)
  expect(b.stream.send.mock.calls.every(([item]) => atob(item).length <= 16384)).toBe(true)
  b.channel.close(); await running
  const failed = fixture([], new Error('carrier lost'))
  failed.channel.onerror = vi.fn()
  await failed.channel.run()
  expect(failed.channel.failure).toBe('carrier lost')
  expect(failed.channel.onerror).toHaveBeenCalledOnce()
  expect(failed.stream.send).not.toHaveBeenCalled()
  expect(failed.stream.dispose).toHaveBeenCalledOnce()
})
