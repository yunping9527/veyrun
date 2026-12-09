import { describe, expect, it, vi } from 'vitest'
import { createUserMessage, LlmError } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { SubscriptionAdapter } from '../src/adapter.ts'
import type { SubscriptionCli } from '../src/cli.ts'
import type { SubscriptionStatus } from '../src/types.ts'

const options: GenerateOptions<string> = {
  provider: 'subscription-cursor', model: 'grok-4.7-high', purpose: 'compaction', maxTokens: 64,
  messages: [createUserMessage({ content: [{ type: 'text', text: 'Goal: install a guest application. Completed: package download. Next: verify installation.' }], source: { kind: 'user' } })],
  tools: [{ name: 'vm_shell', description: 'Run a guest command', parameters: { type: 'object' } }],
}

function fixture(response = '{"text":"Downloaded the package; verify installation next.","tool_calls":[]}', contextWindow: number | undefined = 131_072) {
  const status = vi.fn<SubscriptionCli['status']>().mockResolvedValue({ tool: 'cursor', state: 'ready', models: [] })
  const complete = vi.fn<SubscriptionCli['complete']>().mockResolvedValue(response)
  const readImage = vi.fn().mockRejectedValue(new Error('Unexpected image access'))
  const adapter = new SubscriptionAdapter({ status, complete }, () => ({ model: 'auto', reasoningEffort: '' }), { readImage }, contextWindow)
  return { adapter, status, complete }
}

async function collect(adapter: SubscriptionAdapter, request = options): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = []
  for await (const chunk of adapter.stream(request)) chunks.push(chunk)
  return chunks
}

describe('subscription context metadata', () => {
  it('leaves capacity unknown when the deployment does not declare a budget', async () => {
    const { status, complete } = fixture()
    const adapter = new SubscriptionAdapter({ status, complete }, () => ({ model: 'auto', reasoningEffort: '' }), { readImage: vi.fn() }, undefined)
    expect((await adapter.resolveModel('subscription-cursor', 'auto')).context).toBeUndefined()
  })

  it.each([
    ['subscription-cursor', 'auto'], ['subscription-cursor', 'grok-4.7-high'],
    ['subscription-codex', 'auto'], ['subscription-codex', 'configured-model'],
  ])('publishes the configured compaction budget for %s/%s without requiring catalog capacity', async (provider, model) => {
    const { adapter } = fixture()
    await expect(adapter.resolveModel(provider, model)).resolves.toMatchObject({
      provider, id: model, context: { contextWindow: 131_072 },
    })
  })
})

describe('subscription checkpoint requests', () => {
  it('sends the dedicated model and bounded summary instructions without changing the task model', async () => {
    const { adapter, complete } = fixture()
    const chunks = await collect(adapter)
    expect(complete).toHaveBeenCalledOnce()
    expect(complete.mock.calls[0]?.slice(0, 3)).toEqual(['cursor', 'grok-4.7-high', undefined])
    expect(complete.mock.calls[0]?.[3]).toContain('within 64 tokens')
    expect(JSON.parse(complete.mock.calls[0]![3].split('\n\n')[1]!)).toMatchObject({ tools: [] })
    expect(chunks).toMatchSnapshot()
  })

  it('keeps rejecting unsupported controls on ordinary inference and temperature on compaction', async () => {
    const { adapter, complete } = fixture()
    const { purpose: _purpose, ...ordinary } = options
    for (const request of [ordinary, { ...options, temperature: 0 }, { ...options, stop: ['END'] }]) {
      await expect(collect(adapter, request)).rejects.toMatchObject({ code: 'UNSUPPORTED_OPTION' })
    }
    expect(complete).not.toHaveBeenCalled()
  })

  it('rejects tools, empty checkpoints and invalid JSON before emitting content', async () => {
    for (const [response, code] of [
      ['{"text":"Do this","tool_calls":[{"name":"vm_shell","arguments":{}}]}', 'INVALID_TOOL_ARGUMENTS'],
      ['{"text":"  ","tool_calls":[]}', 'EMPTY_RESPONSE'],
      ['unfinished JSON', 'MALFORMED_RESPONSE'],
    ]) {
      const { adapter } = fixture(response)
      await expect(collect(adapter)).rejects.toMatchObject({ code })
    }
  })

  it('rejects an oversized summary rather than truncating and emitting a partial checkpoint', async () => {
    const { adapter } = fixture(JSON.stringify({ text: 'x'.repeat(245), tool_calls: [] }))
    expect(await collect(adapter)).toEqual([{ type: 'finish', reason: { kind: 'max-tokens' } }])
  })

  it('accepts a complete checkpoint at the exact estimated budget and rejects tiny budgets', async () => {
    const { adapter } = fixture(JSON.stringify({ text: '中'.repeat(240), tool_calls: [] }))
    expect((await collect(adapter)).at(-1)).toEqual({ type: 'finish', reason: { kind: 'stop' } })
    expect(await collect(adapter, { ...options, maxTokens: 1 })).toEqual([{ type: 'finish', reason: { kind: 'max-tokens' } }])
  })

  it.each<SubscriptionStatus['state']>(['signed-out', 'unavailable', 'missing', 'unsupported'])('reports %s before requesting a summary', async (state) => {
    const { adapter, status, complete } = fixture()
    status.mockResolvedValue({ tool: 'cursor', state, models: [] })
    await expect(collect(adapter)).rejects.toMatchObject({ code: 'AUTH' })
    expect(complete).not.toHaveBeenCalled()
  })

  it('preserves quota failures without falling back to another model', async () => {
    const { adapter, complete } = fixture()
    complete.mockRejectedValue(new LlmError('Usage limit reached', 'QUOTA'))
    await expect(collect(adapter)).rejects.toMatchObject({ code: 'QUOTA' })
    expect(complete).toHaveBeenCalledOnce()
  })

  it('forwards cancellation and settles the CLI before completing', async () => {
    const { adapter, complete } = fixture()
    const called = Promise.withResolvers<AbortSignal>()
    complete.mockImplementation(async (_tool, _model, _effort, _text, _images, signal) => {
      if (signal === undefined) throw new Error('Expected request cancellation signal')
      called.resolve(signal)
      return new Promise<string>((_resolve, reject) => {
        signal.addEventListener('abort', () => { reject(signal.reason instanceof Error ? signal.reason : new Error('Cancelled')) }, { once: true })
      })
    })
    const controller = new AbortController()
    const result = collect(adapter, { ...options, signal: controller.signal })
    const signal = await called.promise
    controller.abort(new LlmError('Cancelled', 'ABORTED'))
    expect(signal.aborted).toBe(true)
    await expect(result).rejects.toMatchObject({ code: 'ABORTED' })
  })
})
