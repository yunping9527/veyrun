/** Source-launch fixture using the real Loader and execution-policy owner. */
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { boot } from '@deepseek-ai/dsh-app-boot'
import { SessionId } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { MockAdapter, textResponse, toolCallResponse } from '../../../../../core/agent-loop/tests/mock-adapter.ts'
import type {} from '../../../src/index.ts'

const ctx = await boot('vm-mode-test', fileURLToPath(new URL('./cordis.yml', import.meta.url)))
try {
  assert.ok(ctx.llm, 'Model registry must activate')
  const adapter = new MockAdapter([
    textResponse('Standard answer'), textResponse('Inspecting the guest'),
    toolCallResponse('shell', 'vm_shell', { command: 'id -u' }),
    toolCallResponse('complete', 'vm_task', { action: 'complete', summary: 'Verified root guest access' }),
    textResponse('Finished'),
  ])
  ctx.llm.registerAdapter(['mock'], adapter)
  const id = SessionId('mode-composition')
  const agent = await ctx.agentLoop.create(id, { provider: 'mock', model: 'mock' })
  agent.session.append('agent-preset/selected', { agentPreset: 'standard' })
  const ask = () => { agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Inspect root access in the guest.' }], source: { kind: 'user' } })) }
  ask(); await agent.whenIdle()
  assert.equal(adapter.requests.length, 1)
  await ctx.veyrunVM.setExecutionMode(id, 'autonomous')
  ask(); await agent.whenIdle()
  assert.equal(adapter.requests.length, 5)
  assert.equal(ctx.agents.get(id), agent)
  assert.equal(ctx.veyrunVM.state(agent)?.phase, 'completed')
  await ctx.veyrunVM.setExecutionMode(id, 'standard')
  const mode = ctx.sessionProjections.snapshot(agent.session).values.vmExecutionMode
  assert.deepEqual(mode, { mode: 'standard', pending: null })
  console.log(JSON.stringify({
    sameAgent: ctx.agents.get(id) === agent, requests: adapter.requests.length, mode,
    changes: agent.session.snapshotEvents().filter(event => event.type === 'veyrun/execution-mode').map(event => event.data),
  }))
} finally { await ctx.fiber.dispose() }
