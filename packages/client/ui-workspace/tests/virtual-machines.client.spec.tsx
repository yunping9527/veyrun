// @vitest-environment jsdom
/** Managed guests are selected and operated without a host directory or permission flow. */
import { Context } from '@deepseek-ai/cordis'
import { bindSnapshotSelector, makeTranslate, TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentProps } from 'react'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId, WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { SidebarRightTabRegistry } from '@deepseek-ai/dsh-client-ui-sidebar-right/src/client/tab-registry.ts'
import { defaultSeed } from '@deepseek-ai/dsh-client-ui-sidebar-right/src/client/contract/seed.ts'
import { VMDesktopPane, openVMDesktop, registerVMDesktop } from '../src/client/vm-sidebar.tsx'
import type { VMView } from '@deepseek-ai/dsh-api-remotes/client'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { VMToolbar, VMSettings } from '../src/client/VirtualMachines.tsx'
import { VMClient } from '../src/client/vm-client.ts'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { vmEn } from '../src/client/vm-locales.ts'

const rfbInstances = vi.hoisted(() => [] as (EventTarget & { scaleViewport: boolean; resizeSession: boolean; disconnect: () => void })[])
const rfbFailure = vi.hoisted(() => ({ error: undefined as Error | undefined }))
const terminalScreen = vi.hoisted(() => ({ attach: vi.fn(), dispose: vi.fn() }))
const agentTerminalScreen = vi.hoisted(() => ({ attach: vi.fn(), dispose: vi.fn() }))
vi.mock('../src/client/vm-agent-terminal-screen.ts', () => ({ attachAgentTerminal: (...args: unknown[]) => {
  agentTerminalScreen.attach(...args)
  const connected = args[4] as () => void
  connected()
  return agentTerminalScreen.dispose
} }))
vi.mock('../src/client/vm-terminal-screen.ts', () => ({ attachTerminal: (...args: unknown[]) => {
  terminalScreen.attach(...args)
  const connected = args[4] as () => void
  connected()
  return terminalScreen.dispose
} }))
vi.mock('@novnc/novnc/lib/rfb', () => ({ default: class extends EventTarget {
  scaleViewport = false
  resizeSession = true
  disconnect = vi.fn()
  constructor() {
    super()
    if (rfbFailure.error !== undefined) throw rfbFailure.error
    rfbInstances.push(this)
    queueMicrotask(() => this.dispatchEvent(new Event('connect')))
  }
} }))

afterEach(() => {
  cleanup(); vi.restoreAllMocks(); rfbInstances.length = 0; rfbFailure.error = undefined
  terminalScreen.attach.mockClear(); terminalScreen.dispose.mockClear()
  agentTerminalScreen.attach.mockClear(); agentTerminalScreen.dispose.mockClear()
})
const t = (key: keyof typeof vmEn) => vmEn[key]
const guest = (id: string, running = false): VMView => ({
  id, name: id, kind: 'kali', workspaceId: `workspace-${id}`, ready: running, running, interfaceMode: 'desktop', phase: '', error: '',
  config: { cpus: 4, memory: 4096, disk: 60, resolution: '1280x800', network: true, awake: true },
})
async function setup(items: VMView[]) {
  const ctx = new Context()
  const result = () => Promise.resolve({ ok: true as const, value: items })
  const list = vi.fn(result), start = vi.fn(result), stop = vi.fn(result)
  const configure = vi.fn(result), create = vi.fn(result)
  const setInterfaceMode = vi.fn(async (id: string, mode: 'desktop' | 'terminal') => ({ ok: true as const,
    value: items.map(vm => vm.id === id ? { ...vm, interfaceMode: mode } : vm) }))
  const frame = vi.fn(async (_id: string, _signal: AbortSignal) => ({ ok: true as const, value: { dataURL: '/guest-frame.jpg', observed: '{"revision":7}' } }))
  const input = vi.fn(async () => ({ ok: true as const, value: { code: 0, text: 'OK' } }))
  const streams: { dispose: ReturnType<typeof vi.fn> }[] = []
  const openStream = (_id: string, _signal: AbortSignal) => {
    let finish: (() => void) | undefined
    const dispose = vi.fn(() => { finish?.() })
    const stream = {
      dispose, send: vi.fn(), end: vi.fn(),
      async *[Symbol.asyncIterator]() { await new Promise<void>((resolve) => { finish = resolve }) },
    }
    streams.push(stream); return stream
  }
  const desktop = vi.fn(openStream)
  const terminal = vi.fn(openStream)
  const watchTerminal = vi.fn((_id: string, _session: SessionId, _signal: AbortSignal) => openStream(_id, _signal))
  new TestRemote(ctx, { veyrunVM: {
    list, start, stop, configure, create, frame, input, desktop, terminal, watchTerminal, setInterfaceMode,
  } })
  const client = new VMClient(ctx)
  await client.refresh()
  const useSnapshot = bindSnapshotSelector(client.store)
  return { ctx, client, useSnapshot, list, start, stop, configure, create, frame, input,
    desktop, terminal, watchTerminal, setInterfaceMode, streams }
}

