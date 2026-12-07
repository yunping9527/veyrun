/** Browser-safe subscription configuration and redacted CLI state. */

/** Supported subscription tools. */
export type SubscriptionTool = 'codex' | 'cursor'

/** A model advertised by the installed CLI. */
export interface SubscriptionModel {
  id: string
  name: string
  efforts: string[]
  inputImage?: boolean
}

/** Redacted subscription readiness; account identifiers and tokens never leave the Host. */
export interface SubscriptionStatus {
  tool: SubscriptionTool
  state: 'missing' | 'signed-out' | 'ready' | 'unavailable' | 'unsupported'
  models: SubscriptionModel[]
}

/** Browser authorization started by an explicit user action. */
export interface SubscriptionLogin {
  state: 'pending' | 'ready'
  url?: string
}

/** One subscription's saved model preferences; auto delegates to the CLI. */
export interface SubscriptionPreferences {
  /** CLI model identifier, or auto to delegate model selection. */
  model: string
  /** Advertised reasoning level, or empty for the tool default. */
  reasoningEffort: string
}
