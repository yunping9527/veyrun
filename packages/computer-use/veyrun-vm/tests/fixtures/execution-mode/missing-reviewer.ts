/** An obsolete reviewer route must not admit guest work in the real composition. */
import assert from 'node:assert/strict'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { boot } from '@deepseek-ai/dsh-app-boot'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createUserMessage, LlmError } from '@deepseek-ai/dsh-llm'
import { MockAdapter, textResponse, toolCallResponse } from '../../../../../core/agent-loop/tests/mock-adapter.ts'
import type {} from '../../../src/index.ts'
import type {} from '../../../src/supervisor.ts'

const ctx = await boot('vm-missing-reviewer-test', fileURLToPath(new URL('./supervision.cordis.yml', import.meta.url)))
try {
  const executor = new MockAdapter([
    toolCallResponse('verify', 'vm_shell', { command: 'cat /tmp/local-fixture.txt' }),
    textResponse('The fixture was read.'),
  ])
  class RemovedReviewer extends MockAdapter {
    override async resolveModel(): Promise<never> {
      throw new LlmError('The configured reviewer was removed.', 'UNKNOWN_MODEL')
    }
  }
  const reviewer = new RemovedReviewer([])
  ctx.llm.registerAdapter(['mock'], executor)
  ctx.llm.registerAdapter(['reviewer'], reviewer)
  const agent = await ctx.agentLoop.create(SessionId('missing-reviewer'), { provider: 'mock', model: 'local' })
  agent.session.append('agent-preset/selected', { agentPreset: 'autonomous' })
  agent.followup(createUserMessage({
    content: [{ type: 'text', text: 'Read the local file fixture.' }], source: { kind: 'user' },
  }))
  await agent.whenIdle()

  const events = agent.session.snapshotEvents()
  const reason = events.filter(event => event.type === 'turn/end').at(-1)?.data.reason
  assert.equal(reason?.kind, 'error')
  assert.equal(reason.error.code, 'VM_SUPERVISOR_CONFIG')
  assert.match(reason.error.message, /"strong" on "reviewer"/u)
  assert.equal(ctx.veyrunVM.state(agent)?.phase, 'error')
  assert.equal(executor.requests.length, 0)
  assert.equal(reviewer.requests.length, 0)
  assert.ok(!events.some(event => event.type === 'tool/call'))

  const retryAgent = await ctx.agentLoop.create(SessionId('missing-reviewer-retry'), { provider: 'mock', model: 'local' })
  retryAgent.session.append('agent-preset/selected', { agentPreset: 'autonomous' })
  const goal = ctx.goals.create(retryAgent, { objective: 'Read the local file fixture.' })
  const paused = ctx.goals.pause(retryAgent, goal)
  ctx.goals.resume(retryAgent, paused)
  while (ctx.goals.get(retryAgent)?.phase === 'active') await setTimeout(5)
  await retryAgent.whenIdle()

  const blocked = ctx.goals.get(retryAgent)
  assert.equal(blocked?.id, goal.id)
  assert.equal(blocked.phase, 'blocked')
  assert.equal(blocked.activation, 'disarmed')
  assert.equal(blocked.blockedReason?.code, 'vm-supervisor-config')
  assert.equal(blocked.roundsStarted, 0)
  assert.equal(executor.requests.length, 0)
  assert.equal(reviewer.requests.length, 0)
  assert.ok(!retryAgent.session.snapshotEvents().some(event => event.type === 'step/start' || event.type === 'tool/call'))
} finally { await ctx.fiber.dispose() }
