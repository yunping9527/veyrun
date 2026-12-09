/** Loopback model discovery for the Models configuration page. */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from 'zod'
import { localBaseURL, LocalModelDiscovery } from './discovery.ts'
import type { DiscoveryConfig } from './discovery.ts'
import type { LocalModel, LocalModelServer } from './types.ts'

/** Configurable local endpoints, probe limits and fallback model capacities. */
export interface Config extends DiscoveryConfig {}

/** Detection probes local services without starting a model process. */
export const Config: z<Config> = z.object({
  endpoints: z.array(z.object({
    name: z.string().required(), baseURL: z.string().required(), kind: z.union(['ollama', 'openai']).required(),
  })).default([
    { name: 'Ollama', baseURL: 'http://127.0.0.1:11434/v1', kind: 'ollama' },
    { name: 'LM Studio', baseURL: 'http://127.0.0.1:1234/v1', kind: 'openai' },
  ]),
  probeTimeoutMs: z.number().step(1).min(1).max(60_000).default(3000),
  cacheMs: z.number().step(1).min(1).max(3_600_000).default(60_000),
  maxResponseBytes: z.number().step(1).min(1).default(4_000_000),
  maxModels: z.number().step(1).min(1).max(1000).default(64),
  defaultContextWindow: z.number().step(1).min(1).default(4096),
  defaultMaxTokens: z.number().step(1).min(1).default(2048),
  ollamaContextWindow: z.number().step(1).min(4096).max(262144).default(16384),
  ollamaThinking: z.boolean().default(false),
})

declare module '@deepseek-ai/cordis' { interface Context { localModels: LocalModelsService } }

/** Redacted local catalog for the browser configuration page. */
export class LocalModelsService extends TypertRemoteService {
  constructor(ctx: Context, private readonly discovery: LocalModelDiscovery) { super(ctx, 'localModels') }

  /** Probe default or manually specified loopback inference services.
   * @param address - empty for automatic detection, otherwise the local API base.
   * @param refresh - bypass cached discovery results.
   * @returns service readiness and discovered model metadata.
   */
  @Remote
  scan(address: string, refresh: boolean): Promise<LocalModelServer[]> { return this.discovery.scan(address, refresh) }

  /** Configure an installed local model for inference; Ollama aliases reuse existing weights.
   * @param address - selected loopback API base.
   * @param id - installed model identifier.
   * @returns verified capacities and input capabilities to persist with the model.
   */
  @Remote
  prepare(address: string, id: string): Promise<LocalModel> { return this.discovery.prepare(address, id) }
}

/** Loader plugin identity. */
export const name = 'llm-local'
/** Detection uses local HTTP and has no required runtime services. */
export const inject: string[] = []
/** Register discovery with cancellation tied to the owning plugin.
 * @param ctx - plugin context.
 * @param config - configured local endpoints and operation limits.
 */
export function apply(ctx: Context, config: Config): void {
  for (const endpoint of config.endpoints) localBaseURL(endpoint.baseURL)
  const discovery = new LocalModelDiscovery(config)
  ctx.effect(() => () => { discovery.dispose() }, 'local models: cancel discovery')
  new LocalModelsService(ctx, discovery)
}
