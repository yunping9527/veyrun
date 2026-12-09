/** Bounded discovery of installed loopback inference services. */
import { createHash } from 'node:crypto'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { LocalModel, LocalModelServer } from './types.ts'

/** Deployment settings for local discovery and conservative missing metadata. */
export interface DiscoveryConfig {
  /** Default loopback services probed when no manual address is supplied. */
  endpoints: {
    /** Display name of the local inference service. */
    name: string
    /** Loopback API base including the service path. */
    baseURL: string
    /** Discovery protocol accepted by the service. */
    kind: 'ollama' | 'openai'
  }[]
  /** Deadline for each discovery request, in milliseconds. */
  probeTimeoutMs: number
  /** Lifetime of a completed discovery result, in milliseconds. */
  cacheMs: number
  /** Maximum response bytes read from a discovery endpoint. */
  maxResponseBytes: number
  /** Maximum models retained from one service listing. */
  maxModels: number
  /** Context capacity used when service metadata omits a usable limit. */
  defaultContextWindow: number
  /** Output allowance used when service metadata omits a usable limit. */
  defaultMaxTokens: number
  /** Minimum Ollama context configured on an application-owned alias when saving. */
  ollamaContextWindow?: number
  /** Default thinking mode when Ollama reports a template with a thinking toggle. */
  ollamaThinking: boolean
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function positive(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback
}

/** Normalize a manually entered inference URL without reaching remote hosts.
 * @param address - loopback API base, with optional trailing slash.
 * @returns its normalized base URL.
 */
export function localBaseURL(address: string): string {
  let url: URL
  try { url = new URL(address) }
  catch (error) { throw new LlmError('Enter a local API address such as http://127.0.0.1:11434/v1.', 'INVALID_CONFIG', { cause: error }) }
  if (!['http:', 'https:'].includes(url.protocol)
    || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.search || url.hash) {
    throw new LlmError('Local model discovery requires a localhost, 127.0.0.1 or ::1 API address.', 'INVALID_CONFIG')
  }
  return url.href.replace(/\/+$/, '')
}

/** Cached, cancellable service probes owned by one plugin instance. */
export class LocalModelDiscovery {
  private readonly lifetime = new AbortController()
  private readonly cache = new Map<string, { at: number; servers: LocalModelServer[] }>()
  private readonly pending = new Map<string, Promise<LocalModelServer[]>>()

  constructor(private readonly config: DiscoveryConfig, private readonly request: typeof fetch = fetch) {}

  /** Cancel all discovery requests during plugin disposal. */
  dispose(): void { this.lifetime.abort() }

  /** Detect default services, or one manually entered loopback endpoint.
   * @param address - empty for configured defaults, otherwise a local API base.
   * @param refresh - bypass the completed-result cache.
   * @returns each service and the models it reports.
   */
  scan(address: string, refresh: boolean): Promise<LocalModelServer[]> {
    this.lifetime.signal.throwIfAborted()
    const baseURL = address.trim() === '' ? '' : localBaseURL(address.trim())
    const cached = this.cache.get(baseURL)
    if (!refresh && cached !== undefined && Date.now() - cached.at < this.config.cacheMs) return Promise.resolve(cached.servers)
    const pending = this.pending.get(baseURL)
    if (pending !== undefined) return pending
    const endpoints = baseURL === '' ? this.config.endpoints : [{
      baseURL, name: 'Local', kind: new URL(baseURL).port === '11434' ? 'ollama' as const : 'openai' as const,
    }]
    const result = Promise.all(endpoints.map(endpoint => this.probe(endpoint))).then((servers) => {
      this.cache.set(baseURL, { at: Date.now(), servers })
      return servers
    }).finally(() => { this.pending.delete(baseURL) })
    this.pending.set(baseURL, result)
    return result
  }

