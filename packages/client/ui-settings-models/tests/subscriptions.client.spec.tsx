// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { bindSnapshotSelector, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import type { SubscriptionStatus, SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { SubscriptionPage } from '../src/client/subscriptions.ts'
import { SubscriptionPanel } from '../src/client/SubscriptionPanel.tsx'
import type { ModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function bench() {
  const ctx = new Context()
  const status = vi.fn(async (tool: 'codex' | 'cursor') => ({ ok: true as const, value: { tool, state: 'signed-out', models: [] } satisfies SubscriptionStatus }))
  const login = vi.fn(async () => ({ ok: true as const, value: { state: 'pending' as const, url: 'https://cursor.com/loginDeepControl?test=1' } }))
  new TestRemote(ctx, { subscriptionModels: { status, login } })
  const writeSettings = vi.fn(async () => ({ kind: 'written' as const, view: namespace }))
  const operations: ModelsOperations = { writeSettings, storeCredential: vi.fn(), removeCredential: vi.fn(), discoverModels: vi.fn() }
  const page = new SubscriptionPage(ctx, operations)
  const namespace: SettingsNamespaceView = {
    ns: 'llm-subscription', revision: 0, schema: {}, autoGenerate: false, applies: 'live',
    value: { codex: { model: 'auto', reasoningEffort: '' }, cursor: { model: 'auto', reasoningEffort: '' } },
    base: {}, user: {}, secrets: [],
  }
  function View() {
    const snapshot = bindSnapshotSelector(page.store)(value => value)
    return <SubscriptionPanel page={page} state={snapshot} models={{ status: 'ready', error: null, credentialError: null, writable: true, rows: [], namespaces: new Map([['llm-subscription', namespace]]) }} t={key => en[key]} />
  }
  return { ctx, page, status, login, writeSettings, View }
}

it('loads subscription status once and permits saving auto while signed out', async () => {
  const b = bench()
  render(<b.View />)
  await waitFor(() =>{  expect(b.status).toHaveBeenCalledTimes(2) })
  await waitFor(() =>{  expect(screen.getAllByText(en.subscriptionSignedOut)).toHaveLength(2) })
  fireEvent.click(screen.getAllByRole('button', { name: en.apply })[0]!)
  await waitFor(() =>{  expect(b.writeSettings).toHaveBeenCalledWith('llm-subscription', [{ op: 'set', path: ['codex'], value: { model: 'auto', reasoningEffort: '' } }], undefined) })
  await waitFor(() =>{  expect(screen.getByText(en.subscriptionSaved)).toBeTruthy() })
  expect(b.status).toHaveBeenCalledTimes(2)
  await b.ctx.fiber.dispose()
})

it('refreshes only the explicitly selected tool', async () => {
  const b = bench()
  render(<b.View />)
  await waitFor(() =>{  expect(screen.getAllByText(en.subscriptionSignedOut)).toHaveLength(2) })
  fireEvent.click(screen.getAllByRole('button', { name: en.subscriptionRefresh })[1]!)
  await waitFor(() =>{  expect(b.status).toHaveBeenLastCalledWith('cursor', true) })
  expect(b.status).toHaveBeenCalledTimes(3)
  await b.ctx.fiber.dispose()
})

it('offers actual models and only the selected model reasoning efforts', async () => {
  const b = bench()
  render(<b.View />)
  await waitFor(() =>{  expect(screen.getAllByText(en.subscriptionSignedOut)).toHaveLength(2) })
  await act(async () => { b.page.store.update((state) => { state.status.codex = { tool: 'codex', state: 'ready', models: [{ id: 'model-a', name: 'Model A', efforts: ['low', 'high'] }] } }) })
  const model = screen.getAllByRole('button', { name: en.model })[0]!
  fireEvent.click(model)
  expect(screen.getByRole('menuitem', { name: 'Model A' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: en.subscriptionEffort })).toBeNull()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Model A' }))
  const effort = screen.getByRole('button', { name: en.subscriptionEffort })
  fireEvent.click(effort)
  fireEvent.click(screen.getByRole('menuitem', { name: 'high' }))
  fireEvent.click(screen.getAllByRole('button', { name: en.apply })[0]!)
  await waitFor(() =>{  expect(b.writeSettings).toHaveBeenCalledWith('llm-subscription', [{ op: 'set', path: ['codex'], value: { model: 'model-a', reasoningEffort: 'high' } }], undefined) })
  fireEvent.click(model)
  fireEvent.click(screen.getByRole('menuitem', { name: en.subscriptionAuto }))
  expect(screen.queryByRole('button', { name: en.subscriptionEffort })).toBeNull()
  await b.ctx.fiber.dispose()
})

it('opens authorization directly when the native shell rejects blank popup windows', async () => {
  const b = bench()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  render(<b.View />)
  await waitFor(() =>{  expect(screen.getAllByText(en.subscriptionSignedOut)).toHaveLength(2) })
  fireEvent.click(screen.getAllByRole('button', { name: en.subscriptionLogin })[1]!)
  await waitFor(() =>{  expect(open).toHaveBeenLastCalledWith('https://cursor.com/loginDeepControl?test=1', '_blank', 'noopener,noreferrer') })
  expect(screen.getByRole('link', { name: en.subscriptionOpenLogin }).getAttribute('href')).toBe('https://cursor.com/loginDeepControl?test=1')
  expect(b.login).toHaveBeenCalledWith('cursor')
  await b.ctx.fiber.dispose()
})

it('keeps the selected model and shows a rejected settings write', async () => {
  const b = bench()
  b.writeSettings.mockRejectedValueOnce(new Error('Settings are read only'))
  render(<b.View />)
  await waitFor(() =>{  expect(screen.getAllByText(en.subscriptionSignedOut)).toHaveLength(2) })
  fireEvent.click(screen.getAllByRole('button', { name: en.apply })[0]!)
  await waitFor(() =>{  expect(screen.getByRole('alert').textContent).toContain('Settings are read only') })
  expect(screen.queryByText(en.subscriptionSaved)).toBeNull()
  expect(screen.getAllByRole('button', { name: en.model })[0]!.textContent).toContain(en.subscriptionAuto)
  await b.ctx.fiber.dispose()
})