it('selects a managed guest for a new conversation', async () => {
  const b = await setup([guest('kali'), guest('second')])
  const startSession = vi.fn()
  try {
    render(<VMToolbar client={b.client} useSnapshot={b.useSnapshot} startSession={startSession} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: vmEn.choose }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'second' }))
    expect(startSession).toHaveBeenCalledWith('workspace-second')
    expect(screen.getByRole('button', { name: vmEn.choose }).textContent).toContain('second')
    expect(b.list).toHaveBeenCalledOnce()
  } finally { await b.ctx.fiber.dispose() }
})

it('creates from a prepared image and configures only powered-off guests', async () => {
  const b = await setup([guest('kali')])
  try {
    render(<VMSettings client={b.client} useSnapshot={b.useSnapshot} t={t} />)
    fireEvent.change(screen.getByRole('textbox', { name: vmEn.name }), { target: { value: 'Research' } })
    fireEvent.click(screen.getByRole('button', { name: vmEn.image }))
    fireEvent.click(screen.getByRole('menuitem', { name: vmEn.debian }))
    fireEvent.click(screen.getByRole('button', { name: vmEn.create }))
    await waitFor(() => { expect(b.create).toHaveBeenCalledWith('Research', 'debian') })
    fireEvent.change(screen.getByRole('spinbutton', { name: vmEn.memory }), { target: { value: '8192' } })
    fireEvent.click(screen.getByRole('button', { name: vmEn.save }))
    await waitFor(() => { expect(b.configure).toHaveBeenCalledWith('kali', expect.objectContaining({ memory: 8192 })) })
    await act(async () => { b.client.store.update((state) => { state.items = [guest('kali', true)] }) })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: vmEn.save }).disabled).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: vmEn.memory }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: vmEn.stop }))
    await waitFor(() => { expect(b.stop).toHaveBeenCalledWith('kali') })
  } finally { await b.ctx.fiber.dispose() }
})

it('limits creation to five guests', async () => {
  const b = await setup(Array.from({ length: 5 }, (_, n) => guest(`kali-${n}`)))
  try {
    render(<VMSettings client={b.client} useSnapshot={b.useSnapshot} t={t} />)
    fireEvent.change(screen.getByRole('textbox', { name: vmEn.name }), { target: { value: 'Sixth' } })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: vmEn.create }).disabled).toBe(true)
    expect(b.create).not.toHaveBeenCalled()
  } finally { await b.ctx.fiber.dispose() }
})

it('uses a scaled live desktop without screenshot polling and retains Chinese text input', async () => {
  const b = await setup([guest('kali', true)])
  try {
    const view = render(<VMToolbar client={b.client} useSnapshot={b.useSnapshot} startSession={vi.fn()} t={t} />)
    fireEvent.click(screen.getByRole('button', { name: vmEn.desktop }))
    await screen.findByRole('application', { name: 'kali · Live desktop' })
    await waitFor(() => { expect(screen.queryByRole('status')).toBeNull() })
    expect(rfbInstances[0]).toMatchObject({ scaleViewport: true, resizeSession: false })
    expect(b.desktop).toHaveBeenCalledOnce()
    expect(b.frame).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: vmEn.textInput }))
    fireEvent.change(screen.getByRole('textbox', { name: vmEn.type }), { target: { value: '中文输入' } })
    fireEvent.click(screen.getByRole('button', { name: vmEn.send }))
    await waitFor(() => { expect(b.input).toHaveBeenCalledWith('kali', JSON.stringify({ action: 'type', text: '中文输入' }), expect.any(AbortSignal)) })
    view.unmount()
    expect(b.streams[0]?.dispose).toHaveBeenCalled()
  } finally { await b.ctx.fiber.dispose() }
})


