import type { WorkspaceRegistry } from '@deepseek-ai/dsh-workspace'
import type { VMAgentTerminalEvent, VMInterfaceMode, VMTransfer, VMDirectory, VMView, VMConfig, VMFrame, VMResult, AutonomyState } from '../src/types.ts'
export class GuestEngine {
  constructor(dataDir: string, workspaceDir: string, transferLimits?: {maxBytes: number; maxEntries: number}, terminalLimits?: {maxBytes: number; maxSessions: number})
  initialize(registry: WorkspaceRegistry): Promise<void>
  bound(cwd: string | undefined): string
  interfaceModeFor(cwd: string | undefined): VMInterfaceMode | null
  list(): VMView[]
  pending(): string[]
  state(id: string): AutonomyState | null
  checkpoint(id: string, value: AutonomyState): void
  start(id: string): Promise<VMView[]>
  stop(id: string): Promise<VMView[]>
  setInterfaceMode(id: string, mode: VMInterfaceMode, timeoutMs: number): Promise<VMView[]>
  terminal(id: string, uplink: AsyncIterable<string>, signal: AbortSignal): AsyncIterable<string>
  watchTerminal(id: string, owner: string, signal: AbortSignal): AsyncIterable<VMAgentTerminalEvent>
  configure(id: string, config: VMConfig): Promise<VMView[]>
  create(name: string, kind: string, registry: WorkspaceRegistry): Promise<VMView[]>
  files(id: string, target: string, offset: number, signal: AbortSignal): Promise<VMDirectory>
  upload(id: string, target: string, tree: VMTransfer, signal: AbortSignal): Promise<void>
  download(id: string, target: string, signal: AbortSignal): Promise<VMTransfer>
  input(id: string, input: Record<string, unknown>, signal: AbortSignal): Promise<VMResult>
  desktop(id: string, uplink: AsyncIterable<string>, signal: AbortSignal): AsyncIterable<string>
  frame(id: string, signal?: AbortSignal): Promise<VMFrame>
  execute(id: string, owner: string, operation: string, input: Record<string, unknown>, signal: AbortSignal, timeoutMs: number): Promise<VMResult>
  signature(operation: string, input: Record<string, unknown>, result: VMResult): string
  close(): Promise<void>
}
