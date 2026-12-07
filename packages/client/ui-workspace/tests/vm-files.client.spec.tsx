// @vitest-environment jsdom
/** File transfer UI navigates only the bound guest and retains visible failures. */
import { Context } from '@deepseek-ai/cordis'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { VMClient } from '../src/client/vm-client.ts'
import { VMFiles } from '../src/client/VMFiles.tsx'
import { vmEn } from '../src/client/vm-locales.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function fixture() {
  const ctx = new Context()
  const files = vi.fn(async (_id: string, path: string) => ({ ok: true as const, value: {
    path: path || '/home/guest', items: [{ name: '资料', kind: 'directory' }, { name: 'report.txt', kind: 'file' }], nextOffset: null, maxBytes: 1024, maxEntries: 10,
  } }))
  const upload = vi.fn(async () => ({ ok: true as const, value: undefined }))
  const download = vi.fn(async () => ({ ok: true as const, value: { name: 'report.txt', entries: [{ path: '', data: 'aGVsbG8=' }] } }))
  new TestRemote(ctx, { veyrunVM: { files, upload, download } })
  const client = new VMClient(ctx)
  return { ctx, client, files, upload, download }
}
it('navigates guest paths and uploads regular files without a host path', async () => {
  const b = fixture()
  const view = render(<VMFiles client={b.client} id="kali" t={key => vmEn[key]} />)
  await waitFor(() => { expect(b.files).toHaveBeenCalledWith('kali', '', 0, expect.any(AbortSignal)) })
  fireEvent.click(await screen.findByRole('button', { name: '资料/' }))
  await waitFor(() => { expect(b.files).toHaveBeenCalledWith('kali', '/home/guest/资料', 0, expect.any(AbortSignal)) })
  const file = new File(['hello'], 'example.txt')
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('hello').buffer })
  await act(async () => { fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } }) })
  await waitFor(() => { expect(b.upload).toHaveBeenCalledWith('kali', '/home/guest/资料', { name: 'example.txt', entries: [{ path: '', data: 'aGVsbG8=' }] }, expect.any(AbortSignal)) })
  expect(await screen.findByText(/Uploaded/u)).toBeTruthy()
  await b.ctx.fiber.dispose()
})
it('retains the file list after an export error and cancels a pending read', async () => {
  const b = fixture()
  render(<VMFiles client={b.client} id="kali" t={key => vmEn[key]} />)
  await screen.findByRole('button', { name: '资料/' })
  b.download.mockRejectedValueOnce(new Error('File is too large'))
  fireEvent.click(screen.getByRole('button', { name: 'Export report.txt' }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'File is too large')
  expect(screen.getByText('report.txt')).toBeTruthy()
  let signal: AbortSignal | undefined
  b.files.mockImplementationOnce(async (_id, path, _offset?: number, requested?: AbortSignal) => {
    signal = requested
    await new Promise<void>((_resolve, reject) => requested?.addEventListener('abort', () => { reject(new Error('cancelled')) }, { once: true }))
    return { ok: true, value: { path, items: [], nextOffset: null, maxBytes: 1024, maxEntries: 10 } }
  })
  fireEvent.click(screen.getByRole('button', { name: vmEn.refresh }))
  fireEvent.click(await screen.findByRole('button', { name: vmEn.cancel }))
  expect(signal?.aborted).toBe(true)
  await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>('button', { name: vmEn.refresh }).disabled).toBe(false) })
  await b.ctx.fiber.dispose()
})