const sid = (value: string) => value as SessionId
const workspaceSnapshot = (): WorkspaceSnapshot => ({
  phase: 'ready', state: 'idle', error: null, archivedSessionIds: [], pinnedSessionIds: [],
  items: ['kali', 'second'].map(id => ({ workspaceId: `workspace-${id}` as WorkspaceId, path: `/vm/${id}`, title: id,
    sessionIds: [sid(id)], createdAt: '', updatedAt: '' })),
})
function paneProps(b: Awaited<ReturnType<typeof setup>>, workspaces: ReturnType<typeof createSnapshotStore<WorkspaceSnapshot>>, session = 'kali', visible = true): ComponentProps<typeof VMDesktopPane> {
  return {
    client: b.client, useSnapshot: b.useSnapshot, useWorkspaces: bindSnapshotSelector(workspaces),
    sessionId: sid(session), t: makeTranslate(vmEn, commonEn),
    useTabInfo: () => ({ tab: { visible } }) as ReturnType<ComponentProps<typeof VMDesktopPane>['useTabInfo']> }
}

it('shows the conversation guest even when the global VM selection is different, then releases capture on hide', async () => {
  const b = await setup([guest('kali', true), guest('second', true)])
  const workspaces = createSnapshotStore(workspaceSnapshot())
  b.client.select('second')
  try {
    const props = paneProps(b, workspaces)
    const view = render(<VMDesktopPane {...props} />)
    expect((await screen.findByRole('application')).getAttribute('aria-label')).toBe('kali · Live desktop')
    expect(b.desktop).toHaveBeenCalledWith('kali', expect.any(AbortSignal))
    const captureSignal = b.desktop.mock.calls[0]?.[1] as AbortSignal
    view.rerender(<VMDesktopPane {...paneProps(b, workspaces, 'second')} />)
    await screen.findByRole('application', { name: 'second · Live desktop' })
    expect(captureSignal.aborted).toBe(true)
    view.rerender(<VMDesktopPane {...paneProps(b, workspaces, 'second', false)} />)
    expect(screen.queryByRole('application')).toBeNull()
    const latestSignal = b.desktop.mock.calls.at(-1)?.[1] as AbortSignal
    expect(latestSignal.aborted).toBe(true)
  } finally { await b.ctx.fiber.dispose() }
})

it('never falls back to the globally selected guest for an unbound conversation', async () => {
  const b = await setup([guest('kali', true)])
  try {
    const props = paneProps(b, createSnapshotStore(workspaceSnapshot()), 'unbound')
    const view = render(<VMDesktopPane {...props} />)
    expect(view.container.textContent).toMatchInlineSnapshot('"This conversation has no virtual machine"')
    expect(b.frame).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
  } finally { await b.ctx.fiber.dispose() }
})

it('offers guest startup without capturing a powered-off desktop', async () => {
  const b = await setup([guest('kali')])
  try {
    render(<VMDesktopPane {...paneProps(b, createSnapshotStore(workspaceSnapshot()))} />)
    expect(b.frame).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: vmEn.start }))
    await waitFor(() => { expect(b.start).toHaveBeenCalledWith('kali') })
  } finally { await b.ctx.fiber.dispose() }
})

