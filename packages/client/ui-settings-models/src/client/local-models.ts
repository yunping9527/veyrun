/** Local discovery state and settings writes, shared across connection tab changes. */
import type { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { LocalModel, LocalModelServer } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelsOperations } from './operations.ts'
import { localModelName } from './model-name.ts'

/** UI state for one local discovery operation. */
export interface LocalModelsState {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  servers: LocalModelServer[]
  error: string | null
  selection?: string
}

/** Owns detection so renders and tab switches do not repeat probes. */
export class LocalModelsPage {
  /** Shared discovered catalog and visible operation errors. */
  readonly store = createSnapshotStore<LocalModelsState>({ phase: 'idle', servers: [], error: null })
  private pending: Promise<void> | undefined

  constructor(private readonly ctx: Context, private readonly operations: ModelsOperations) {}

  /** Retain the selected model across settings panel remounts.
   * @param selection - provider and model JSON tuple from the displayed catalog.
   */
  select(selection: string): void { this.store.update((state) => { state.selection = selection }) }

  /** Detect configured local services once when Models settings first opens. */
  load(): void { if (this.store.getSnapshot().phase === 'idle') void this.scan('', false) }

  /** Detect a local service without starting or downloading any model.
   * @param address - empty for defaults, otherwise a manual local endpoint.
   * @param refresh - bypass the Host cache.
   * @returns after readiness or a visible failure is stored.
   */
  scan(address: string, refresh = true): Promise<void> {
    if (this.pending !== undefined) return this.pending
    this.store.update((state) => { state.phase = 'loading'; state.error = null })
    this.pending = this.ctx.remote.localModels.scan(address, refresh).then((response) => {
      if (!response.ok) throw new Error(response.error.message)
      this.store.update((state) => { state.servers = response.value; state.phase = 'ready' })
    }).catch((error: unknown) => {
      this.store.update((state) => { state.phase = 'error'; state.error = error instanceof Error ? error.message : String(error) })
    }).finally(() => { this.pending = undefined })
    return this.pending
  }

  /** Save the selected local model through the existing API adapter settings.
   * @param server - detected local service.
   * @param model - model selected from that service.
   * @param displayName - editable label independent of the inference identifier.
   * @returns undefined after saving, otherwise a visible error.
   */
  async save(server: LocalModelServer, model: LocalModel, displayName = localModelName(model.name)): Promise<string | undefined> {
    try {
      const prepared = await this.ctx.remote.localModels.prepare(server.baseURL, model.id)
      if (!prepared.ok) return prepared.error.message
      model = { ...prepared.value, name: displayName.trim() || localModelName(model.name) }
      const reasoning = model.thinking?.enabled ? 'high' : 'off'
      const result = await this.operations.writeSettings('llm-pi-ai', [{ op: 'set', path: ['providers', server.provider], value: {
        displayName: server.name, api: 'openai-completions', baseURL: server.baseURL,
        defaultContextWindow: model.contextWindow, defaultMaxTokens: model.maxTokens, defaultInput: model.input,
        ...model.thinking === undefined ? {} : {
          reasoning,
          compat: { supportsReasoningEffort: true },
        },
        // pi-ai requires an authorization header even for keyless local inference servers.
        headers: { Authorization: 'Bearer local' },
        models: [{ id: model.id, name: model.name, contextWindow: model.contextWindow, maxTokens: model.maxTokens, input: model.input,
          ...model.thinking === undefined ? {} : { reasoningEfforts: { off: 'none', high: 'high' } },
        }],
      } }], undefined)
      return result.kind === 'written' ? undefined : result.message
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }
}
