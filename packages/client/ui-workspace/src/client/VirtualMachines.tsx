/** Managed VM settings and a foreground desktop viewer. */
import { useCallback, useState } from 'react'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Button, Menu, Modal, IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { VMView } from '@deepseek-ai/dsh-api-remotes/client'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { VMClient, VMState } from './vm-client.ts'
import type { VMT } from './vm-locales.ts'
import css from './VirtualMachines.module.css'
import { VMDesktop } from './VMDesktop.tsx'

/** Shared select uses the same popup treatment as the rest of DSH. */
function Choice({ label, value, items, change, disabled }: {
  label: string
  value: string
  items: { id: string; label: string }[]
  change: (id: string) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => { setOpen(false) }, [])
  const toggle = useCallback(() => { setOpen(value => !value) }, [])
  const select = useCallback((id: string) => { change(id); setOpen(false) }, [change])
  return <Menu open={open} portal minWidthFromAnchor maxVisibleRows={6} items={items} selectedId={value}
    className={css.choice} onClose={close} onSelect={select}
    anchor={<Button variant="outline" className={css.choiceButton} disabled={disabled} aria-label={label}
      aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
      <span>{items.find(item => item.id === value)?.label ?? label}</span><IconChevronDownOutlineRegular size={14} />
    </Button>} />
}

/** Sidebar VM switcher and desktop action.
 * @param props - framework hook and managed guest commands.
 * @returns compact VM toolbar.
 */
export function VMToolbar({ client, useSnapshot, startSession, openDesktop, t }: {
  client: VMClient
  useSnapshot: SnapshotSelectorHook<VMState>
  startSession: (id: WorkspaceId) => void
  openDesktop?: (() => boolean) | undefined
  t: VMT
}) {
  const state = useSnapshot(value => value)
  const [preview, setPreview] = useState(false)
  const selected = state.items.find(item => item.id === state.selected)
  const select = useCallback((id: string) => {
    client.select(id)
    const vm = state.items.find(item => item.id === id)
    if (vm !== undefined) startSession(vm.workspaceId as WorkspaceId)
  }, [client, state.items, startSession])
  const showDesktop = useCallback(() => { if (openDesktop?.() !== true) setPreview(true) }, [openDesktop])
  const closeDesktop = useCallback(() => { setPreview(false) }, [])
  return <div className={css.toolbar}>
    <Choice label={t('choose')} value={state.selected} items={state.items.map(item => ({ id: item.id, label: item.name }))}
      change={select} />
    {selected !== undefined && <Button variant="ghost" size="sm" onClick={showDesktop}>{t('desktop')}</Button>}
    {state.error !== null && <p role="alert" className={css.error}>{state.error}</p>}
    {preview && selected !== undefined && <Desktop client={client} vm={selected} t={t} close={closeDesktop} />}
  </div>
}

function Desktop({ client, vm, t, close }: { client: VMClient; vm: VMView; t: VMT; close: () => void }) {
  return <Modal open title={`${vm.name} · ${t('preview')}`} onClose={close} closeLabel={t('close')} className={css.desktopModal ?? ''}>
    <VMDesktop key={vm.id} client={client} vm={vm} t={t} />
  </Modal>
}

/** VM settings entry injected with a framework-bound snapshot hook. */
export interface VMSettingsProps { client: VMClient; useSnapshot: SnapshotSelectorHook<VMState>; t: VMT }
/** Manage VM power, prepared images and virtual hardware.
 * @param props - current client state.
 * @returns settings cards.
 */
export function VMSettings({ client, useSnapshot, t }: VMSettingsProps) {
  const state = useSnapshot(value => value)
  const [name, setName] = useState('')
  const [kind, setKind] = useState('kali')
  const [preview, setPreview] = useState<VMView>()
  const refresh = useCallback(() => { void client.refresh() }, [client])
  const create = useCallback(() => { void client.create(name, kind) }, [client, name, kind])
  const closeDesktop = useCallback(() => { setPreview(undefined) }, [])
  return <section className={css.settings}>
    <div className={css.inline}><h2>{t('title')}</h2>
      <Button variant="outline" size="sm" disabled={state.busy} onClick={refresh}>{t('refresh')}</Button>
    </div>
    <p className={css.hint}>{t('hint')}</p>
    {state.error !== null && <p role="alert" className={css.error}>{state.error}</p>}
    {state.items.map(vm => <VMCard key={vm.id} client={client} vm={vm} busy={state.busy} preview={setPreview} t={t} />)}
    <div className={css.card}>
      <h3>{t('create')}</h3><p className={css.hint}>{t('limit')}</p>
      <label>{t('name')}<input value={name} onChange={(event) => { setName(event.target.value) }} maxLength={40} /></label>
      <label>{t('image')}<Choice label={t('image')} value={kind}
        items={[{ id: 'kali', label: t('kali') }, { id: 'debian', label: t('debian') }]} change={setKind} /></label>
      <Button variant="primary" disabled={state.busy || state.items.length >= 5 || !name.trim()} onClick={create}>{t('create')}</Button>
    </div>
    {preview !== undefined && <Desktop client={client} vm={preview} t={t} close={closeDesktop} />}
  </section>
}
function VMCard({ client, vm, busy, preview, t }: {
  client: VMClient
  vm: VMView
  busy: boolean
  preview: (vm: VMView) => void
  t: VMT
}) {
  const [draft, setDraft] = useState(vm.config)
  const power = useCallback(() => { void (vm.running ? client.stop(vm.id) : client.start(vm.id)) }, [client, vm.id, vm.running])
  const showDesktop = useCallback(() => { preview(vm) }, [preview, vm])
  const save = useCallback(() => { void client.configure(vm.id, draft) }, [client, vm.id, draft])
  return <div className={css.card}>
    <div className={css.inline}><h3>{vm.name}</h3>
      <span className={vm.ready ? css.ready : css.hint}>{t(vm.ready ? 'ready' : vm.running ? 'running' : 'stopped')}</span>
    </div>
    <span className={css.hint}>{vm.kind} · {t('full')}</span>
    <div className={css.hardware}>{(['cpus', 'memory', 'disk'] as const).map(field => <label key={field}>{t(field)}
      <input type="number" value={draft[field]} disabled={vm.running || busy} min={field === 'memory' ? 1024 : 1}
        onChange={(event) => { setDraft({ ...draft, [field]: Number(event.target.value) }) }} /></label>)}</div>
    <div className={css.inline}>
      <Button variant="outline" disabled={busy} onClick={power}>{t(vm.running ? 'stop' : 'start')}</Button>
      <Button variant="outline" disabled={busy || !vm.running} onClick={showDesktop}>{t('desktop')}</Button>
      <Button variant="primary" disabled={busy || vm.running} onClick={save}>{t('save')}</Button>
    </div>
  </div>
}
