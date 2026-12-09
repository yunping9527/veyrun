/** DSH model adapter: CLI inference supplies decisions; DSH retains all tool execution. */
import { LlmAdapter, LlmError, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmModelInfo, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { SubscriptionCli } from './cli.ts'
import type { SubscriptionPreferences, SubscriptionTool } from './types.ts'
import { preparePrompt, responseChunks } from './prompt.ts'

/** Resolve a registered subscription route.
 * @param provider - DSH provider route.
 * @returns the corresponding CLI tool.
 */
export function subscriptionTool(provider: string): SubscriptionTool {
  if (provider === 'subscription-codex') return 'codex'
  if (provider === 'subscription-cursor') return 'cursor'
  throw new LlmError('Unknown subscription provider.', 'NO_ADAPTER')
}

/** One provider generation with current preferences captured before each prepared call. */
export class SubscriptionAdapter extends LlmAdapter {
  constructor(
    private readonly cli: Pick<SubscriptionCli, 'status' | 'complete'>,
    private readonly preferences: (tool: SubscriptionTool) => SubscriptionPreferences,
    private readonly attachments: Pick<AttachmentStore, 'readImage'>,
    private readonly contextWindow: number | undefined,
  ) { super() }

  override providerInfo(provider: string) {
    const tool = subscriptionTool(provider)
    return { id: provider, name: tool === 'codex' ? 'Codex subscription' : 'Cursor subscription' }
  }

  override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    const tool = subscriptionTool(provider), status = await this.cli.status(tool)
    if (status.state !== 'ready') return []
    const selected = this.preferences(tool).model
    const model = status.models.find(model => model.id === selected)
    return [{ provider, id: selected, name: model?.name ?? selected, ...model?.inputImage === false ? { inputModalities: ['text'] as const } : {} }]
  }

  override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    const tool = subscriptionTool(provider), status = await this.cli.status(tool)
    const selected = status.models.find(candidate => candidate.id === model)
    const effort = this.preferences(tool).reasoningEffort
    const info: LlmResolvedModelInfo = {
      provider, id: model, name: selected?.name ?? model,
      ...this.contextWindow === undefined ? {} : { context: { contextWindow: this.contextWindow } },
    }
    if (selected?.inputImage !== undefined) info.inputModalities = selected.inputImage ? ['text', 'image'] : ['text']
    if (selected !== undefined && selected.efforts.length > 0) {
      info.reasoning = { efforts: selected.efforts.map(id => ({ id: ReasoningEffortId(id), name: id })) }
      if (selected.efforts.includes(effort)) info.reasoning.defaultEffort = ReasoningEffortId(effort)
    }
    return info
  }

  override async *stream(options: GenerateOptions<string>): AsyncIterable<StreamChunk> {
    if (options.temperature !== undefined || options.stop !== undefined || (options.maxTokens !== undefined && options.purpose !== 'compaction')) throw new LlmError('Subscription CLIs do not expose temperature, stop sequences or output token limits.', 'UNSUPPORTED_OPTION')
    const tool = subscriptionTool(options.provider), status = await this.cli.status(tool)
    if (status.state !== 'ready') throw new LlmError('Connect this subscription tool in Models settings before running a task.', 'AUTH')
    const prompt = await preparePrompt(options, this.attachments)
    const preference = this.preferences(tool)
    let effort = options.reasoningEffort as string | undefined
    if (effort === undefined && options.model === preference.model && preference.reasoningEffort.length > 0) {
      effort = preference.reasoningEffort
    }
    if (tool === 'cursor' && effort !== undefined) {
      throw new LlmError('This Cursor CLI does not expose reasoning effort.', 'UNSUPPORTED_REASONING_EFFORT')
    }
    const cancellation = new AbortController()
    const signals = [cancellation.signal]
    if (options.signal !== undefined) signals.push(options.signal)
    const signal = AbortSignal.any(signals)
    const pending: string[] = []
    let wake = Promise.withResolvers<void>()
    const result: { complete: boolean; response?: string; failure?: unknown } = { complete: false }
    const request = this.cli.complete(tool, options.model, effort, prompt.text, prompt.images, signal, (text) => {
      pending.push(text); wake.resolve()
    }).then(
      (value) => { result.response = value },
      (error: unknown) => { result.failure = error },
    ).finally(() => { result.complete = true; wake.resolve() })
    let reasoning = ''
    try {
      while (!result.complete || pending.length > 0) {
        if (pending.length === 0) { await wake.promise; wake = Promise.withResolvers<void>(); continue }
        for (const text of pending.splice(0)) {
          if (reasoning.length === 0) yield { type: 'block-start', index: 0, blockType: 'reasoning' }
          reasoning += text
          yield { type: 'reasoning-delta', index: 0, text }
        }
      }
      if (result.failure !== undefined) {
        if (result.failure instanceof Error) throw result.failure
        throw new LlmError('Subscription inference failed.', 'TRANSPORT', { cause: result.failure })
      }
      if (result.response === undefined) throw new LlmError('The subscription CLI returned no response.', 'EMPTY_RESPONSE')
      if (reasoning.length > 0) yield { type: 'block-end', index: 0, block: { type: 'reasoning', text: reasoning } }
      for (const chunk of responseChunks(result.response, options)) {
        if ('index' in chunk && reasoning.length > 0) yield { ...chunk, index: chunk.index + 1 }
        else yield chunk
      }
    } finally { cancellation.abort(); await request }
  }
}
