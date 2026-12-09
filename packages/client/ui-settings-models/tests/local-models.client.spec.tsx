// @vitest-environment jsdom
/** Discovery state is shared across tab switches and saved as a keyless local API route. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { bindSnapshotSelector, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import type { LocalModelServer } from '@deepseek-ai/dsh-api-remotes/client'
import { LocalModelsPage } from '../src/client/local-models.ts'
import { LocalModelsPanel } from '../src/client/LocalModelsPanel.tsx'
import type { ModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const servers: LocalModelServer[] = [{
  provider: 'local-fixture', name: 'Ollama', baseURL: 'http://127.0.0.1:11434/v1', state: 'ready', models: [
    { id: 'text:4b', name: 'Text model', contextWindow: 32768, maxTokens: 2048, input: ['text'] },
    { id: 'vision:4b', name: 'Vision model', contextWindow: 8192, maxTokens: 2048, input: ['text', 'image'] },
  ],
}]
function bench(writable = true) {
  const ctx = new Context()
  const scan = vi.fn(async () => ({ ok: true as const, value: servers }))
  const prepare = vi.fn(async (_address: string, id: string) => ({
    ok: true as const, value: servers[0]!.models.find(model => model.id === id)!,
  }))
  new TestRemote(ctx, { localModels: { scan, prepare } })
  const writeSettings = vi.fn<ModelsOperations['writeSettings']>(async () => ({ kind: 'refused', message: 'Read only' }))
  const page = new LocalModelsPage(ctx, { writeSettings, storeCredential: vi.fn(), removeCredential: vi.fn(), discoverModels: vi.fn() })
  const onSaved = vi.fn()
  function View() {
    const state = bindSnapshotSelector(page.store)(value => value)
    return <LocalModelsPanel page={page} state={state} writable={writable} onSaved={onSaved} t={key => en[key]} />
  }
  return { ctx, page, scan, prepare, writeSettings, View, onSaved }
}

it('detects once and retains both models when the settings panel remounts', async () => {
  const b = bench()
  await act(async () => { b.page.load(); b.page.load() })
  const view = render(<b.View />)
  fireEvent.click(screen.getByRole('button', { name: en.model }))
  expect(screen.getByRole('menuitem', { name: 'Ollama · Vision model' })).toBeTruthy()
  view.unmount()
  render(<b.View />)
  await act(async () => { b.page.load() })
  expect(b.scan).toHaveBeenCalledTimes(1)
  expect(b.scan).toHaveBeenCalledWith('', false)
  await b.ctx.fiber.dispose()
})

it('saves the selected model with detected context and image capability, showing refusals', async () => {
  const b = bench()
  await act(async () => { await b.page.scan('') })
  render(<b.View />)
  fireEvent.click(screen.getByRole('button', { name: en.model }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ollama · Vision model' }))
  fireEvent.click(screen.getByRole('button', { name: en.apply }))
  await waitFor(() =>{  expect(screen.getByRole('alert').textContent).toBe('Read only') })
  expect(b.writeSettings).toHaveBeenCalledWith('llm-pi-ai', [{ op: 'set', path: ['providers', 'local-fixture'], value: {
    displayName: 'Ollama', api: 'openai-completions', baseURL: 'http://127.0.0.1:11434/v1', defaultContextWindow: 8192, defaultMaxTokens: 2048, defaultInput: ['text', 'image'], headers: { Authorization: 'Bearer local' },
    models: [{ id: 'vision:4b', name: 'Vision model', contextWindow: 8192, maxTokens: 2048, input: ['text', 'image'] }],
  } }], undefined)
  expect(b.onSaved).not.toHaveBeenCalled()
  await b.ctx.fiber.dispose()
})

it('does not save with read-only settings and permits explicit rescan', async () => {
  const b = bench(false)
  await act(async () => { await b.page.scan('') })
  render(<b.View />)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: en.apply }).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: en.localRescan }))
  await waitFor(() =>{  expect(b.scan).toHaveBeenCalledTimes(2) })
  expect(b.scan).toHaveBeenLastCalledWith('', true)
  await b.ctx.fiber.dispose()
})

it('keeps the old model list and displays a failed refresh', async () => {
  const b = bench()
  await b.page.scan('')
  b.scan.mockRejectedValueOnce(new Error('Local service unavailable'))
  render(<b.View />)
  fireEvent.click(screen.getByRole('button', { name: en.localRescan }))
  await waitFor(() =>{  expect(screen.getByRole('alert').textContent).toBe('Local service unavailable') })
  fireEvent.click(screen.getByRole('button', { name: en.model }))
  expect(screen.getByRole('menuitem', { name: 'Ollama · Text model' })).toBeTruthy()
  await b.ctx.fiber.dispose()
})


it('keeps the selected model when the settings section remounts', async () => {
  const b = bench()
  await act(async () => { await b.page.scan('') })
  const view = render(<b.View />)
  fireEvent.click(screen.getByRole('button', { name: en.model }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ollama · Vision model' }))
  view.unmount(); render(<b.View />)
  expect(screen.getByRole('button', { name: en.model }).textContent).toContain('Vision model')
  expect(b.scan).toHaveBeenCalledOnce()
  await b.ctx.fiber.dispose()
})

it('persists prepared inference capacities and refuses to save when preparation fails', async () => {
  const b = bench()
  const model = { ...servers[0]!.models[0]!, id: 'veyrun/prepared:latest', contextWindow: 16384, maxTokens: 8192 }
  b.prepare.mockResolvedValueOnce({ ok: true, value: model })
  await b.page.save(servers[0]!, servers[0]!.models[0]!)
  expect(b.writeSettings.mock.calls[0]?.[1][0]).toMatchObject({ value: {
    defaultContextWindow: 16384, defaultMaxTokens: 8192, models: [model],
  } })
  b.prepare.mockRejectedValueOnce(new Error('Ollama is unavailable'))
  expect(await b.page.save(servers[0]!, servers[0]!.models[0]!)).toBe('Ollama is unavailable')
  expect(b.writeSettings).toHaveBeenCalledOnce()
  await b.ctx.fiber.dispose()
})

it('saves a custom display name without changing inference IDs or capacities', async () => {
  const b = bench()
  await act(async () => { await b.page.scan('') })
  render(<b.View />)
  fireEvent.change(screen.getByRole('textbox', { name: en.localDisplayName }), { target: { value: 'My local AI' } })
  fireEvent.click(screen.getByRole('button', { name: en.apply }))
  await waitFor(() => { expect(b.writeSettings).toHaveBeenCalledOnce() })
  expect(b.writeSettings.mock.calls[0]?.[1][0]).toMatchObject({ value: { models: [
    { id: 'text:4b', name: 'My local AI', contextWindow: 32768, maxTokens: 2048, input: ['text'] },
  ] } })
  await b.ctx.fiber.dispose()
})

it.each([false, true])('saves explicit Ollama thinking mode %s instead of inheriting the server default', async (enabled) => {
  const b = bench()
  const model = { ...servers[0]!.models[0]!, thinking: { enabled } }
  b.prepare.mockResolvedValueOnce({ ok: true, value: model })
  await b.page.save(servers[0]!, model)
  expect(b.writeSettings.mock.calls[0]?.[1]).toMatchObject([{ value: {
    reasoning: enabled ? 'high' : 'off', compat: { supportsReasoningEffort: true },
    models: [{ reasoningEfforts: { off: 'none', high: 'high' } }],
  } }])
  await b.ctx.fiber.dispose()
})
