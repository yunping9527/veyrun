/** Real Loader task supervision with deterministic external inference. */
import { setTimeout } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { boot } from '@deepseek-ai/dsh-app-boot'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { MockAdapter, textResponse, toolCallResponse } from '../../../../../core/agent-loop/tests/mock-adapter.ts'
import type {} from '../../../src/index.ts'
import type {} from '../../../src/supervisor.ts'

const ctx = await boot('vm-supervision-test', fileURLToPath(new URL('./supervision.cordis.yml', import.meta.url)))
try {
  const executor = new MockAdapter([
    textResponse('Finished without checking'),
    toolCallResponse('verify', 'vm_shell', { command: 'id -u' }),
    toolCallResponse('finish', 'vm_task', { action: 'complete', summary: 'Verified root in the VM' }),
    textResponse('Verified root access in the guest.'),
    ...Array.from({ length: 3 }, () => textResponse('Finished without checking the fixture service.')),
  ])
  const reviewer = new MockAdapter([
    textResponse(JSON.stringify({ decision: 'continue', reason: 'Missing guest verification.', instruction: 'Run id -u in the guest.', evidence: [], progress: false })),
    (options) => {
      const content = options.messages[0]?.content[0]
      assert.ok(content?.type === 'text')
      const input = JSON.parse(content.text) as { records: { kind: string; seq: number }[] }
      const result = input.records.findLast((record: { kind: string }) => record.kind === 'result')
      assert.ok(result)
      return textResponse(JSON.stringify({ decision: 'complete', reason: 'Guest root access verified.', instruction: 'Report the verified result.', evidence: [result.seq], progress: true }))
    },
    ...Array.from({ length: 3 }, () => textResponse(JSON.stringify({ decision: 'blocked', reason: 'The required fixture service is unavailable.', instruction: 'Inspect the local fixture service.', evidence: [], progress: false, blocker: { kind: 'technical', key: 'fixture-service' } }))),
  ])
  ctx.llm.registerAdapter(['mock'], executor)
  ctx.llm.registerAdapter(['reviewer'], reviewer)
  const agent = await ctx.agentLoop.create(SessionId('supervision-composition'), { provider: 'mock', model: 'local' })
  agent.session.append('agent-preset/selected', { agentPreset: 'autonomous' })
  agent.followup(createUserMessage({
    content: [{ type: 'text', text: 'Verify root access inside the guest.' }], source: { kind: 'user' },
  }))
  while (ctx.veyrunVM.state(agent)?.phase !== 'completed') await setTimeout(5)
  await agent.whenIdle()
  assert.equal(ctx.veyrunVM.state(agent)?.phase, 'completed')
  const blocked = await ctx.agentLoop.create(SessionId('supervision-blocked'), { provider: 'mock', model: 'local' })
  blocked.session.append('agent-preset/selected', { agentPreset: 'autonomous' })
  blocked.followup(createUserMessage({
    content: [{ type: 'text', text: 'Verify the unavailable fixture service.' }], source: { kind: 'user' },
  }))
  while (ctx.veyrunVM.state(blocked)?.phase !== 'stalled') await setTimeout(5)
  await blocked.whenIdle()
  assert.equal(ctx.veyrunVM.state(blocked)?.phase, 'stalled')
  const blockedEvents = blocked.session.snapshotEvents()
  const blockedEnding = blockedEvents.filter(event => event.type === 'turn/end').at(-1)?.data.reason
  assert.deepEqual(blockedEnding, { kind: 'blocked' })
  console.log(JSON.stringify({
    executor: executor.requests.map(request => ({ provider: request.provider, model: request.model })),
    reviewer: reviewer.requests.map(request => ({
      provider: request.provider, model: request.model, tools: request.tools, purpose: request.purpose,
    })),
    verdicts: agent.session.snapshotEvents().flatMap(event => event.type === 'veyrun/supervision' && event.data.kind === 'result' ? [event.data.verdict] : []),
    goal: { objective: ctx.goals.get(agent)?.objective, phase: ctx.goals.get(agent)?.phase,
      rounds: ctx.goals.get(agent)?.roundsStarted, limit: ctx.goals.get(agent)?.maxGoalRounds },
    ending: agent.session.snapshotEvents().filter(event => event.type === 'turn/end').at(-1)?.data.reason,
    blocked: {
      phase: ctx.veyrunVM.state(blocked)?.phase,
      ending: blockedEnding,
      notices: blockedEvents.flatMap(event => event.type === 'user/message' && event.data.source.kind === 'veyrun-autonomy' && event.data.source.form === 'notice'
        ? [{ summary: event.data.source.summary, content: event.data.content }] : []),
      guestCalls: blockedEvents.filter(event => event.type === 'tool/call').length,
    },
  }))
} finally { await ctx.fiber.dispose() }
