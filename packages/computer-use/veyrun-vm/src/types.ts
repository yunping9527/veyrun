/** Public VM state. Paths and command execution always refer to the guest. */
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
