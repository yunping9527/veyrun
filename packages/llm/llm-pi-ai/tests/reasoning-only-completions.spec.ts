/** Reasoning-only provider stops retry without replaying completed tools or falsely completing a turn. */

import { afterEach, describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import * as Retry from '@deepseek-ai/dsh-llm-retry'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { resolveProfiles } from '../src/config.ts'
import { memoryAuth } from './auth-double.ts'
import { closeMockServers, mockServer, textEvents } from './mock-server.ts'

afterEach(closeMockServers)

const reasoningOnlyEvents = [
  '{"choices":[{"delta":{"role":"assistant","reasoning_content":"Checking the result."},"index":0,"finish_reason":null}]}',
  '{"choices":[{"delta":{},"index":0,"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":4}}',
  '[DONE]',
]

async function harness(baseURL: string) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(Retry)
  ctx.effect(() => ctx.llm.registerAdapter(['fixture'], new PiAiAdapter({
    profiles: () => resolveProfiles({ fixture: {
      api: 'openai-completions', baseURL, models: [{ id: 'm' }], transport: 'sse',
      retryPolicy: { mode: 'normal', maxRetries: 1, backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 } },
    } }),
    resolveApiKey: () => Promise.resolve('fixture-key'),
    auth: memoryAuth(),
  })))
  const loop = await mountAgentLoopTestHarness(ctx)
  const agent = await loop.create(brandString<SessionId>('reasoning-only'), { provider: 'fixture', model: 'm' })
  return { ctx, agent }
}

describe('reasoning-only completions through the agent loop', () => {
  it('retries the reply after a tool result without executing the tool again', async () => {
    const server = await mockServer([
      { events: [
        '{"choices":[{"delta":{"role":"assistant","tool_calls":[{"index":0,"id":"call-1","type":"function","function":{"name":"count","arguments":"{}"}}]},"index":0,"finish_reason":null}]}',
        '{"choices":[{"delta":{},"index":0,"finish_reason":"tool_calls"}]}',
        '[DONE]',
      ] },
      { events: reasoningOnlyEvents },
      { events: textEvents },
    ])
    const { ctx, agent } = await harness(server.url)
    let executions = 0
    ctx.effect(() => ctx.tools.register(defineContentToolFixture({
      name: 'count', description: 'Count executions', parameters: {},
      async execute() { executions++; return [{ type: 'text', text: 'counted' }] },
    })))

    agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Count once and report the result.' }] }))
    await agent.whenIdle()

    const events = agent.session.snapshotEvents()
    expect(server.requests).toHaveLength(3)
    expect(server.requests[2]).toEqual(server.requests[1])
    expect(executions).toBe(1)
    expect(events.filter(event => event.type === 'tool/result')).toHaveLength(1)
    expect(events.filter(event => event.type === 'assistant/attempt')).toHaveLength(1)
    expect(events.find(event => event.type === 'llm/retry')).toMatchObject({ data: { failure: { code: 'EMPTY_RESPONSE' } } })
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({ data: { reason: { kind: 'completed' } } })
    expect(agent.session.deriveMessages().at(-1)?.content).toEqual([{ type: 'text', text: 'hello' }])
    expect(agent.session.deriveMessages().flatMap(message => message.content).some(block => block.type === 'reasoning')).toBe(false)
  })

  it('fails the turn when reasoning-only retries are exhausted', async () => {
    const server = await mockServer([{ events: reasoningOnlyEvents }, { events: reasoningOnlyEvents }])
    const { agent } = await harness(server.url)
    agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'Say hello.' }] }))
    await agent.whenIdle()

    const events = agent.session.snapshotEvents()
    expect(server.requests).toHaveLength(2)
    expect(events.filter(event => event.type === 'llm/retry')).toHaveLength(1)
    expect(events.filter(event => event.type === 'assistant/attempt')).toHaveLength(2)
    expect(events.filter(event => event.type === 'assistant/message')).toEqual([])
    expect(events.find(event => event.type === 'turn/end')).toMatchObject({
      data: { reason: { kind: 'error', error: { code: 'EMPTY_RESPONSE' } } },
    })
  })
})
