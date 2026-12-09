/** Client state for managed virtual machines; probes only on explicit refresh. */
import type { FileActions } from '@deepseek-ai/dsh-client-ui-file-actions/client'
import type { FileDragActions } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { RemoteStreamHandle } from '@deepseek-ai/dsh-typert-protocol'
import type { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { VMTransfer, VMDirectory, VMView, VMConfig, VMFrame } from '@deepseek-ai/dsh-api-remotes/client'
import type { VMInterfaceMode } from '@deepseek-ai/dsh-veyrun-vm/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Observable VM configuration and selected sidebar filter. */
export interface VMState { items: VMView[]; selected: string; busy: boolean; error: string | null }
/** VM commands keep loading and errors visible across settings and sidebar. */
export class VMClient {
  /** Shared VM list, selection and operation state. */
  readonly store = createSnapshotStore<VMState>({ items: [], selected: '', busy: false, error: null })
  /** Native/browser transfer actions supplied by the application transfer owner. */
  dragActions: FileDragActions | undefined
  /** Original-byte download/save operations supplied by the file action owner. */
  fileActions: FileActions | undefined
  private pending: Promise<void> | undefined
  constructor(private readonly ctx: Context) {}
  /** Adopt a selection without rebinding an existing conversation.
   * @param id - configured VM id.
   */
  select(id: string): void { this.store.update((state) => { state.selected = id }) }
  /** Load once or explicitly refresh.
   * @returns completion after updating visible state.
   */
  refresh(): Promise<void> {
    if (this.pending !== undefined) return this.pending
    this.pending = this.update(() => this.ctx.remote.veyrunVM.list()).finally(() => { this.pending = undefined })
    return this.pending
  }
  private async update(action: () => ReturnType<Context['remote']['veyrunVM']['list']>): Promise<void> {
    this.store.update((state) => { state.busy = true; state.error = null })
    try {
      const result = await action()
      if (!result.ok) throw new Error(result.error.message)
      this.store.update((state) => {
        state.items = result.value
        if (!state.items.some(vm => vm.id === state.selected)) state.selected = state.items[0]?.id ?? ''
      })
    } catch (error) { this.store.update((state) => { state.error = error instanceof Error ? error.message : String(error) }) }
    finally { this.store.update((state) => { state.busy = false }) }
  }
  /** Power on or adopt a running guest.
   * @param id - VM id.
   * @returns refreshed state.
   */
  start(id: string): Promise<void> { return this.update(() => this.ctx.remote.veyrunVM.start(id)) }
  /** Shut down a guest.
   * @param id - VM id.
   * @returns refreshed state.
   */
  stop(id: string): Promise<void> { return this.update(() => this.ctx.remote.veyrunVM.stop(id)) }
  /** Change the interface shared by every conversation on this VM.
   * @param id - VM identity.
   * @param mode - desktop or command-only operation.
   * @returns refreshed verified state.
   */
  setInterfaceMode(id: string, mode: VMInterfaceMode): Promise<void> {
    return this.update(() => this.ctx.remote.veyrunVM.setInterfaceMode(id, mode))
  }
  /** Open an independent operator root PTY in the guest.
   * @param id - VM identity.
   * @param signal - view lifetime.
   * @returns ordered terminal output and input stream.
   */
  terminal(id: string, signal: AbortSignal): RemoteStreamHandle<string, string> { return this.ctx.remote.veyrunVM.terminal(id, signal) }
  /** Follow only this conversation's real shell and persistent terminal output.
   * @param id - bound VM identity.
   * @param sessionId - selected conversation.
   * @param signal - viewer lifetime.
   * @returns read-only stream, independent of Agent reads and writes.
   */
  watchTerminal(id: string, sessionId: SessionId, signal: AbortSignal) {
    return this.ctx.remote.veyrunVM.watchTerminal(id, sessionId, signal)
  }
  /** Save guest hardware configuration.
   * @param id - VM id.
   * @param config - hardware.
   * @returns refreshed state.
   */
  configure(id: string, config: VMConfig): Promise<void> { return this.update(() => this.ctx.remote.veyrunVM.configure(id, config)) }
  /** Create from a prepared distribution.
   * @param name - display name.
   * @param kind - image.
   * @returns refreshed state.
   */
  create(name: string, kind: string): Promise<void> { return this.update(() => this.ctx.remote.veyrunVM.create(name, kind)) }
  /** Browse only the selected guest filesystem.
   * @param id - managed guest identifier.
   * @param target - absolute guest directory.
   * @param offset - listing offset.
   * @param signal - caller lifetime.
   * @returns guest entries and transfer limits.
   */
  async files(id: string, target: string, offset: number, signal: AbortSignal): Promise<VMDirectory> {
    const result = await this.ctx.remote.veyrunVM.files(id, target, offset, signal)
    if (!result.ok) throw new Error(result.error.message)
    return result.value
  }
  /** Upload one tree; existing guest names are never overwritten.
   * @param id - managed guest identifier.
   * @param target - absolute guest parent directory.
   * @param tree - regular file and directory tree.
   * @param signal - caller lifetime.
   */
  async upload(id: string, target: string, tree: VMTransfer, signal: AbortSignal): Promise<void> {
    const result = await this.ctx.remote.veyrunVM.upload(id, target, tree, signal)
    if (!result.ok) throw new Error(result.error.message)
  }
  /** Export a regular guest file or folder.
   * @param id - managed guest identifier.
   * @param target - absolute guest file or directory.
   * @param signal - caller lifetime.
   * @returns file bytes and explicit empty directories.
   */
  async download(id: string, target: string, signal: AbortSignal): Promise<VMTransfer> {
    const result = await this.ctx.remote.veyrunVM.download(id, target, signal)
    if (!result.ok) throw new Error(result.error.message)
    return result.value
  }
  /** Attach live operator screen and input without joining the Agent command queue.
   * @param id - configured VM id.
   * @param signal - view lifetime.
   * @returns one ordered duplex stream; callers dispose it when the view closes.
   */
  desktop(id: string, signal: AbortSignal): RemoteStreamHandle<string, string> {
    return this.ctx.remote.veyrunVM.desktop(id, signal)
  }
  /** Capture the current guest foreground.
   * @param id - VM id.
   * @param signal - preview lifetime.
   * @returns screenshot.
   */
  async frame(id: string, signal: AbortSignal): Promise<VMFrame> {
    const response = await this.ctx.remote.veyrunVM.frame(id, signal)
    if (!response.ok) throw new Error(response.error.message)
    return response.value
  }
  /** Send pointer or keyboard input to the guest.
   * @param id - VM id.
   * @param action - guest input.
   * @param signal - preview lifetime.
   */
  async input(id: string, action: Record<string, unknown>, signal: AbortSignal): Promise<void> {
    const response = await this.ctx.remote.veyrunVM.input(id, JSON.stringify(action), signal)
    if (!response.ok) throw new Error(response.error.message)
    if (response.value.code !== 0) throw new Error(response.value.text)
  }
}