  /** Prepare an installed model for use without changing its source definition or downloading weights.
   * @param address - loopback API base of the selected server.
   * @param id - installed model identifier returned by discovery.
   * @returns verified model metadata, including the configured inference identifier.
   */
  async prepare(address: string, id: string): Promise<LocalModel> {
    const [server] = await this.scan(address, true)
    const model = server?.models.find(model => model.id === id)
    if (server === undefined || model === undefined) throw new LlmError('The selected local model is unavailable. Refresh the model list.', 'DISCOVERY_FAILED')
    const endpoint = this.config.endpoints.find(endpoint => localBaseURL(endpoint.baseURL) === server.baseURL)
    const ollama = endpoint?.kind === 'ollama' || new URL(server.baseURL).port === '11434'
    if (!ollama) return model
    const contextWindow = Math.max(model.contextWindow, this.config.ollamaContextWindow ?? 16384)
    const alias = `veyrun/${createHash('sha256').update(JSON.stringify([id, contextWindow])).digest('hex').slice(0, 16)}:latest`
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(30_000)])
    const root = server.baseURL.replace(/\/v1$/, '')
    try {
      await this.json(`${root}/api/create`, signal, { model: alias, from: id, parameters: { num_ctx: contextWindow }, stream: false })
      const info = object(await this.json(`${root}/api/show`, signal, { model: alias }))
      const configured = typeof info['parameters'] === 'string' ? /^num_ctx\s+(\d+)\s*$/m.exec(info['parameters']) : null
      if (Number(configured?.[1]) !== contextWindow) throw new LlmError('Ollama did not confirm the requested context size.', 'INVALID_CONFIG')
      return { ...model, id: alias, contextWindow, maxTokens: Math.min(8192, Math.floor(contextWindow / 2)) }
    } catch (error) {
      if (this.lifetime.signal.aborted) throw error
      if (error instanceof LlmError) throw error
      throw new LlmError('Unable to configure the local model. Check that Ollama is running and try saving again.', 'INVALID_CONFIG', { cause: error })
    }
  }

  private async json(url: string, signal: AbortSignal, body?: object): Promise<unknown> {
    const response = await this.request(url, {
      signal, redirect: 'error',
      ...body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new LlmError(`Local model discovery returned HTTP ${response.status}.`, 'DISCOVERY_FAILED')
    }
    if (response.body === null) throw new LlmError('The local model service returned no data.', 'DISCOVERY_FAILED')
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.byteLength
      if (size > this.config.maxResponseBytes) throw new LlmError('The local model list exceeds its configured size limit.', 'DISCOVERY_FAILED')
      chunks.push(chunk)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown }
    catch (error) { throw new LlmError('The local model service returned invalid JSON.', 'DISCOVERY_FAILED', { cause: error }) }
  }

  private async probe(endpoint: DiscoveryConfig['endpoints'][number]): Promise<LocalModelServer> {
    const baseURL = localBaseURL(endpoint.baseURL)
    const server: LocalModelServer = {
      provider: `veyrun-local-${createHash('sha256').update(baseURL).digest('hex').slice(0, 12)}`,
      name: endpoint.name, baseURL, state: 'unavailable', models: [],
    }
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(this.config.probeTimeoutMs)])
    try {
      const root = baseURL.replace(/\/v1$/, '')
      const result = object(await this.json(endpoint.kind === 'ollama' ? `${root}/api/tags` : `${baseURL}/models`, signal))
      const rows = endpoint.kind === 'ollama' ? result['models'] : result['data']
      if (!Array.isArray(rows)) throw new LlmError('The local service returned no model listing.', 'DISCOVERY_FAILED')
      const unique = new Map<string, Record<string, unknown>>()
      for (const row of rows as unknown[]) {
        const item = object(row), id = endpoint.kind === 'ollama' ? item['name'] : item['id']
        if (typeof id === 'string' && id.trim().length > 0 && !id.startsWith('veyrun/')) unique.set(id, item)
        if (unique.size >= this.config.maxModels) break
      }
      server.models = await Promise.all([...unique].map(async ([id, item]): Promise<LocalModel> => {
        const model: LocalModel = {
          id, name: typeof item['name'] === 'string' ? item['name'] : id,
          contextWindow: positive(item['context_length'] ?? item['context_window'], this.config.defaultContextWindow),
          maxTokens: positive(item['max_tokens'], this.config.defaultMaxTokens), input: ['text'],
        }
        if (endpoint.kind === 'ollama') {
          try {
            const info = object(await this.json(`${root}/api/show`, signal, { model: id }))
            const parameters = typeof info['parameters'] === 'string' ? info['parameters'] : ''
            const configured = /^num_ctx\s+(\d+)\s*$/m.exec(parameters)
            if (configured !== null) model.contextWindow = positive(Number(configured[1]), model.contextWindow)
            if (Array.isArray(info['capabilities']) && info['capabilities'].includes('vision')) model.input.push('image')
            if (Array.isArray(info['capabilities']) && info['capabilities'].includes('thinking')
              && typeof info['template'] === 'string' && /\benable_thinking\b/.test(info['template'])) {
              model.thinking = { enabled: this.config.ollamaThinking }
            }
          } catch (error) {
            if (this.lifetime.signal.aborted) throw error
            // A model can be selected when optional metadata is unavailable; conservative defaults remain visible.
          }
        } else if (Array.isArray(item['input_modalities']) && item['input_modalities'].includes('image')) model.input.push('image')
        model.maxTokens = Math.min(model.maxTokens, model.contextWindow)
        return model
      }))
      server.state = server.models.length > 0 ? 'ready' : 'empty'
      return server
    } catch (error) {
      if (this.lifetime.signal.aborted) throw error
      return server
    }
  }
}
