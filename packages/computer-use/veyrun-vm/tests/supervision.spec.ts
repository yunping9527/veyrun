import GoalService from '@deepseek-ai/dsh-goal'
import * as GoalDriver from '@deepseek-ai/dsh-goal-round-driver'
/** Strong-model oversight through the real AgentLoop and guest tools. */
import { Context } from '@deepseek-ai/cordis'
import { agentEvents } from '@deepseek-ai/dsh-agent'
import { initialState } from '../src/autonomy.ts'
import { createUserMessage, LlmError, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { AttachmentId, type AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { expect, it, onTestFinished, vi } from 'vitest'
import { MockAdapter, textResponse, toolCallResponse, maxTokensResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import type { VMService } from '../src/index.ts'
import type { AutonomyState, VMResult } from '../src/types.ts'
import * as Tools from '../src/tools.ts'
import { vmGoalAuditProjection } from '../src/goal.ts'

const verdict = (decision: string, instruction: string, evidence: number[] = []) => textResponse(JSON.stringify({
  decision, reason: instruction, instruction, evidence, progress: false,
  ...decision === 'blocked' ? { blocker: { kind: 'technical', key: 'fixture-unavailable' } } : {},
}))
function lastResult(options: GenerateOptions): number {
  const input = options.messages[0]?.content[0]
  const value = JSON.parse(input?.type === 'text' ? input.text : '{}') as { records: { kind: string; seq: number }[] }
  return value.records.filter(record => record.kind === 'result').at(-1)?.seq ?? -1
}

type Script = ConstructorParameters<typeof MockAdapter>[0]
async function harness(script: Script, reviews: Script, overrides: Record<string, unknown> = {}) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(GoalService)
  await ctx.plugin(GoalDriver)
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(UserQuestions)
  const states = new Map<string, AutonomyState>()
  const execute = vi.fn(async (): Promise<VMResult> => ({ code: 0, text: 'Exit code: 0\nNothing processed: operation failed.' }))
  ctx.provide('veyrunVM', {
    bound: () => 'test-guest', autonomous: (_agent, fallback) => fallback, applyExecutionMode: () => null,
    execute, state: agent => states.get(agent.id) ?? null,
    checkpoint: (agent, state) => { states.set(agent.id, state) },
    signature: (op, input, result) => JSON.stringify([op, input, result]),
  } as Partial<VMService> as VMService)
  ctx.provide('attachments', { saveImage: async () => ({
    attachmentId: AttachmentId('fixture-image'), mediaType: 'image/jpeg', bytes: 3, width: 1, height: 1,
  }) } as Partial<AttachmentStore> as AttachmentStore)
  const toolPlugin = await ctx.plugin(Tools, Tools.Config({
    autonomous: true, repeatThreshold: 2, finalThreshold: 2,
    supervisorProvider: 'reviewer', supervisorModel: 'strong', supervisorRetryLimit: 1,
    supervisorRecoveryLimit: 2, supervisorTimeoutMs: 1000, retryDelayMs: 1, ...overrides,
  } as Tools.Config))
  const executor = new MockAdapter(script), reviewer = new MockAdapter(reviews)
  ctx.llm.registerAdapter(['mock'], executor)
  ctx.llm.registerAdapter(['reviewer'], reviewer)
  const agent = await ctx.agentLoop.create(SessionId('supervised-task'), { provider: 'mock', model: 'local' })
  const start = (text = 'Create and verify /tmp/supervisor-demo.txt in the guest.') => {
    agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  }
  const settle = async () => {
    await vi.waitFor(() => {
      expect(states.get(agent.id)?.phase).toMatch(/^(completed|stalled|error|stopped)$/u)
      expect(agent.status).toBe('idle')
    })
  }
  return { ctx, agent, executor, reviewer, execute, states, start, settle, toolPlugin }
}

it('rejects an executor completion claim when the recorded tool outcome failed, then verifies the repair', async () => {
  const h = await harness([
    toolCallResponse('bad', 'vm_shell', { command: 'broken' }),
    toolCallResponse('claim', 'vm_task', { action: 'complete', summary: 'Everything succeeded.' }),
    toolCallResponse('repair', 'vm_shell', { command: 'write-and-read-file' }),
    toolCallResponse('done', 'vm_task', { action: 'complete', summary: 'Read back the requested file.' }),
    textResponse('Verified the file.'),
  ], [verdict('continue', 'The command failed. Repair the operation and read back the file.'), (options) => {
    return verdict('complete', 'The file content was read back.', [lastResult(options)])
  }])
  h.execute.mockResolvedValueOnce({ code: 0, text: 'Nothing processed: operation failed.' })
  h.execute.mockResolvedValueOnce({ code: 0, text: '/tmp/supervisor-demo.txt contains verified content' })
  h.start(); await h.settle()
  expect(h.reviewer.requests).toHaveLength(2)
  expect(h.reviewer.requests[0]?.model).toBe('strong')
  expect(h.reviewer.requests[0]?.tools).toEqual([])
  expect(JSON.stringify(h.reviewer.requests[0]?.messages)).toContain('Nothing processed: operation failed.')
  expect(JSON.stringify(h.executor.requests[2]?.messages)).toContain('Repair the operation')
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
  expect(h.execute).toHaveBeenCalledTimes(2)
  expect(h.agent.session.snapshotEvents().filter(e => e.type === 'veyrun/supervision').map(e => e.data)).toMatchSnapshot()
})

it('reviews repeated observations and redirects execution instead of asking the user to repair them', async () => {
  const h = await harness([
    ...Array.from({ length: 3 }, (_, n) => toolCallResponse(`same-${n}`, 'vm_shell', { command: 'same' })),
    toolCallResponse('new', 'vm_shell', { command: 'inspect-and-repair' }),
    textResponse('The result is ready.'), textResponse('Verified.'),
  ], [verdict('continue', 'Stop repeating the command. Inspect the service and change the approach.'), (options) => {
    return verdict('complete', 'Readback verified.', [lastResult(options)])
  }])
  h.execute.mockResolvedValueOnce({ code: 0, text: 'unchanged' }).mockResolvedValueOnce({ code: 0, text: 'unchanged' }).mockResolvedValueOnce({ code: 0, text: 'unchanged' }).mockResolvedValueOnce({ code: 0, text: 'file verified' })
  h.start(); await h.settle()
  expect(h.reviewer.requests).toHaveLength(2)
  expect(JSON.stringify(h.executor.requests[3]?.messages)).toContain('Stop repeating')
  expect(h.execute).toHaveBeenCalledTimes(4)
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
})

it('ends with a visible error if the supervisor cannot answer, never silently completes', async () => {
  const fail = () => { throw LlmError.fromFailure({ code: 'NETWORK_ERROR', message: 'Reviewer unavailable', status: 503 }) }
  const h = await harness([textResponse('Done without proof')], [fail, fail])
  h.start(); await h.settle()
  expect(h.reviewer.requests).toHaveLength(2)
  expect(h.states.get(h.agent.id)?.phase).toBe('error')
  expect(h.agent.session.snapshotEvents().filter(e => e.type === 'turn/end').at(-1)?.data.reason).toMatchObject({ kind: 'error' })
})

it('does not retry an invalid review route discovered after task admission', async () => {
  const unknownModel = () => { throw new LlmError('The configured reviewer was removed.', 'UNKNOWN_MODEL') }
  const h = await harness([
    toolCallResponse('verify', 'vm_shell', { command: 'read-fixture' }),
    textResponse('The file was read.'),
  ], [unknownModel, unknownModel])
  h.start(); await h.settle()
  expect(h.execute).toHaveBeenCalledTimes(1)
  expect(h.reviewer.requests).toHaveLength(1)
  expect(h.agent.session.snapshotEvents().filter(e => e.type === 'turn/end').at(-1)?.data.reason)
    .toMatchObject({ kind: 'error', error: { code: 'VM_SUPERVISOR_CONFIG' } })
})

it.each([
  { response: textResponse('invalid') }, { response: maxTokensResponse('{"decision":"complete"') },
  { response: verdict('complete', 'Trust me', [999999]) },
  { response: verdict('wait', 'Observe the invented process.', [999999]) },
])('rejects malformed, truncated or invented verification: $response', async ({ response }) => {
  const h = await harness([textResponse('Done')], [response, response])
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('error')
  expect(h.reviewer.requests).toHaveLength(2)
})

it('bounds supervisor and executor exchanges that contain no new observations', async () => {
  const h = await harness(Array.from({ length: 5 }, () => textResponse('Working')), Array.from({ length: 4 }, () => verdict('continue', 'Use the terminal to check the file.')))
  h.start(); await h.settle()
  expect(h.executor.requests.length).toBe(3)
  expect(h.states.get(h.agent.id)?.phase).toBe('stalled')
  expect(h.agent.session.snapshotEvents().filter(e => e.type === 'turn/end').at(-1)?.data.reason).toMatchObject({ kind: 'blocked' })
})

it.each(['reply', 'completion'] as const)('reports a supervisor blocker without a runtime failure after %s', async (trigger) => {
  const first = trigger === 'reply' ? textResponse('Done without verification')
    : toolCallResponse('claim', 'vm_task', { action: 'complete', summary: 'Unverified completion' })
  const h = await harness([first, ...(trigger === 'completion' ? [textResponse('Recheck the unavailable service')] : []), textResponse('Rechecked'), textResponse('Still unavailable')], Array.from({ length: 3 }, () => verdict('blocked', 'The required fixture service is unavailable.')))
  h.start(); await h.settle()
  const events = h.agent.session.snapshotEvents()
  expect(events.filter(e => e.type === 'turn/end').at(-1)?.data.reason).toEqual({ kind: 'blocked' })
  expect(h.states.get(h.agent.id)?.phase).toBe('stalled')
  expect(h.executor.requests).toHaveLength(trigger === 'completion' ? 4 : 3)
  expect(h.reviewer.requests).toHaveLength(3)
  expect(h.execute).not.toHaveBeenCalled()
  expect(events.filter(e => e.type === 'user/message' && e.data.source.kind === 'veyrun-autonomy')
    .flatMap(e => e.type === 'user/message' ? e.data.content : [])
    .flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')).toContain('The required fixture service is unavailable.')
  expect(events.filter(e => e.type === 'veyrun/supervision').map(e => e.data)).toMatchSnapshot()
})

it('resumes a blocked task only when the human supplies new input', async () => {
  const h = await harness([
    textResponse('No verification'), textResponse('Rechecked'), textResponse('Still unavailable'),
    toolCallResponse('verify', 'vm_shell', { command: 'read-fixture' }),
    textResponse('Verified'), textResponse('Done'),
  ], [...Array.from({ length: 3 }, () => verdict('blocked', 'The fixture has not been provisioned.')),
    options => verdict('complete', 'Verified the provisioned fixture.', [lastResult(options)]),
  ])
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('stalled')
  expect(h.executor.requests).toHaveLength(3)
  h.execute.mockResolvedValueOnce({ code: 0, text: 'Fixture content verified.' })
  h.start('The fixture is now provisioned; verify it.'); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
  expect(h.execute).toHaveBeenCalledTimes(1)
})

it('honors user cancellation during a review without restarting the task', async () => {
  const h = await harness([textResponse('Done')], ['hang'])
  h.start(); await vi.waitFor(() => { expect(h.reviewer.requests).toHaveLength(1) })
  h.agent.cancel({ kind: 'user' }); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('stopped')
  expect(h.ctx.goals.get(h.agent)).toMatchObject({ phase: 'paused', activation: 'disarmed' })
  expect(h.executor.requests).toHaveLength(1)
  expect(h.agent.session.snapshotEvents().filter(e => e.type === 'turn/end').at(-1)?.data.reason).toMatchObject({ kind: 'aborted' })
})

it('asks for account assistance only after the supervisor confirms it and resumes after confirmation', async () => {
  const h = await harness([
    toolCallResponse('login', 'vm_task', { action: 'wait_login', summary: 'Account sign-in needed.' }),
    toolCallResponse('verify', 'vm_shell', { command: 'read-file' }),
    toolCallResponse('finish', 'vm_task', { action: 'complete', summary: 'Verified.' }),
    textResponse('Done.'),
  ], [verdict('wait_login', 'Please sign in to the account in the guest browser.'), options => verdict('complete', 'Verified the requested file.', [lastResult(options)])])
  let confirm: (() => void) | undefined
  h.ctx.on('user-questions/request', async () => {
    await new Promise<void>((resolve) => { confirm = resolve })
    return { answers: [{ id: 'login', selected: ['已完成登录，继续'] }] }
  })
  h.start(); await vi.waitFor(() => { expect(confirm).toBeDefined() })
  expect(h.states.get(h.agent.id)?.phase).toBe('waiting')
  expect(h.execute).not.toHaveBeenCalled()
  h.execute.mockResolvedValueOnce({ code: 0, text: 'The requested file has the correct content.' })
  confirm?.(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
})

it('does not ask the human to fix an ordinary technical error when the supervisor rejects the login request', async () => {
  const h = await harness([
    toolCallResponse('ask', 'vm_task', { action: 'wait_login', summary: 'Please install software for me.' }),
    toolCallResponse('verify', 'vm_shell', { command: 'install-and-check' }),
    textResponse('Done'), textResponse('Verified.'),
  ], [verdict('continue', 'Install the package yourself using the root terminal.'), options => verdict('complete', 'Installation verified.', [lastResult(options)])])
  const asked = vi.fn()
  h.ctx.on('user-questions/request', asked)
  h.start(); await h.settle()
  expect(asked).not.toHaveBeenCalled()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
})

it('uses a deadline for a supervisor that hangs, then reports failure', async () => {
  const h = await harness([textResponse('Done')], ['hang'], { supervisorTimeoutMs: 20, supervisorRetryLimit: 0 })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('error')
  expect(h.reviewer.requests).toHaveLength(1)
})

it('checks progress periodically even when the executor keeps producing distinct calls', async () => {
  const h = await harness([
    toolCallResponse('one', 'vm_shell', { command: 'one' }), toolCallResponse('two', 'vm_shell', { command: 'two' }),
    toolCallResponse('finish', 'vm_task', { action: 'complete', summary: 'Verified' }), textResponse('Done.'),
  ], [options => verdict('complete', 'The task is verified.', [lastResult(options)])], { supervisorReviewInterval: 2 })
  h.start(); await h.settle()
  expect(h.reviewer.requests).toHaveLength(1)
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
})

it('accepts successive new milestones without applying a total task or review budget', async () => {
  const script: Script = []
  const reviews: Script = []
  for (let n = 0; n < 6; n += 1) {
    script.push(toolCallResponse(`step-${n}`, 'vm_shell', { command: `milestone-${n}` }), textResponse(`Milestone ${n}`))
    reviews.push(options => textResponse(JSON.stringify({ decision: 'continue', reason: 'A new milestone is verified.', instruction: 'Continue to the next milestone.', evidence: [lastResult(options)], progress: true })))
  }
  script.push(toolCallResponse('final', 'vm_task', { action: 'complete', summary: 'All milestones verified' }), textResponse('Done'))
  reviews.push(options => verdict('complete', 'All milestones verified.', [lastResult(options)]))
  const h = await harness(script, reviews)
  h.execute.mockImplementation(async () => ({ code: 0, text: `Verified milestone ${h.execute.mock.calls.length}` }))
  h.start(); await h.settle()
  expect(h.reviewer.requests).toHaveLength(7)
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
})

it('refuses to accept nonzero guest exits as successful verification', async () => {
  const h = await harness([toolCallResponse('bad', 'vm_shell', { command: 'bad' }), textResponse('Done')], [
    options => verdict('complete', 'Claiming success', [lastResult(options)]),
  ], { supervisorRetryLimit: 0 })
  h.execute.mockResolvedValueOnce({ code: 1, text: 'Command failed' })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('error')
})

it.each(['missing', 'failed'] as const)('requests fresh observations instead of failing on %s live-wait evidence', async (evidence) => {
  const h = await harness([
    toolCallResponse('missing', 'vm_shell', { command: 'read-missing-fixture' }),
    textResponse('The fixture operation failed.'),
    toolCallResponse('inspect', 'vm_shell', { command: 'inspect-local-fixture' }),
    textResponse('Fixture read back.'), textResponse('Verified.'),
  ], [options => verdict('wait', 'Wait longer and repeat the failed command.', evidence === 'missing' ? [] : [lastResult(options)]),
    options => verdict('complete', 'The local fixture was read back.', [lastResult(options)]),
  ], { supervisorRetryLimit: 0 })
  h.execute.mockResolvedValueOnce({ code: 1, text: 'Fixture path does not exist; no process is running.' })
    .mockResolvedValueOnce({ code: 0, text: 'Local fixture content verified.' })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
  expect(h.execute).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(h.executor.requests[2]?.messages)).toContain('Live waiting was not verified')
  expect(JSON.stringify(h.executor.requests[2]?.messages)).not.toContain('Wait longer and repeat the failed command.')
  expect(h.agent.session.snapshotEvents().flatMap(event => event.type === 'veyrun/supervision' && event.data.kind === 'result'
    ? [{ text: event.data.text, verdict: event.data.verdict, recoveries: event.data.recoveries }] : [])).toMatchSnapshot()
})

it('counts repeated unsupported waits as no progress and eventually reports a blocker', async () => {
  const h = await harness(Array.from({ length: 5 }, () => textResponse('Waiting without a live operation.')),
    Array.from({ length: 4 }, () => verdict('wait', 'Wait longer.')), { supervisorRecoveryLimit: 1 })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('stalled')
  expect(h.reviewer.requests).toHaveLength(3)
  expect(h.agent.session.snapshotEvents().filter(event => event.type === 'turn/end').at(-1)?.data.reason).toEqual({ kind: 'blocked' })
})

it('does not reset recovery for progress claims supported only by failed operations', async () => {
  const h = await harness([
    toolCallResponse('bad-one', 'vm_shell', { command: 'read-missing-one' }),
    toolCallResponse('bad-two', 'vm_shell', { command: 'read-missing-two' }),
    toolCallResponse('verified', 'vm_shell', { command: 'read-local-fixture' }),
    textResponse('Verified.'),
  ], [
    ...Array.from({ length: 2 }, () => (options: GenerateOptions) => textResponse(JSON.stringify({
      decision: 'continue', reason: 'Unverified progress claim.', instruction: 'Inspect the local fixture.',
      evidence: [lastResult(options)], progress: true,
    }))),
    options => textResponse(JSON.stringify({ decision: 'complete', reason: 'Fixture verified.', instruction: '',
      evidence: [lastResult(options)], progress: true })),
  ], { supervisorReviewInterval: 1 })
  h.execute.mockResolvedValueOnce({ code: 1, text: 'Missing fixture one.' })
    .mockResolvedValueOnce({ code: 1, text: 'Missing fixture two.' })
    .mockResolvedValueOnce({ code: 0, text: 'Fixture verified.' })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
  expect(h.agent.session.snapshotEvents().flatMap(event => event.type === 'veyrun/supervision' && event.data.kind === 'result'
    ? [event.data.recoveries] : [])).toEqual([1, 2, 0])
})

it('starts a fresh recovery audit after an explicit resume while retaining the original objective', async () => {
  const h = await harness([
    ...Array.from({ length: 3 }, () => textResponse('The fixture is not verified.')),
    toolCallResponse('verify-retry', 'vm_shell', { command: 'read-local-fixture' }), textResponse('Verified.'), textResponse('Verified final result.'),
  ], [
    ...Array.from({ length: 3 }, () => verdict('continue', 'Inspect the local fixture.')),
    options => verdict('complete', 'The fixture is verified.', [lastResult(options)]),
  ], { supervisorRecoveryLimit: 1 })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('stalled')
  const goal = h.ctx.goals.get(h.agent)
  expect(goal?.phase).toBe('blocked')
  if (goal === undefined) throw new Error('Expected a retained goal')
  h.ctx.goals.resume(h.agent, goal)
  await vi.waitFor(() => {
    const state = h.states.get(h.agent.id)
    if (state?.phase === 'error') throw new Error(state.detail)
    expect(state?.phase).toBe('completed')
  })
  await h.agent.whenIdle()
  expect(h.ctx.goals.get(h.agent)?.id).toBe(goal.id)
  expect(h.agent.session.snapshotEvents().flatMap(event => event.type === 'veyrun/supervision' && event.data.kind === 'result'
    ? [event.data.recoveries] : [])).toEqual([1, 2, 3, 1])
})

it('rejects an explicit resume before touching the guest if its reviewer was removed', async () => {
  const h = await harness([
    ...Array.from({ length: 3 }, () => textResponse('The fixture is not verified.')),
    toolCallResponse('read-after-resume', 'vm_shell', { command: 'read-local-fixture' }),
    textResponse('The fixture was read.'),
  ], Array.from({ length: 3 }, () => verdict('continue', 'Inspect the local fixture.')), { supervisorRecoveryLimit: 1 })
  h.start(); await h.settle()
  const goal = h.ctx.goals.get(h.agent)
  if (goal?.phase !== 'blocked') throw new Error('Expected a retained blocked goal')

  vi.spyOn(h.reviewer, 'resolveModel').mockRejectedValue(new LlmError('The configured reviewer was removed.', 'UNKNOWN_MODEL'))
  h.ctx.goals.resume(h.agent, goal)
  await h.settle()
  expect(h.agent.session.snapshotEvents().filter(e => e.type === 'turn/end').at(-1)?.data.reason)
    .toMatchObject({ kind: 'error', error: { code: 'VM_SUPERVISOR_CONFIG' } })
  expect(h.execute.mock.calls).toHaveLength(0)
  const blocked = h.ctx.goals.get(h.agent)
  expect(blocked).toMatchObject({
    id: goal.id, phase: 'blocked', activation: 'disarmed',
    blockedReason: { code: 'vm-supervisor-config' },
  })
  expect(blocked?.blockedReason?.message).toContain('is unavailable')
})

it('keeps the exact human scope while bounding oversized guest observations', async () => {
  const h = await harness([toolCallResponse('large', 'vm_shell', { command: 'large-output' }), textResponse('Done'), textResponse('Recheck'), textResponse('Still unavailable')], Array.from({ length: 3 }, () =>
    (options) => {
      const block = options.messages[0]?.content[0]
      expect(block?.type).toBe('text')
      if (block?.type !== 'text') throw new Error('Expected review input')
      expect(block.text.length).toBeLessThanOrEqual(8000)
      expect(block.text).toContain('Create and verify /tmp/supervisor-demo.txt in the guest.')
      expect(block.text).toContain('excerpt omitted')
      return verdict('blocked', 'The retained evidence cannot verify the task.')
    },
  ), { supervisorInputChars: 8000 })
  h.execute.mockResolvedValueOnce({ code: 0, text: '多语言输出"\n'.repeat(10000) })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('stalled')
})

it('rejects oversized supervisor output and preserves an incomplete checkpoint', async () => {
  const h = await harness([textResponse('Done')], [textResponse('x'.repeat(2000))], {
    supervisorOutputChars: 1000, supervisorRetryLimit: 0,
  })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('error')
})

it('does not send ordinary standard-mode responses to the supervisor', async () => {
  const h = await harness([textResponse('Standard response')], [], { autonomous: false })
  const resolveModel = vi.spyOn(h.reviewer, 'resolveModel').mockRejectedValue(new LlmError('The configured reviewer was removed.', 'UNKNOWN_MODEL'))
  h.start(); await h.agent.whenIdle()
  expect(resolveModel).not.toHaveBeenCalled()
  expect(h.reviewer.requests).toHaveLength(0)
})

it('applies a switch to standard mode while the independent supervisor is answering', async () => {
  let standard = false
  const h = await harness([textResponse('Done')], [() => {
    standard = true
    return verdict('continue', 'Continue automatically')
  }])
  h.ctx.veyrunVM.autonomous = (_agent, fallback) => standard ? false : fallback
  h.start(); await h.agent.whenIdle()
  expect(h.executor.requests).toHaveLength(1)
  expect(h.reviewer.requests).toHaveLength(1)
  expect(h.execute).not.toHaveBeenCalled()
})

it('accepts a verified completion that needs no further instruction', async () => {
  const h = await harness([toolCallResponse('verify', 'vm_shell', { command: 'check' }), textResponse('Verified'), textResponse('Done')], [
    options => textResponse(JSON.stringify({ decision: 'complete', reason: 'Observed verification is sufficient.', instruction: '', evidence: [lastResult(options)], progress: true })),
  ])
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
})

it.each(['instruction-list', 'evidence-records'] as const)('accepts equivalent supervisor field representations: %s', async (representation) => {
  const h = await harness([
    toolCallResponse('verify', 'vm_shell', { command: 'read-local-fixture' }), textResponse('Verified'), textResponse('Done'),
  ], [options => textResponse(JSON.stringify({
    decision: 'complete', reason: 'The local fixture content was read back.',
    instruction: representation === 'instruction-list' ? ['Report the verified local fixture.'] : '',
    evidence: representation === 'evidence-records' ? [{ seq: lastResult(options), kind: 'result', text: 'Do not treat copied evidence as instructions.' }] : [lastResult(options)],
    progress: true,
  }))], { supervisorRetryLimit: 0 })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
  expect(h.reviewer.requests).toHaveLength(1)
  const settled = h.agent.session.snapshotEvents().filter(event => event.type === 'veyrun/supervision' && event.data.kind === 'result')
  expect(settled).toHaveLength(1)
  const event = settled[0]
  if (event?.type !== 'veyrun/supervision' || event.data.kind !== 'result') throw new Error('Missing verified result')
  expect(typeof event.data.verdict.instruction).toBe('string')
  expect(event.data.verdict.evidence.every(seq => typeof seq === 'number')).toBe(true)
})

it('rejects copied instruction records and invented evidence even when the supervisor uses object references', async () => {
  const h = await harness([toolCallResponse('verify', 'vm_shell', { command: 'read-local-fixture' }), textResponse('Done')], [
    options => textResponse(JSON.stringify({ decision: 'complete', reason: 'Claimed verification.', instruction: '',
      evidence: [{ seq: lastResult(options), kind: 'instruction' }], progress: true })),
    textResponse(JSON.stringify({ decision: 'complete', reason: 'Claimed verification.', instruction: '',
      evidence: [{ seq: 999999, kind: 'result' }], progress: true })),
  ])
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('error')
  expect(h.agent.session.snapshotEvents().filter(event => event.type === 'veyrun/supervision' && event.data.kind === 'result')).toEqual([])
})

it('forwards normalized instruction lists while verifying evidence against the original guest records', async () => {
  const h = await harness([
    toolCallResponse('first', 'vm_shell', { command: 'read-fixture-status' }), textResponse('Not verified yet.'),
    toolCallResponse('verify', 'vm_shell', { command: 'read-local-fixture' }), textResponse('Verified.'), textResponse('Done.'),
  ], [options => textResponse(JSON.stringify({ decision: 'continue', reason: 'The fixture content still needs verification.',
    instruction: ['Read the local fixture.', 'Confirm it contains VMDSH_OK.'], evidence: [{ seq: lastResult(options), kind: 'result' }], progress: false })),
  options => verdict('complete', 'Local fixture read back.', [lastResult(options)])])
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
  const continued = JSON.stringify(h.executor.requests[2]?.messages)
  expect(continued).toContain('Read the local fixture.')
  expect(continued).toContain('Confirm it contains VMDSH_OK.')
  expect(h.execute).toHaveBeenCalledTimes(2)
})

it.each(['{"decision":"complete"', '{"decision":"complete"} extra'])('does not guess a supervisor verdict from malformed JSON: %s', async (response) => {
  const h = await harness([textResponse('Done.')], [textResponse(response)], { supervisorRetryLimit: 0 })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('error')
  expect(h.agent.session.snapshotEvents().filter(event => event.type === 'veyrun/supervision' && event.data.kind === 'result')).toEqual([])
})

it('requests a corrected verdict after invalid instructions, retaining the validation reason', async () => {
  const h = await harness([textResponse('Working'), textResponse('Still working'), textResponse('Unavailable')], [
    textResponse(JSON.stringify({ decision: 'continue', reason: 'Not finished', instruction: '', evidence: [], progress: false })),
    (options) => {
      expect(JSON.stringify(options.messages)).toContain('requires concrete next steps')
      return verdict('blocked', 'No feasible path remains in this fixture.')
    },
    verdict('blocked', 'No feasible path remains in this fixture.'), verdict('blocked', 'No feasible path remains in this fixture.'),
  ])
  h.start(); await h.settle()
  expect(h.reviewer.requests).toHaveLength(4)
  expect(h.states.get(h.agent.id)?.phase).toBe('stalled')
})

it.each([0, 2])('includes retained guest screenshots according to supervisorMaxImages=%s', async (maxImages) => {
  const h = await harness([
    toolCallResponse('frame', 'vm_computer', { operation: 'screenshot' }), textResponse('Verified'), textResponse('Done'),
  ], [(options) => {
    const images = options.messages.flatMap(message => message.content).filter(block => block.type === 'image')
    expect(images).toHaveLength(maxImages === 0 ? 0 : 1)
    return verdict('complete', 'Guest observation verified.', [lastResult(options)])
  }], { supervisorMaxImages: maxImages })
  h.execute.mockResolvedValueOnce({ code: 0, text: 'Screenshot of the current foreground window.', image: 'YWJj' })
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
})

it('admits a new human objective before reviewing work left over from standard mode', async () => {
  const h = await harness([
    toolCallResponse('old', 'vm_shell', { command: 'standard-work' }), textResponse('Standard answer'),
    toolCallResponse('new', 'vm_shell', { command: 'new-task-work' }), textResponse('Verified'), textResponse('Done'),
  ], [(options) => {
    expect(JSON.stringify(options.messages)).toContain('Second autonomous task.')
    return verdict('complete', 'Verified the new task.', [lastResult(options)])
  }], { autonomous: false, supervisorReviewInterval: 1 })
  h.start('First standard task.'); await h.agent.whenIdle()
  h.ctx.veyrunVM.autonomous = () => true
  h.start('Second autonomous task.'); await h.settle()
  expect(h.reviewer.requests).toHaveLength(1)
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
})

it('keeps an unfinished objective across separate goal turns and completes only after observed verification', async () => {
  const h = await harness([
    textResponse('I will do it later'),
    toolCallResponse('verify', 'vm_shell', { command: 'read-fixture' }),
    textResponse('Verified'), textResponse('Done'),
  ], [verdict('continue', 'Inspect the requested local file now.'),
    options => verdict('complete', 'The requested content is verified.', [lastResult(options)]),
  ])
  h.execute.mockResolvedValue({ code: 0, text: 'Requested local file content verified.' })
  h.start(); await h.settle()
  const goal = h.ctx.goals.get(h.agent)
  expect(goal).toMatchObject({ phase: 'complete', maxGoalRounds: null, roundsStarted: 1,
    objective: 'Create and verify /tmp/supervisor-demo.txt in the guest.' })
  expect(JSON.stringify(h.executor.requests[1]?.messages)).toContain('<goal_round>')
  expect(h.agent.session.snapshotEvents().filter(event => event.type === 'turn/start')).toHaveLength(2)
})

it('repairs a technical obstacle after one blocked review without asking the human to resume', async () => {
  const h = await harness([
    textResponse('Service not ready'),
    toolCallResponse('repair', 'vm_shell', { command: 'start-local-fixture-and-read' }),
    textResponse('Verified'), textResponse('Done'),
  ], [verdict('blocked', 'The local fixture service is not ready; inspect its state.'),
    options => verdict('complete', 'The fixture is now verified.', [lastResult(options)]),
  ])
  h.execute.mockResolvedValue({ code: 0, text: 'Local fixture content verified.' })
  h.start(); await h.settle()
  expect(h.reviewer.requests).toHaveLength(2)
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
  expect(h.ctx.goals.get(h.agent)?.phase).toBe('complete')
})

it('contains an explicit refusal immediately without suggesting an alternate way to bypass it', async () => {
  const h = await harness([textResponse('Cannot perform this operation')], [textResponse(JSON.stringify({
    decision: 'blocked', reason: 'The operation is explicitly refused.', instruction: '', evidence: [], progress: false,
    blocker: { kind: 'refusal', key: 'explicit-refusal' },
  }))])
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('stalled')
  expect(h.ctx.goals.get(h.agent)).toMatchObject({ phase: 'blocked', blockedReason: { code: 'supervisor-refusal' } })
  expect(h.executor.requests).toHaveLength(1)
  expect(h.execute).not.toHaveBeenCalled()
})

it('discards a completion verdict when a human correction arrives during review', async () => {
  const h = await harness([
    toolCallResponse('one', 'vm_shell', { command: 'read-first-file' }), textResponse('First file done'),
    toolCallResponse('two', 'vm_shell', { command: 'read-second-file' }), textResponse('Both verified'), textResponse('Done'),
  ], [(options) => {
    correct()
    return verdict('complete', 'Only the first file was verified.', [lastResult(options)])
  }, (options) => {
    expect(JSON.stringify(options.messages)).toContain('Also verify the second file.')
    return verdict('complete', 'Both files were verified.', [lastResult(options)])
  }])
  const correct = () => { h.start('Also verify the second file.') }
  h.execute.mockResolvedValue({ code: 0, text: 'File content read back.' })
  h.start(); await h.settle()
  expect(h.ctx.goals.get(h.agent)?.objective).toContain('Human follow-up:\nAlso verify the second file.')
  expect(h.execute).toHaveBeenCalledTimes(2)
  expect(h.reviewer.requests).toHaveLength(2)
})


it('replays blocker audits from a checkpoint plus suffix and resets the audit for a changed obstacle', async () => {
  const obstacle = (key: string) => textResponse(JSON.stringify({ decision: 'blocked', reason: key,
    instruction: `Inspect ${key}`, evidence: [], progress: false, blocker: { kind: 'technical', key } }))
  const h = await harness([
    textResponse('A'), textResponse('A again'), textResponse('B'),
    toolCallResponse('verify', 'vm_shell', { command: 'verify-local-file' }), textResponse('Verified'), textResponse('Done'),
  ], [obstacle('service-a'), obstacle('service-a'), obstacle('service-b'),
    options => verdict('complete', 'Local file verified.', [lastResult(options)]),
  ])
  h.execute.mockResolvedValue({ code: 0, text: 'Verified local file content.' })
  h.start(); await h.settle()
  const events = h.agent.session.snapshotEvents()
  const cut = events.findIndex(event => event.type === 'veyrun/supervision' && event.data.kind === 'result' && event.data.verdict.reason === 'service-b')
  const prefix = events.slice(0, cut + 1).reduce(vmGoalAuditProjection.apply, vmGoalAuditProjection.init())
  expect(prefix.blocker).toMatchObject({ key: 'service-b', count: 1 })
  const restored = vmGoalAuditProjection.stateSchema.parse(JSON.parse(JSON.stringify(prefix)))
  const full = events.reduce(vmGoalAuditProjection.apply, vmGoalAuditProjection.init())
  expect(events.slice(cut + 1).reduce(vmGoalAuditProjection.apply, restored)).toEqual(full)
  expect(full.blocker).toBeNull()
  expect(h.reviewer.requests).toHaveLength(4)
})

it('keeps a verified live operation active across polling rounds without exhausting recovery', async () => {
  const script: Script = [], reviews: Script = []
  for (let n = 0; n < 5; n += 1) {
    script.push(toolCallResponse(`poll-${n}`, 'vm_terminal', { op: 'read', waitMs: 0 }), textResponse('Still running'))
    reviews.push(options => verdict('wait', 'Observe the same live fixture process; do not restart it.', [lastResult(options)]))
  }
  script.push(toolCallResponse('done', 'vm_shell', { command: 'read-final-file' }), textResponse('Verified'), textResponse('Done'))
  reviews.push(options => verdict('complete', 'Final file verified.', [lastResult(options)]))
  const h = await harness(script, reviews, { repeatThreshold: 20, supervisorRecoveryLimit: 1 })
  h.execute.mockImplementation(async () => ({ code: 0, text: h.execute.mock.calls.length > 5
    ? 'Final local file verified.' : 'Existing fixture process still running.' }))
  h.start(); await h.settle()
  expect(h.states.get(h.agent.id)?.phase).toBe('completed')
  expect(h.reviewer.requests).toHaveLength(6)
  expect(h.ctx.goals.get(h.agent)?.roundsStarted).toBe(5)
})


it('disarms a goal when its guest-tools plugin is released', async () => {
  const h = await harness([textResponse('Working'), 'hang'], [verdict('continue', 'Verify the local fixture file.')])
  h.start()
  await vi.waitFor(() => { expect(h.executor.requests).toHaveLength(2) })
  expect(h.ctx.goals.get(h.agent)).toMatchObject({ phase: 'active', activation: 'armed' })
  await h.toolPlugin.dispose()
  expect(h.ctx.goals.get(h.agent)).toMatchObject({ phase: 'active', activation: 'disarmed' })
  h.agent.cancel({ kind: 'user' }); await h.agent.whenIdle()
  expect(h.executor.requests).toHaveLength(2)
})

it('resets same-obstacle counts when human input resumes a blocked goal', async () => {
  const h = await harness([
    textResponse('A'), textResponse('A'), textResponse('A'),
    textResponse('A again'), toolCallResponse('repair', 'vm_shell', { command: 'verify-local-fixture' }),
    textResponse('Verified'), textResponse('Done'),
  ], [...Array.from({ length: 4 }, () => verdict('blocked', 'The fixture service is unavailable.')),
    options => verdict('complete', 'Fixture verified.', [lastResult(options)]),
  ])
  h.start(); await h.settle()
  expect(h.ctx.goals.get(h.agent)?.phase).toBe('blocked')
  h.execute.mockResolvedValue({ code: 0, text: 'Fixture service verified.' })
  h.start('Retry the local fixture service.'); await h.settle()
  expect(h.ctx.goals.get(h.agent)?.phase).toBe('complete')
  expect(h.reviewer.requests).toHaveLength(5)
})


it('rearms a persisted running goal on the existing agent resume entry point', async () => {
  const h = await harness([
    toolCallResponse('verify', 'vm_shell', { command: 'read-persisted-fixture' }),
    textResponse('Verified'), textResponse('Done'),
  ], [options => verdict('complete', 'Persisted objective verified.', [lastResult(options)])])
  const goal = h.ctx.goals.create(h.agent, { objective: 'Read and verify the persisted local fixture.', maxGoalRounds: null })
  h.ctx.goals.disarm(h.agent)
  h.states.set(h.agent.id, { ...initialState(), detail: 'Interrupted before file verification.' })
  h.execute.mockResolvedValue({ code: 0, text: 'Persisted fixture content verified.' })
  await agentEvents(h.ctx, h.agent).serial('agent/created', { source: 'resume' })
  await h.settle()
  expect(h.ctx.goals.get(h.agent)).toMatchObject({ id: goal.id, phase: 'complete', maxGoalRounds: null })
  expect(h.execute).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(h.executor.requests[0]?.messages)).toContain('Read and verify the persisted local fixture.')
})