it('seeds new sidebars with the VM and restores browser records through the VM renderer', async () => {
  const b = await setup([guest('kali', true)])
  const registered: { name: string; key?: string; component: unknown }[] = []
  const tabs = new SidebarRightTabRegistry(b.ctx)
  b.ctx.provide('sidebarRightTabs', tabs)
  b.ctx.provide('locale', { bind: () => t } as never)
  b.ctx.provide('slots', {
    inject: (_name: string, register: () => () => void) => register(),
    register: (entry: { name: string; key?: string }, component: unknown) => {
      const row = { ...entry, component }; registered.push(row)
      return () => { registered.splice(registered.indexOf(row), 1) }
    },
  } as never)
  try {
    registerVMDesktop(b.ctx, b.client)
    expect(defaultSeed(tabs)).toEqual({ kind: 'virtual-machine', title: vmEn.title })
    expect(tabs.guide().map(entry => entry.kind)).toEqual(['virtual-machine'])
    const legacy = tabs.get('browser')
    expect(legacy?.title('sidebar://browser')).toBe(vmEn.title)
    expect(registered.find(entry => entry.key === legacy?.id && entry.name === 'sidebar.right.pane.tab')?.component).toBe(VMDesktopPane)
  } finally { await b.ctx.fiber.dispose() }
  expect(registered).toEqual([])
})


it('reveals a saved desktop in the current conversation instead of opening duplicate tabs', () => {
  const focus = vi.fn(), toggleExpanded = vi.fn(), openTab = vi.fn()
  const sidebar = {
    mounted: createSnapshotStore(sid('kali')),
    openTabs: createSnapshotStore([{ sessionId: sid('other'), tabId: 'other', kind: 'virtual-machine' },
      { sessionId: sid('kali'), tabId: 'saved-browser', kind: 'browser' }]),
    focus, toggleExpanded, openTab, isExpanded: () => false,
  }
  expect(openVMDesktop(sidebar as never)).toBe(true)
  expect(focus).toHaveBeenCalledWith('saved-browser')
  expect(toggleExpanded).toHaveBeenCalledOnce()
  expect(openTab).not.toHaveBeenCalled()
  sidebar.openTabs.set([])
  openVMDesktop(sidebar as never)
  expect(openTab).toHaveBeenCalledWith('virtual-machine')
})


it('retains the desktop failure and reconnects through a fresh stream without replaying input', async () => {
  const b = await setup([guest('kali', true)])
  try {
    render(<VMDesktopPane {...paneProps(b, createSnapshotStore(workspaceSnapshot()))} />)
    await screen.findByRole('application')
    await act(async () => { rfbInstances[0]?.dispatchEvent(new Event('disconnect')) })
    expect(screen.getByRole('alert').textContent).toMatchInlineSnapshot('"Desktop connection closed. Reconnect to continue."')
    fireEvent.click(screen.getByRole('button', { name: vmEn.retry }))
    await waitFor(() => { expect(b.desktop).toHaveBeenCalledTimes(2) })
    expect(b.streams[0]?.dispose).toHaveBeenCalled()
    expect(b.input).not.toHaveBeenCalled()
  } finally { await b.ctx.fiber.dispose() }
})

it('shows initialization errors in the desktop and lets the user retry without losing the pane', async () => {
  const b = await setup([guest('kali', true)])
  rfbFailure.error = new Error('Desktop initialization failed')
  try {
    render(<VMDesktopPane {...paneProps(b, createSnapshotStore(workspaceSnapshot()))} />)
    expect((await screen.findByRole('alert')).textContent).toBe('Desktop initialization failed')
    expect(b.streams[0]?.dispose).toHaveBeenCalledOnce()
    rfbFailure.error = undefined
    fireEvent.click(screen.getByRole('button', { name: vmEn.retry }))
    await waitFor(() => { expect(screen.queryByRole('status')).toBeNull() })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(b.desktop).toHaveBeenCalledTimes(2)
  } finally { await b.ctx.fiber.dispose() }
})

