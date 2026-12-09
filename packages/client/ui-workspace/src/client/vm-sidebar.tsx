/** Managed guest desktop contribution to DSH's existing right sidebar. */
import type { Context } from '@deepseek-ai/cordis'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { VMView } from '@deepseek-ai/dsh-api-remotes/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { VMClient, VMState } from './vm-client.ts'
import { VMDesktop } from './VMDesktop.tsx'
import css from './VirtualMachines.module.css'

const VM_KIND = 'virtual-machine'
const VM_ID = 'veyrun.virtual-machine'
const LEGACY_ID = 'veyrun.virtual-machine.legacy-browser'

/** Reveal an existing guest tab before creating another one.
 * @param sidebar - existing sidebar navigation service.
 * @returns false when no conversation is mounted.
 */
export function openVMDesktop(sidebar: Context['sidebarRight']): boolean {
  const sessionId = sidebar.mounted.getSnapshot()
  if (sessionId === undefined) return false
  const existing = sidebar.openTabs.getSnapshot().find(tab => tab.sessionId === sessionId && [VM_KIND, 'browser', 'guide'].includes(tab.kind))
  if (existing === undefined) sidebar.openTab(VM_KIND)
  else {
    sidebar.focus(existing.tabId)
    if (!sidebar.isExpanded()) sidebar.toggleExpanded()
  }
  return true
}

type PaneProps = Pick<PropsRuntime<'sidebar.right.pane.tab'>, 'sessionId' | 'useWorkspaces' | 'useTabInfo'> & PropsLocale<'veyrun.vm'> & InjectFace<{
  client: VMClient
  hooks: { snapshot: HostObservable<VMState> }
}>

/** Resolve a guest exclusively from the conversation's saved workspace membership.
 * @param items - configured guests.
 * @param workspaces - current workspace membership.
 * @param sessionId - conversation being rendered.
 * @returns its bound guest, never the global VM selection.
 */
export function boundMachine(items: readonly VMView[], workspaces: WorkspaceSnapshot, sessionId: SessionId): VMView | undefined {
  const workspace = workspaces.items.find(item => item.sessionIds.includes(sessionId))
  return items.find(vm => vm.workspaceId === workspace?.workspaceId)
}

/** Render the conversation's guest and release capture when its tab is hidden.
 * @param props - slot-bound conversation, VM snapshot and commands.
 * @returns guest desktop or localized missing-binding state.
 */
export function VMDesktopPane({ client, sessionId, useWorkspaces, useSnapshot, useTabInfo, t }: PaneProps) {
  const items = useSnapshot(state => state.items)
  const machine = useWorkspaces(state => boundMachine(items, state, sessionId))
  const error = useSnapshot(state => state.error)
  const pending = useSnapshot(state => state.busy && state.items.length === 0)
  const { tab } = useTabInfo()
  return <section className={css.desktopPane} aria-label={t('title')}>
    {machine !== undefined && error !== null && <p role="alert" className={css.error}>{error}</p>}
    {machine === undefined ? <div className={css.desktopEmpty}>
      <p role={error === null ? 'status' : 'alert'}>{error ?? t(pending ? 'loading' : 'unbound')}</p>
    </div> : tab.visible && <VMDesktop key={sessionId} client={client} vm={machine} sessionId={sessionId} t={t} />}
  </section>
}

function VMDesktopTitle({ sessionId, useWorkspaces, useSnapshot, t }: PaneProps) {
  const items = useSnapshot(state => state.items)
  const machine = useWorkspaces(state => boundMachine(items, state, sessionId))
  return <>{machine?.name ?? t('title')}</>
}

/** Register the default VM tab and render previously saved browser tabs as guest desktops.
 * @param ctx - scope with the existing sidebar services.
 * @param client - shared managed VM client.
 */
export function registerVMDesktop(ctx: Context, client: VMClient): void {
  const t = ctx.locale.bind('veyrun.vm')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: VM_ID, kind: VM_KIND, priority: 'builtin', title: () => t('title'),
    guide: [{ id: 'desktop', order: 10, title: () => t('desktop') }],
  }), 'veyrun: desktop tab')
  // Saved layouts keep their record identity; no host browser provider is loaded.
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: LEGACY_ID, kind: 'browser', priority: 'builtin', title: () => t('title'),
  }), 'veyrun: saved browser desktop')
  for (const key of [VM_ID, LEGACY_ID]) {
    ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab', key, locale: 'veyrun.vm',
      inject: () => ({ client, hooks: { snapshot: client.store } }),
    }, VMDesktopPane)), `veyrun: ${key} body`)
    ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
      name: 'sidebar.right.pane.tab.title', key, locale: 'veyrun.vm',
      inject: () => ({ client, hooks: { snapshot: client.store } }),
    }, VMDesktopTitle)), `veyrun: ${key} title`)
  }
  ctx.effect(() => ctx.slots.inject('sidebar.right.tab.guide', () => ctx.slots.register({
    name: 'sidebar.right.tab.guide', select: () => true, locale: 'veyrun.vm',
    inject: () => ({ client, hooks: { snapshot: client.store } }),
  }, VMDesktopPane)), 'veyrun: restored guide desktop')
}
