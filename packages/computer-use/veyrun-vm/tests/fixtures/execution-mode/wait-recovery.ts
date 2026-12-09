/** Replay an invalid wait through the shipped Loader and real tool/result events. */
import assert from 'node:assert/strict'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { boot } from '@deepseek-ai/dsh-app-boot'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createUserMessage, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import { MockAdapter, textResponse, toolCallResponse } from '../../../../../core/agent-loop/tests/mock-adapter.ts'
import type {} from '../../../src/index.ts'
import type {} from '../../../src/supervisor.ts'

function lastResult(options: GenerateOptions): number {
  const content = options.messages[0]?.content[0]
  assert.ok(content?.type === 'text')
  const input = JSON.parse(content.text) as { records: { kind: string; seq: number }[] }
  const result = input.records.findLast(record => record.kind === 'result')
  assert.ok(result)
  return result.seq
}

const ctx = await boot('vm-wait-recovery-test', fileURLToPath(new URL('./supervision.cordis.yml', import.meta.url)))
try {
  const executor = new MockAdapter([
    toolCallResponse('bad-input', 'vm_computer', { operation: 'browser', input: 'invalid-json' }),
    textResponse('The input was rejected; the task is unfinished.'),
    toolCallResponse('verify', 'vm_shell', { command: 'id -u' }),
    toolCallResponse('finish', 'vm_task', { action: 'complete', summary: 'Guest root access verified.' }),
    textResponse('Verified root access in the guest.'),
  ])
  const reviewer = new MockAdapter([
    options => textResponse(JSON.stringify({ decision: 'wait', reason: 'The rejected input needs more time.',
      instruction: 'Wait and repeat the rejected input.', evidence: [lastResult(options)], progress: true })),
    options => textResponse(JSON.stringify({ decision: 'complete', reason: 'Guest root access verified.',
      instruction: '', evidence: [lastResult(options)], progress: true })),
  ])
  ctx.llm.registerAdapter(['mock'], executor)
  ctx.llm.registerAdapter(['reviewer'], reviewer)
  const agent = await ctx.agentLoop.create(SessionId('wait-recovery'), { provider: 'mock', model: 'local' })
  agent.session.append('agent-preset/selected', { agentPreset: 'autonomous' })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Verify root access inside the guest.' }], source: { kind: 'user' } }))
  while (ctx.veyrunVM.state(agent)?.phase !== 'completed') await setTimeout(5)
  await agent.whenIdle()
  const events = agent.session.snapshotEvents()
  assert.ok(JSON.stringify(executor.requests[2]?.messages).includes('Live waiting was not verified'))
  console.log(JSON.stringify({
    phase: ctx.veyrunVM.state(agent)?.phase,
    ending: events.filter(event => event.type === 'turn/end').at(-1)?.data.reason,
    results: events.flatMap(event => event.type === 'veyrun/supervision' && event.data.kind === 'result'
      ? [{ raw: JSON.parse(event.data.text) as object, verdict: event.data.verdict, recoveries: event.data.recoveries }] : []),
    reviewFailures: events.filter(event => event.type === 'veyrun/supervision' && event.data.kind === 'failure').length,
    calls: events.flatMap(event => event.type === 'tool/call' ? [event.data.name] : []),
  }))
} finally { await ctx.fiber.dispose() }
