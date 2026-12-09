/** Public VM state. Paths and command execution always refer to the guest. */
/** Execution policy; both modes retain complete guest access. */
export type VMExecutionMode = 'standard' | 'autonomous'
/** Guest-wide graphical desktop or command-only interface. */
export type VMInterfaceMode = 'desktop' | 'terminal'
/** Live Agent terminal bytes and explicit replay state; never accepts viewer input. */
export type VMAgentTerminalEvent = { kind: 'output'; data: string } | {
  kind: 'state'
  phase: 'waiting' | 'live' | 'closed'
  truncated: boolean
}
/** Committed policy and a selection awaiting the next model-step boundary. */
export interface VMExecutionState {
  mode: VMExecutionMode
  pending: VMExecutionMode | null
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Whole-value execution policy, independent of the Session's fixed plugin composition. */
    'veyrun/execution-mode': VMExecutionState
  }
}
declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Current and requested VM execution policy; null for other presets. */
    vmExecutionMode: VMExecutionState | null
  }
}

/** CPU, memory, disk and display settings for a managed guest. */
export interface VMConfig {
  cpus: number
  memory: number
  disk: number
  resolution: string
  network: boolean
  awake: boolean
}
/** A managed VM and its durable workspace identity. */
export interface VMView {
  id: string
  name: string
  kind: string
  workspaceId: string
  running: boolean
  ready: boolean
  interfaceMode: VMInterfaceMode
  phase: string
  error: string
  config: VMConfig
}
/** Screenshot of the current foreground desktop. */
export interface VMFrame {
  dataURL: string
  observed: string
}
/** Result from an operation on the bound guest. */
export interface VMResult {
  text: string
  code: number
  image?: string
  observed?: string
}
/** Durable autonomous task checkpoint; explicit user stop never restarts itself. */
export interface AutonomyState {
  phase: 'running' | 'completed' | 'waiting' | 'stalled' | 'stopped' | 'error'
  continuations: number
  noProgress: number
  /** Consecutive failed guest actions, whatever their arguments. */
  failureStreak: number
  recent: string[]
  detail: string
}

/** A regular file (base64) or directory (null), relative to one transfer root. */
export interface VMTransferEntry { path: string; data: string | null }
/** One file or folder, including empty directories. */
export interface VMTransfer { name: string; entries: VMTransferEntry[] }
/** Paged guest-only directory view and bounded transfer capabilities. */
export interface VMDirectory {
  path: string
  items: { name: string; kind: string }[]
  nextOffset: number | null
  maxBytes: number
  maxEntries: number
}
