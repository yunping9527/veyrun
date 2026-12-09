import GoalService from '@deepseek-ai/dsh-goal'
import * as GoalDriver from '@deepseek-ai/dsh-goal-round-driver'
/** Autonomous task progress and real DSH loop regressions, without model keys. */
import { expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createUserMessage, LlmError } from '@deepseek-ai/dsh-llm'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type { VMService } from '../src/index.ts'
import type { AutonomyState } from '../src/types.ts'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import { MockAdapter, maxTokensResponse, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'
import * as Tools from '../src/tools.ts'
import { VMExecutionModes } from '../src/execution-mode.ts'
import { initialState, observedProgress } from '../src/autonomy.ts'

it('detects short action cycles with unchanged outcomes and retains bounded history', () => {
  let state = initialState()
  for (const signature of ['a', 'b', 'a', 'b', 'a', 'b']) state = observedProgress(state, signature, 4, 4)
  expect(state).toMatchInlineSnapshot(`
    {
      "continuations": 0,
      "detail": "Repeated actions produced identical observations. Execution paused; send a follow-up to change the approach.",
      "failureStreak": 0,
      "noProgress": 4,
      "phase": "stalled",
      "recent": [
        "a",
        "b",
        "a",
        "b",
      ],
    }
  `)
  expect(observedProgress({ ...state, phase: 'running' }, 'new output', 4, 4).noProgress).toBe(0)
})

it('pauses after consecutive failures even when every argument differs', () => {
  let state = initialState()
  for (const signature of ['click 搜尋', 'click 縮小', 'click 關閉', 'click 放大']) {
    state = observedProgress(state, signature, 12, 4, true)
  }
  expect(state.noProgress).toBe(0)
  expect(state.failureStreak).toBe(4)
  expect(state.phase).toBe('stalled')
  expect(state.detail).toContain('Consecutive guest actions failed')
  expect(observedProgress(state, 'click 圖層', 12, 4).failureStreak).toBe(0)
})

async function harness(autonomous: boolean, script: ConstructorParameters<typeof MockAdapter>[0], outputRetryLimit = 2) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(GoalService)
  await ctx.plugin(GoalDriver)
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(UserQuestions)
  const modes = new VMExecutionModes(ctx)
  await modes.initialize()
  const states = new Map<string, AutonomyState>()
  const execute = vi.fn(async (_agent: Parameters<VMService['execute']>[0], _operation: string, _input: Record<string, unknown>, _signal: AbortSignal) => ({ code: 0, text: 'uid=0(root) guest-only' }))
  // This fixture supplies the service's public operations without a QEMU process.
  ctx.provide('veyrunVM', {
    bound: () => 'fixture-kali', execute,
    autonomous: (agent, fallback) => modes.autonomous(agent, fallback),
    applyExecutionMode: agent => modes.apply(agent),
    state: agent => states.get(agent.session.id) ?? null,
    checkpoint: (agent, state) => { states.set(agent.session.id, state) },
    signature: (op, args, result) => JSON.stringify([op, args, result]),
  } as Partial<VMService> as VMService)
  ctx.provide('attachments', { saveImage: vi.fn() } as Partial<AttachmentStore> as AttachmentStore)
  await ctx.plugin(Tools, Tools.Config({
    autonomous, outputRetryLimit, repeatWindow: 12, repeatThreshold: 3, finalThreshold: 3, retryLimit: 2, retryDelayMs: 1,
  } as Tools.Config))
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  const agent = await ctx.agentLoop.create(brandString<SessionId>('vm-fixture'), { provider: 'mock', model: 'mock' })
  agent.session.append('agent-preset/selected', { agentPreset: autonomous ? 'autonomous' : 'standard' })
  const start = () =>{  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Complete this guest task.' }], source: { kind: 'user' } })) }
  return { ctx, agent, adapter, execute, states, modes, start }
}

it('standard mode returns and waits for the next human message', async () => {
  const { agent, adapter, start } = await harness(false, [textResponse('Done')])
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(1)
})

it('switches an existing conversation while idle without starting work or losing history', async () => {
  const { ctx, agent, adapter, modes, start } = await harness(false, [textResponse('First answer')])
  start(); await agent.whenIdle()
  const before = agent.session.snapshotEvents()
  expect(modes.select(agent, 'autonomous')).toEqual({ mode: 'autonomous', pending: null })
  expect(modes.autonomous(agent, false)).toBe(true)
  expect(adapter.requests).toHaveLength(1)
  expect(agent.session.snapshotEvents().slice(0, before.length)).toEqual(before)
  expect(ctx.sessionProjections.snapshot(agent.session).values.vmExecutionMode).toEqual({ mode: 'autonomous', pending: null })
  expect(modes.select(agent, 'standard')).toEqual({ mode: 'standard', pending: null })
  expect(modes.autonomous(agent, true)).toBe(false)
})

it('finishes the in-flight guest tool before applying standard mode and disables automatic continuation', async () => {
  const { ctx, agent, adapter, execute, modes, start } = await harness(true, [
    toolCallResponse('shell', 'vm_shell', { command: 'long-running-install' }),
    textResponse('Current operation finished; waiting for your next message.'),
  ])
  const entered = Promise.withResolvers<undefined>()
  const release = Promise.withResolvers<undefined>()
  onTestFinished(() => { release.resolve(undefined) })
  execute.mockImplementationOnce(async (_agent, _operation, _input, signal) => {
    entered.resolve(undefined)
    await release.promise
    expect(signal.aborted).toBe(false)
    return { code: 0, text: 'Installation completed once' }
  })
  start(); await entered.promise
  expect(modes.select(agent, 'standard')).toEqual({ mode: 'autonomous', pending: 'standard' })
  expect(modes.autonomous(agent, false)).toBe(true)
  expect(ctx.sessionProjections.snapshot(agent.session).values.vmExecutionMode?.pending).toBe('standard')
  release.resolve(undefined); await agent.whenIdle()
  expect(execute).toHaveBeenCalledOnce()
  expect(adapter.requests).toHaveLength(2)
  expect(modes.autonomous(agent, true)).toBe(false)
  const events = agent.session.snapshotEvents()
  const result = events.find(event => event.type === 'tool/result')
  const applied = events.find(event => event.type === 'veyrun/execution-mode' && event.data.mode === 'standard')
  expect(applied?.seq).toBeGreaterThan(result?.seq ?? -1)
  expect(JSON.stringify(adapter.requests[1]?.messages)).toContain('Standard mode is active.')
})

it('enables autonomous continuation at the end of the current standard response', async () => {
  const { agent, adapter, modes, start } = await harness(false, [
    () => { enable(); return textResponse('I will inspect the guest next.') },
    toolCallResponse('complete', 'vm_task', { action: 'complete', summary: 'Verified the requested outcome.' }),
    textResponse('Completed.'),
  ])
  const enable = () => { expect(modes.select(agent, 'autonomous')).toEqual({ mode: 'standard', pending: 'autonomous' }) }
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(3)
  expect(modes.autonomous(agent, false)).toBe(true)
  expect(JSON.stringify(adapter.requests[1]?.messages)).toContain('Autonomous mode is active.')
  expect(agent.session.snapshotEvents().filter(event => event.type === 'veyrun/execution-mode').map(event => event.data)).toMatchInlineSnapshot(`
    [
      {
        "mode": "standard",
        "pending": "autonomous",
      },
      {
        "mode": "autonomous",
        "pending": null,
      },
    ]
  `)
})

it('lets a second selection cancel a pending change and recovers the last committed policy', async () => {
  const { ctx, agent, modes, start } = await harness(false, [() => { toggle(); return textResponse('Done') }])
  const toggle = () => {
    modes.select(agent, 'autonomous')
    expect(modes.select(agent, 'standard')).toEqual({ mode: 'standard', pending: null })
  }
  start(); await agent.whenIdle()
  const checkpoint = ctx.sessionProjections.checkpoint(agent.session)
  const restored = ctx.sessionProjections.viewCheckpoint(checkpoint, ['vmExecutionMode'])
  expect(restored.vmExecutionMode).toEqual({ mode: 'standard', pending: null })
  expect(modes.autonomous(agent, true)).toBe(false)
})

it('autonomous mode persists continuation above a progress answer and finishes explicitly', async () => {
  const { agent, adapter, execute, states, start } = await harness(true, [
    textResponse('I will inspect the guest.'),
    toolCallResponse('shell', 'vm_shell', { command: 'id -u' }),
    toolCallResponse('complete', 'vm_task', { action: 'complete', summary: 'Verified root inside the VM.' }),
    textResponse('Verified root inside the VM.'),
  ])
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(4)
  expect(execute).toHaveBeenCalledOnce()
  expect(execute.mock.calls[0]?.[1]).toBe('shell')
  expect(states.get(agent.session.id)?.phase).toBe('completed')
  const transcript = agent.session.snapshotEvents().flatMap((event) => {
    if (event.type !== 'user/message' && event.type !== 'assistant/message') return []
    const message = event.type === 'user/message' ? event.data : event.data.message
    return [{ type: event.type, source: message.role === 'user' ? message.source.kind : 'assistant', text: message.content.filter(block => block.type === 'text').map(block => block.text).join('') }]
  })
  expect(transcript).toMatchSnapshot()
})

it('pauses models that repeatedly end without execution instead of looping forever', async () => {
  const { agent, adapter, states, start } = await harness(true, Array.from({ length: 5 }, () => textResponse('Working…')))
  start(); await agent.whenIdle()
  expect(adapter.requests.length).toBeLessThanOrEqual(4)
  expect(states.get(agent.session.id)?.phase).toBe('stalled')
})

it('waits for a login confirmation and resumes without discarding the task', async () => {
  const { ctx, agent, execute, states, start } = await harness(true, [
    toolCallResponse('login', 'vm_task', { action: 'wait_login', summary: 'Log in to the guest browser.' }),
    toolCallResponse('shell', 'vm_shell', { command: 'echo resumed' }),
    toolCallResponse('complete', 'vm_task', { action: 'complete', summary: 'Finished after login.' }),
    textResponse('Done'),
  ])
  let confirm: (() => void) | undefined
  ctx.on('user-questions/request', async (request) => {
    await new Promise<void>((resolve) => { confirm = resolve; request.signal?.addEventListener('abort', () =>{  resolve() }, { once: true }) })
    return { answers: [{ id: 'login', selected: ['已完成登录，继续'] }] }
  })
  start()
  await vi.waitFor(() =>{  expect(confirm).toBeDefined() })
  expect(states.get(agent.session.id)?.phase).toBe('waiting')
  expect(execute).not.toHaveBeenCalled()
  confirm?.(); await agent.whenIdle()
  expect(execute).toHaveBeenCalledOnce()
  expect(states.get(agent.session.id)?.phase).toBe('completed')
})

it('stops guest mutations after repeated identical observations and resumes on human follow-up', async () => {
  const { agent, execute, states, start } = await harness(true, [
    ...Array.from({ length: 6 }, (_, n) => toolCallResponse(`repeat-${n}`, 'vm_shell', { command: 'same command' })),
    textResponse('Paused without progress'),
    toolCallResponse('resume', 'vm_shell', { command: 'new approach' }),
    toolCallResponse('done', 'vm_task', { action: 'complete', summary: 'Verified' }), textResponse('Done'),
  ])
  start(); await agent.whenIdle()
  expect(execute).toHaveBeenCalledTimes(4)
  expect(states.get(agent.session.id)?.phase).toBe('stalled')
  start(); await agent.whenIdle()
  expect(execute).toHaveBeenCalledTimes(5)
  expect(states.get(agent.session.id)?.phase).toBe('completed')
})

it('cancels a waiting login and remains stopped', async () => {
  const { ctx, agent, states, execute, start } = await harness(true, [
    toolCallResponse('login', 'vm_task', { action: 'wait_login', summary: 'Log in' }),
  ])
  ctx.on('user-questions/request', request => new Promise((resolve) => {
    request.signal?.addEventListener('abort', () =>{  resolve({ answers: [] }) }, { once: true })
  }))
  start()
  await vi.waitFor(() =>{  expect(states.get(agent.session.id)?.phase).toBe('waiting') })
  agent.cancel({ kind: 'user' }); await agent.whenIdle()
  expect(states.get(agent.session.id)?.phase).toBe('stopped')
  expect(execute).not.toHaveBeenCalled()
})


it('retries temporary model failures within one step and preserves completion', async () => {
  const fail = () => { throw LlmError.fromFailure({ code: 'NETWORK_ERROR', message: 'Network temporarily unavailable', status: 503 }) }
  const { agent, adapter, states, start } = await harness(true, [fail, fail,
    toolCallResponse('done', 'vm_task', { action: 'complete', summary: 'Verified' }), textResponse('Done'),
  ])
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(4)
  expect(states.get(agent.session.id)?.phase).toBe('completed')
})

it('surfaces exhausted retries instead of looping forever', async () => {
  const fail = () => { throw LlmError.fromFailure({ code: 'NETWORK_ERROR', message: 'Unavailable', status: 503 }) }
  const { agent, adapter, states, start } = await harness(true, [fail, fail, fail, fail])
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(3)
  expect(states.get(agent.session.id)?.phase).toBe('error')
})

it.each([false, true])('automatically continues a truncated reply in a new turn: autonomous=%s', async (autonomous) => {
  const script = autonomous
    ? [maxTokensResponse('partial answer'), toolCallResponse('done', 'vm_task', { action: 'complete', summary: 'Verified' }), textResponse('remaining answer')]
    : [maxTokensResponse('partial answer'), textResponse('remaining answer')]
  const expectedRequests = script.length
  const { agent, adapter, states, start } = await harness(autonomous, script)
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(expectedRequests)
  const events = agent.session.snapshotEvents()
  expect(events.filter(event => event.type === 'turn/end').map(event => event.data.reason)).toEqual([{ kind: 'max-tokens' }, { kind: 'completed' }])
  expect(events.flatMap(event => event.type === 'user/message' ? [event.data.source.kind] : [])).toEqual(['user', 'veyrun-autonomy'])
  expect(events.flatMap(event => event.type === 'assistant/message' ? event.data.message.content : [])).toMatchSnapshot()
  if (autonomous) expect(states.get(agent.session.id)?.phase).toBe('completed')
})

it.each(['partial answer', ''])('bounds repeated truncation and permits a new human request: %s', async (text) => {
  const { agent, adapter, states, execute, start } = await harness(true, [
    maxTokensResponse(text), maxTokensResponse(text), maxTokensResponse(text),
    toolCallResponse('done', 'vm_task', { action: 'complete', summary: 'Verified' }), textResponse('Done'),
  ])
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(3)
  expect(execute).not.toHaveBeenCalled()
  expect(states.get(agent.session.id)).toMatchObject({ phase: 'stalled', continuations: 0 })
  expect({ checkpoint: states.get(agent.session.id), messages: agent.session.snapshotEvents().flatMap(event => event.type === 'user/message' ? [event.data.source.kind] : []) }).toMatchSnapshot()
  start(); await agent.whenIdle()
  expect(states.get(agent.session.id)?.phase).toBe('completed')
  expect(adapter.requests).toHaveLength(5)
})

it('also bounds automatic continuations in standard mode', async () => {
  const { agent, adapter, start } = await harness(false, Array.from({ length: 4 }, () => maxTokensResponse('partial')))
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(3)
  expect(agent.session.snapshotEvents().filter(event => event.type === 'turn/end')).toHaveLength(3)
})

it('does not execute a truncated tool call before the model reissues it', async () => {
  const truncatedCall = toolCallResponse('partial', 'vm_shell', { command: 'id -u' })
  truncatedCall[truncatedCall.length - 1] = { type: 'finish', reason: { kind: 'max-tokens' } }
  const { agent, execute, start } = await harness(false, [truncatedCall,
    toolCallResponse('complete', 'vm_shell', { command: 'id -u' }), textResponse('Verified'),
  ])
  start(); await agent.whenIdle()
  expect(execute).toHaveBeenCalledOnce()
  expect(agent.session.snapshotEvents().filter(event => event.type === 'tool/call').map(event => event.data.callId)).toEqual(['complete'])
})

it('cancels queued automatic continuation when the user stops the task', async () => {
  const { ctx, agent, adapter, start } = await harness(false, [maxTokensResponse('partial'), textResponse('must not run')])
  ctx.on('agent/turn-stopping', () => { agent.cancel({ kind: 'user' }) })
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(1)
  expect(agent.session.snapshotEvents().filter(event => event.type === 'turn/end').at(-1)?.data.reason).toMatchObject({ kind: 'aborted' })
})

it('can disable automatic continuation through preset configuration', async () => {
  const { agent, adapter, start } = await harness(false, [maxTokensResponse('partial')], 0)
  start(); await agent.whenIdle()
  expect(adapter.requests).toHaveLength(1)
})
