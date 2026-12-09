/** Managed VM service for guest execution and the local application UI. */
import { Service, type Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService, type RemoteStream } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-workspace'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { VMExecutionModes } from './execution-mode.ts'
import type { VMAgentTerminalEvent, VMExecutionMode, VMExecutionState, VMInterfaceMode } from './types.ts'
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
  /** Maximum recent raw terminal bytes replayed per conversation, in memory. */
  terminalReplayBytes: number
  /** Maximum retained conversation terminal mirrors; older entries expire first. */
  terminalReplaySessions: number
}
/** Resolve deployment paths explicitly in the application composition. */
export const Config: z<Config> = z.object({
  dataDirectory: z.string().required(), workspaceDirectory: z.string().required(),
  fileTransferMaxBytes: z.number().step(1).min(1).max(67108864).default(33554432),
  fileTransferMaxEntries: z.number().step(1).min(1).max(10000).default(2000),
  commandTimeoutMs: z.number().step(1).min(1000).max(600000).default(120000),
  terminalReplayBytes: z.number().step(1).min(4096).max(4194304).default(262144),
  terminalReplaySessions: z.number().step(1).min(1).max(1000).default(100),
})
declare module '@deepseek-ai/cordis' { interface Context { veyrunVM: VMService } }

/** Host owns the VM pool; clients receive no host execution primitives. */
export class VMService extends TypertRemoteService {
  static inject = ['typert', 'workspaceRegistry', 'sessionProjections', 'systemPrompt']
  static Config = Config
  private engine!: GuestEngine
  private modes!: VMExecutionModes
  constructor(ctx: Context, private readonly config: Config) { super(ctx, 'veyrunVM') }
  protected async [Service.init](): Promise<void> {
    this.modes = new VMExecutionModes(this.ctx)
    await this.modes.initialize()
    const runtime = await import(new URL('../runtime/engine.mjs', import.meta.url).href) as typeof import('../runtime/engine.mjs')
    const engine = new runtime.GuestEngine(this.config.dataDirectory, this.config.workspaceDirectory, {
      maxBytes: this.config.fileTransferMaxBytes, maxEntries: this.config.fileTransferMaxEntries,
    }, { maxBytes: this.config.terminalReplayBytes, maxSessions: this.config.terminalReplaySessions })
    this.engine = engine
    this.ctx.effect(() => () => engine.close(), 'veyrun: close guest runtime')
    await engine.initialize(this.ctx.workspaceRegistry)
    this.ctx.systemPrompt.section({
      name: 'veyrun:interface-mode', retirement: 'The guest interface is no longer available.',
      order: this.ctx.systemPrompt.getSectionOrder('PLAN_POLICY'),
      text: ({ agent }) => {
        if (agent === undefined) return ''
        const mode = engine.interfaceModeFor(agent.session.header.cwd)
        if (mode === null) return ''
        return mode === 'terminal'
          ? 'This VM is in terminal mode. The graphical desktop is stopped. Use root shell and terminal tools, guest files, and structured headless browser operations. Do not request screenshots, graphical applications or mouse/keyboard desktop input. Browser operations return page text and structured controls without images. All commands execute inside this VM.'
          : 'This VM is in desktop mode. Root shell, terminal, guest files, structured browser, screenshots and graphical desktop input are available.'
      },
    })
  }
  /** List configured VMs and workspace bindings.
   * @returns redacted guest state.
   */
  @Remote
  list(): VMView[] { return this.engine.list() }
  /** Change one VM conversation's execution policy without replacing its history or Agent.
   * @param sessionId - existing conversation.
   * @param mode - standard or autonomous execution.
   * @returns effective policy and any queued change.
   */
  @Remote
  async setExecutionMode(sessionId: SessionId, mode: VMExecutionMode): Promise<VMExecutionState> {
    const sessions = this.ctx.get('sessionController')
    if (sessions === undefined) throw new Error('Session controls are unavailable')
    const result = await sessions.resolveAgent(sessionId)
    if ('error' in result) throw result.error
    this.bound(result.agent)
    return this.modes.select(result.agent, mode)
  }
  /** Read the effective continuation policy.
   * @param agent - owner.
   * @param fallback - original preset policy.
   * @returns whether autonomous scheduling is enabled.
   */
  autonomous(agent: Agent, fallback: boolean): boolean { return this.modes.autonomous(agent, fallback) }
  /** Apply a queued policy after the current operation settles.
   * @param agent - owner at a request or turn boundary.
   * @returns the changed mode, or null.
   */
  applyExecutionMode(agent: Agent): VMExecutionMode | null { return this.modes.apply(agent) }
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
  /** Switch the guest-wide interface after queued commands settle.
   * @param id - VM identity.
   * @param mode - graphical desktop or terminal-only operation.
   * @returns verified guest state; terminal mode stops graphical applications.
   */
  @Remote
  setInterfaceMode(id: string, mode: VMInterfaceMode): Promise<VMView[]> {
    return this.engine.setInterfaceMode(id, mode, this.config.commandTimeoutMs)
  }
  /** Attach an independent root PTY inside the guest.
   * @param id - configured VM identity.
   * @param signal - view lifetime.
   * @returns base64 output; uplink accepts JSON input and grid resize messages.
   */
  @Remote({ mode: 'stream' })
  terminal(id: string, signal: AbortSignal): RemoteStream<string, string> {
    const invocation = this.ctx.invocation
    if (invocation === undefined) throw new Error('Terminal attachment requires a Remote invocation')
    return this.engine.terminal(id, invocation.uplink<string>(), signal)
  }
  /** Follow the bound conversation's actual shell and PTY output without taking ownership.
   * @param id - configured VM identity, checked against the conversation binding.
   * @param sessionId - conversation whose Agent owns the terminal.
   * @param signal - viewer lifetime; cancellation never closes the Agent terminal.
   * @returns recent output followed by live output and connection state.
   */
  @Remote({ mode: 'stream' })
  async *watchTerminal(id: string, sessionId: SessionId, signal: AbortSignal): RemoteStream<VMAgentTerminalEvent> {
    const sessions = this.ctx.get('sessionController')
    if (sessions === undefined) throw LlmError.fromFailure({ code: 'VM_TERMINAL_UNAVAILABLE', message: 'Session controls are unavailable' })
    const result = await sessions.resolveAgent(sessionId)
    if ('error' in result) throw result.error
    signal.throwIfAborted()
    if (this.bound(result.agent) !== id) throw LlmError.fromFailure({ code: 'VM_TERMINAL_BINDING', message: 'The conversation belongs to a different virtual machine' })
    yield* this.engine.watchTerminal(id, result.agent.session.id, signal)
  }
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
  /** Connect the operator to the guest's live VNC display, independently of queued Agent commands.
   * @param id - configured VM identity; the client cannot choose a socket or host address.
   * @param signal - attachment lifetime; disconnecting closes the VNC connection.
   * @returns base64 RFB chunks, with keyboard and pointer chunks on the uplink.
   */
  @Remote({ mode: 'stream' })
  desktop(id: string, signal: AbortSignal): RemoteStream<string, string> {
    const invocation = this.ctx.invocation
    if (invocation === undefined) throw new Error('Desktop attachment requires a Remote invocation')
    return this.engine.desktop(id, invocation.uplink<string>(), signal)
  }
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
    return this.engine.input(id, parsed as Record<string, unknown>, signal)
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
