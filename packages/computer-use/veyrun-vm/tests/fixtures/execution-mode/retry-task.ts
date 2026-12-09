/** Explicit recovery preserves a failed Session and re-enters the composed guest tools. */
import assert from 'node:assert/strict'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { boot } from '@deepseek-ai/dsh-app-boot'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { MockAdapter, textResponse, toolCallResponse } from '../../../../../core/agent-loop/tests/mock-adapter.ts'
import type {} from '../../../src/index.ts'
import type {} from '../../../src/supervisor.ts'

const ctx = await boot('vm-retry-task-test', fileURLToPath(new URL('./supervision.cordis.yml', import.meta.url)))
try {
  const executor = new MockAdapter([
    textResponse('The local fixture still needs verification.'),
    toolCallResponse('verify', 'vm_shell', { command: 'id -u' }),
    toolCallResponse('finish', 'vm_task', { action: 'complete', summary: 'Local fixture root access verified.' }),
    textResponse('Verified root access in the guest.'),
  ])
  const reviewer = new MockAdapter([
    ...Array.from({ length: 3 }, () => textResponse('invalid verdict')),
    (options) => {
      const block = options.messages[0]?.content[0]
      assert.ok(block?.type === 'text')
      const input = JSON.parse(block.text) as { records: { kind: string; seq: number }[] }
      const result = input.records.findLast(record => record.kind === 'result')
      assert.ok(result)
      return textResponse(JSON.stringify({ decision: 'complete', reason: 'Guest root access verified.',
        instruction: '', evidence: [result.seq], progress: true }))
    },
  ])
  ctx.llm.registerAdapter(['mock'], executor)
  ctx.llm.registerAdapter(['reviewer'], reviewer)
  const agent = await ctx.agentLoop.create(SessionId('retry-task'), { provider: 'mock', model: 'local' })
  agent.session.append('agent-preset/selected', { agentPreset: 'autonomous' })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Verify root access in the local guest fixture.' }], source: { kind: 'user' } }))
  while (ctx.veyrunVM.state(agent)?.phase !== 'error') await setTimeout(5)
  await agent.whenIdle()
  const failed = ctx.goals.get(agent)
  assert.ok(failed)
  assert.equal(failed.activation, 'disarmed')
  const before = executor.requests.length
  await setTimeout(25)
  assert.equal(executor.requests.length, before, 'A failed task must not retry without a gesture')
  ctx.goals.resume(agent, failed)
  assert.equal(ctx.veyrunVM.state(agent)?.phase, 'running')
  while (ctx.veyrunVM.state(agent)?.phase !== 'completed') await setTimeout(5)
  await agent.whenIdle()
  const events = agent.session.snapshotEvents()
  assert.equal(ctx.goals.get(agent)?.id, failed.id)
  console.log(JSON.stringify({
    phase: ctx.veyrunVM.state(agent)?.phase,
    goal: ctx.goals.get(agent)?.phase,
    sameGoal: ctx.goals.get(agent)?.id === failed.id,
    humanMessages: events.filter(event => event.type === 'user/message' && event.data.source.kind === 'user').length,
    resumes: events.filter(event => event.type === 'goal/change' && event.data.operation === 'resume').length,
    endings: events.flatMap(event => event.type === 'turn/end'
      ? [event.data.reason.kind === 'error' ? { kind: 'error', code: event.data.reason.error.code } : event.data.reason] : []),
    tools: events.flatMap(event => event.type === 'tool/call' ? [event.data.name] : []),
  }))
} finally { await ctx.fiber.dispose() }
