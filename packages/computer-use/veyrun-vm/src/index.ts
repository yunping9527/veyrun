/** Managed VM service for guest execution and the local application UI. */
import { Service, type Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-workspace'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { GuestEngine } from '../runtime/engine.mjs'
import type { VMDirectory, VMTransfer, VMConfig, VMView, VMFrame, VMResult, AutonomyState } from './types.ts'

/** Project-owned data locations and cooperative command deadline. */
export interface Config {
  /** Host directory containing managed guest disks, images and private credentials. */
  dataDirectory: string
  /** Host directory containing immutable guest workspace bindings. */
  workspaceDirectory: string
  /** Cooperative deadline for one guest command, in milliseconds. */
  commandTimeoutMs: number
  /** Maximum unencoded bytes accepted in one file transfer tree. */
  fileTransferMaxBytes: number
  /** Maximum files and directories accepted in one transfer tree. */
  fileTransferMaxEntries: number
}
/** Resolve deployment paths explicitly in the application composition. */
export const Config: z<Config> = z.object({
  dataDirectory: z.string().required(), workspaceDirectory: z.string().required(),
  fileTransferMaxBytes: z.number().step(1).min(1).max(67108864).default(33554432),
  fileTransferMaxEntries: z.number().step(1).min(1).max(10000).default(2000),
  commandTimeoutMs: z.number().step(1).min(1000).max(600000).default(120000),
})
declare module '@deepseek-ai/cordis' { interface Context { veyrunVM: VMService } }

/** Host owns the VM pool; clients receive no host execution primitives. */
export class VMService extends TypertRemoteService {
  static inject = ['typert', 'workspaceRegistry']
  static Config = Config
  private engine!: GuestEngine
  constructor(ctx: Context, private readonly config: Config) { super(ctx, 'veyrunVM') }
  protected async [Service.init](): Promise<void> {
    const runtime = await import(new URL('../runtime/engine.mjs', import.meta.url).href) as typeof import('../runtime/engine.mjs')
    const engine = new runtime.GuestEngine(this.config.dataDirectory, this.config.workspaceDirectory, {
      maxBytes: this.config.fileTransferMaxBytes, maxEntries: this.config.fileTransferMaxEntries,
    })
    this.engine = engine
    this.ctx.effect(() => () => engine.close(), 'veyrun: close guest runtime')
    await engine.initialize(this.ctx.workspaceRegistry)
  }
  /** List configured VMs and workspace bindings.
   * @returns redacted guest state.
   */
  @Remote
  list(): VMView[] { return this.engine.list() }
  /** Start one VM or adopt its existing QEMU process.
   * @param id - VM id.
   * @returns updated VMs.
   */
  @Remote
  start(id: string): Promise<VMView[]> { return this.engine.start(id) }
  /** Shut down one guest.
   * @param id - VM id.
   * @returns updated VMs.
   */
  @Remote
  stop(id: string): Promise<VMView[]> { return this.engine.stop(id) }
  /** Change a powered-off VM.
   * @param id - VM id.
   * @param config - CPU, memory, disk and display settings.
   * @returns updated VMs.
   */
  @Remote
  configure(id: string, config: VMConfig): Promise<VMView[]> { return this.engine.configure(id, config) }
  /** Create from a prepared image, up to five VMs.
   * @param name - display name.
   * @param kind - debian or kali.
   * @returns updated VMs.
   */
  @Remote
  create(name: string, kind: string): Promise<VMView[]> { return this.engine.create(name, kind, this.ctx.workspaceRegistry) }
  /** Browse a guest directory, never a Host path.
   * @param id - VM.
   * @param target - absolute guest path.
   * @param offset - page.
   * @param signal - caller lifetime.
   * @returns guest entries and limits.
   */
  @Remote
  files(id: string, target: string, offset: number, signal: AbortSignal): Promise<VMDirectory> {
    return this.engine.files(id, target, offset, signal)
  }
  /** Import one regular file tree without overwriting.
   * @param id - VM.
   * @param target - guest parent.
   * @param tree - relative tree.
   * @param signal - caller lifetime.
   */
  @Remote
  upload(id: string, target: string, tree: VMTransfer, signal: AbortSignal): Promise<void> {
    return this.engine.upload(id, target, tree, signal)
  }
  /** Export a regular guest file tree.
   * @param id - VM.
   * @param target - guest path.
   * @param signal - caller lifetime.
   * @returns bytes and empty directories.
   */
  @Remote
  download(id: string, target: string, signal: AbortSignal): Promise<VMTransfer> { return this.engine.download(id, target, signal) }
  /** Capture the foreground desktop.
   * @param id - VM id.
   * @param signal - caller lifetime.
   * @returns JPEG and observed display state.
   */
  @Remote
  frame(id: string, signal: AbortSignal): Promise<VMFrame> { return this.engine.frame(id, signal) }
  /** Operator keyboard and pointer events inside the VM.
   * @param id - VM id.
   * @param input - guest desktop JSON.
   * @param signal - caller lifetime.
   * @returns guest result.
   */
  @Remote
  input(id: string, input: string, signal: AbortSignal): Promise<VMResult> {
    const parsed: unknown = JSON.parse(input)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('Invalid desktop input')
    return this.engine.execute(id, 'operator', 'input', parsed as Record<string, unknown>, signal, this.config.commandTimeoutMs)
  }
  /** Resolve an immutable Session binding.
   * @param agent - calling Agent.
   * @returns its VM id, or throws for a host folder.
   */
  bound(agent: Agent): string { return this.engine.bound(agent.session.header.cwd) }
  /** Execute only in the caller's VM.
   * @param agent - calling Agent.
   * @param operation - guest capability.
   * @param input - validated tool arguments.
   * @param signal - cancellation.
   * @returns guest output.
   */
  execute(agent: Agent, operation: string, input: Record<string, unknown>, signal: AbortSignal): Promise<VMResult> {
    return this.engine.execute(this.bound(agent), agent.session.id, operation, input, signal, this.config.commandTimeoutMs)
  }
  /** List interrupted tasks eligible for restart recovery.
   * @returns active task identities.
   */
  pending(): SessionId[] { return this.engine.pending().map(id => SessionId(id)) }
  /** Read a durable task checkpoint.
   * @param agent - owner.
   * @returns last state if any.
   */
  state(agent: Agent): AutonomyState | null { return this.engine.state(agent.session.id) }
  /** Save task progress independently of conversation compaction.
   * @param agent - owner.
   * @param state - checkpoint.
   */
  checkpoint(agent: Agent, state: AutonomyState): void { this.engine.checkpoint(agent.session.id, state) }
  /** Hash an action with its observed result.
   * @param operation - capability.
   * @param input - action.
   * @param result - observation.
   * @returns stable digest.
   */
  signature(operation: string, input: Record<string, unknown>, result: VMResult): string {
    return this.engine.signature(operation, input, result)
  }
}
export default VMService