it('switches the bound VM both ways, closes the inactive transport and keeps file transfer available', async () => {
  const b = await setup([guest('kali', true)])
  try {
    render(<VMDesktopPane {...paneProps(b, createSnapshotStore(workspaceSnapshot()))} />)
    await waitFor(() => { expect(b.desktop).toHaveBeenCalledOnce() })
    fireEvent.click(screen.getByRole('button', { name: vmEn.interfaceTerminal }))
    await waitFor(() => { expect(b.watchTerminal).toHaveBeenCalledExactlyOnceWith('kali', 'kali', expect.any(AbortSignal)) })
    expect(b.terminal).not.toHaveBeenCalled()
    expect(b.setInterfaceMode).toHaveBeenCalledExactlyOnceWith('kali', 'terminal')
    expect(b.streams[0]?.dispose).toHaveBeenCalled()
    expect(screen.queryByRole('application')).toBeNull()
    expect(screen.getByRole('button', { name: vmEn.interfaceTerminal }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: vmEn.files })).toBeTruthy()
    expect(screen.queryByRole('button', { name: vmEn.textInput })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: vmEn.interfaceDesktop }))
    await waitFor(() => { expect(b.desktop).toHaveBeenCalledTimes(2) })
    expect(agentTerminalScreen.dispose).toHaveBeenCalledOnce()
    expect(b.input).not.toHaveBeenCalled()
  } finally { await b.ctx.fiber.dispose() }
})

it('retains the verified mode during a pending switch and exposes a failed switch without losing the desktop', async () => {
  const b = await setup([guest('kali', true)])
  let reject: ((error: Error) => void) | undefined
  b.setInterfaceMode.mockImplementationOnce(() => new Promise((_resolve, failure) => { reject = failure }))
  try {
    render(<VMDesktopPane {...paneProps(b, createSnapshotStore(workspaceSnapshot()))} />)
    fireEvent.click(screen.getByRole('button', { name: vmEn.interfaceTerminal }))
    fireEvent.click(screen.getByRole('button', { name: vmEn.interfaceTerminal }))
    expect(screen.getByRole<HTMLButtonElement>('button', { name: vmEn.interfaceDesktop }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: vmEn.interfaceDesktop }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByRole('status').map(node => node.textContent)).toContain(vmEn.interfaceSwitching)
    await act(async () => { reject?.(new Error('Display service failed')) })
    expect(b.setInterfaceMode).toHaveBeenCalledOnce()
    expect(screen.getByRole('alert').textContent).toBe('Display service failed')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: vmEn.interfaceTerminal }).disabled).toBe(false)
    expect(screen.getByRole('application')).toBeTruthy()
    expect(b.terminal).not.toHaveBeenCalled()
  } finally { await b.ctx.fiber.dispose() }
})

it('follows the selected conversation on the same VM and reconnects a failed viewer without starting a shell', async () => {
  const b = await setup([{ ...guest('kali', true), interfaceMode: 'terminal' }])
  const initial = workspaceSnapshot()
  const snapshot: WorkspaceSnapshot = { ...initial, items: initial.items.map(item =>
    item.workspaceId === 'workspace-kali' ? { ...item, sessionIds: [...item.sessionIds, sid('another')] } : item) }
  const workspaces = createSnapshotStore(snapshot)
  try {
    const view = render(<VMDesktopPane {...paneProps(b, workspaces)} />)
    await waitFor(() => { expect(b.watchTerminal).toHaveBeenCalledOnce() })
    expect(screen.getByRole('status').textContent).toBe(vmEn.agentTerminalWaiting)
    expect(screen.getByRole('status').textContent).toMatchSnapshot()
    const oldSignal = b.watchTerminal.mock.calls[0]![2]
    view.rerender(<VMDesktopPane {...paneProps(b, workspaces, 'another')} />)
    await waitFor(() => { expect(b.watchTerminal).toHaveBeenCalledTimes(2) })
    expect(oldSignal.aborted).toBe(true)
    expect(b.watchTerminal.mock.calls[1]?.slice(0, 2)).toEqual(['kali', 'another'])
    const fail = agentTerminalScreen.attach.mock.calls[1]![5] as (error: string) => void
    await act(async () => { fail('connection lost') })
    expect(screen.getByRole('alert').textContent).toContain(vmEn.agentTerminalDisconnected)
    fireEvent.click(screen.getByRole('button', { name: vmEn.retry }))
    await waitFor(() => { expect(b.watchTerminal).toHaveBeenCalledTimes(3) })
    view.rerender(<VMDesktopPane {...paneProps(b, workspaces, 'another', false)} />)
    expect(b.watchTerminal.mock.calls[2]![2].aborted).toBe(true)
    expect(b.terminal).not.toHaveBeenCalled()
    expect(b.input).not.toHaveBeenCalled()
  } finally { await b.ctx.fiber.dispose() }
})
