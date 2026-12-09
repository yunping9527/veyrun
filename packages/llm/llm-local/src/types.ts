/** Model metadata reported by a local inference service. */
export interface LocalModel {
  id: string
  name: string
  contextWindow: number
  maxTokens: number
  input: ('text' | 'image')[]
  /** Explicit default for an Ollama template that supports the thinking toggle. */
  thinking?: { enabled: boolean }
}

/** One loopback service; discovery never starts or downloads a model. */
export interface LocalModelServer {
  provider: string
  name: string
  baseURL: string
  state: 'ready' | 'empty' | 'unavailable'
  models: LocalModel[]
}
