/** Guest-only tools and autonomous continuation through DSH lifecycle hooks. */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { AttachmentId } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock, ContextFormed } from '@deepseek-ai/dsh-llm'
import { createUserMessage, LlmError } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-user-questions'
import type {} from './index.ts'
import { initialState, observedProgress } from './autonomy.ts'
import { VMSupervisor } from './supervisor.ts'
import { VMGoals } from './goal.ts'
import type { SupervisorConfig, SupervisionTrigger } from './supervisor.ts'

declare module '@deepseek-ai/dsh-llm' { interface MessageSourceMap { 'veyrun-autonomy': { kind: 'veyrun-autonomy' } & ContextFormed } }
/** Mode and repeated-observation limits; no total task lifetime or step budget. */
export interface Config extends SupervisorConfig {
  autonomous: boolean
  repeatWindow: number
  repeatThreshold: number
  finalThreshold: number
  /** Extra request retries after the LLM layer's own bounded retries. */
  retryLimit: number
  retryDelayMs: number
  /** Automatic continuation requests allowed per human message after truncated output. */
  outputRetryLimit: number
  /** Consecutive distinct rounds required to stop for the same technical blocker. */
  supervisorBlockedTurns: number
}
/** Infer the action a caller meant from the operands it supplied.
 * @param operation - the tool operation being invoked.
 * @param input - the remaining arguments.
 * @returns the action name, or undefined when the operands are ambiguous.
 */
function inferAction(operation: string, input: Record<string, unknown>): string | undefined {
  const has = (key: string): boolean => input[key] !== undefined
  if (operation === 'input') {
    if (has('keys')) return 'keys'
    if (has('x') && has('y')) return 'click'
    if (has('fromX') && has('fromY')) return 'drag'
    if (has('direction')) return 'scroll'
    if (has('text')) return 'type'
    return undefined
  }
  if (operation === 'browser') {
    if (has('url')) return 'open'
    if (has('query')) return 'find'
    if (has('key')) return 'press'
    if (has('text')) return 'fill'
    if (has('role') || has('name') || has('index')) return 'click'
    return undefined
  }
  if (operation === 'desktop') {
    if (has('app')) return 'launch'
    if (has('text')) return 'fill'
    if (has('role') || has('name') || has('window')) return 'click'
    return undefined
  }
  return undefined
}

/** Resolve autonomous recovery policy from the preset. */
export const Config: z<Config> = z.object({
  autonomous: z.boolean().default(false), repeatWindow: z.number().step(1).min(2).default(12),
  repeatThreshold: z.number().step(1).min(2).default(8), finalThreshold: z.number().step(1).min(2).default(5),
  // dsh-llm-retry already retries TRANSPORT/TIMEOUT/SERVER/RATE_LIMIT five times;
  // a second full budget multiplies the wait, so this layer adds one attempt.
  retryLimit: z.number().step(1).min(0).default(1), retryDelayMs: z.number().step(1).min(1).default(3000),
  outputRetryLimit: z.number().step(1).min(0).default(2),
  supervisorProvider: z.string().default(''), supervisorModel: z.string().default(''),
  supervisorTimeoutMs: z.number().step(1).min(1).default(120000),
  supervisorRetryLimit: z.number().step(1).min(0).default(2),
  supervisorBlockedTurns: z.number().step(1).min(3).default(3),
  supervisorRecoveryLimit: z.number().step(1).min(1).default(4),
  supervisorReviewInterval: z.number().step(1).min(1).default(12),
  supervisorInputChars: z.number().step(1).min(8000).default(48000),
  supervisorOutputChars: z.number().step(1).min(1000).default(16000),
  supervisorMaxImages: z.number().step(1).min(0).default(2),
})
/** Loader identity. */
export const name = 'veyrun-guest-tools'
/** All execution is routed by the managed VM service. */
export const inject = ['veyrunVM', 'tools', 'userQuestions', 'attachments', 'llm', 'goals', 'agents', 'sessionProjections', 'systemPrompt']
const notice = (text: string, summary = 'Autonomous task') => createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'veyrun-autonomy', form: 'notice', summary } })
const output = {
  schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string', required: true }, code: { type: 'integer', required: true }, image: { type: 'object', additionalProperties: false, properties: {
    attachmentId: { type: 'string', required: true }, mediaType: { type: 'string', enum: ['image/jpeg'], required: true }, bytes: { type: 'integer', required: true }, width: { type: 'integer', required: true }, height: { type: 'integer', required: true }, name: { type: 'string' },
  } } } },
  render: (_args: unknown, value: { text: string; code: number; image?: { attachmentId: string; mediaType: 'image/jpeg'; bytes: number; width: number; height: number; name?: string } }): ContentBlock[] => [
    { type: 'text', text: `Exit code: ${value.code}\n${value.text}` },
    ...value.image === undefined ? [] : [{ type: 'image' as const, attachment: { ...value.image, attachmentId: AttachmentId(value.image.attachmentId) } }],
  ],
} as const

/** Register root guest execution and the two task modes.
 * @param ctx - preset scope; hooks are removed with it.
 * @param config - recovery and loop detection settings.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const vm = ctx.veyrunVM
  const supervisor = new VMSupervisor(ctx, config)
  const reviews = new WeakMap<Agent, { trigger: SupervisionTrigger; claim: string }>()
  const autonomous = (agent: Agent): boolean => vm.autonomous(agent, config.autonomous)
  const goals = new VMGoals(ctx, agent => supervisor.enabled && autonomous(agent))
  await goals.initialize()
  const yieldRound = new WeakSet<Agent>()
  const applyMode = (agent: Agent) => {
    const changed = vm.applyExecutionMode(agent)
    if (supervisor.enabled && !autonomous(agent)) goals.pause(agent)
    if (changed === 'autonomous') {
      vm.checkpoint(agent, { ...initialState(), detail: vm.state(agent)?.detail ?? '' })
    } else if (changed === 'standard') {
      const state = vm.state(agent)
      goals.pause(agent)
      if (state !== null && state.phase !== 'completed') vm.checkpoint(agent, { ...state, phase: 'stopped' })
    }
    return changed
  }
  const requireAgent = (agent?: Agent): Agent => {
    if (agent === undefined) throw new ToolContextUnavailableError('A VM-bound session is required')
    vm.bound(agent); return agent
  }
  async function waitLogin(agent: Agent, summary: string, signal: AbortSignal): Promise<void> {
    const state = vm.state(agent) ?? initialState()
    vm.checkpoint(agent, { ...state, phase: 'waiting', detail: summary })
    await ctx.userQuestions.ask({ agent, signal, questions: [{ id: 'login', question: summary, options: [{ label: '已完成登录，继续', description: 'Continue after logging in inside the virtual machine.' }] }] })
    signal.throwIfAborted()
    vm.checkpoint(agent, { ...state, phase: 'running', detail: summary })
  }
  async function review(agent: Agent, trigger: SupervisionTrigger, signal: AbortSignal, claim = ''): Promise<string> {
    goals.sync(agent)
    const state = vm.state(agent) ?? initialState()
    const objective = ctx.goals.get(agent)
    try {
      const { verdict, recoveries } = await supervisor.review(agent, trigger, state, signal, claim)
      signal.throwIfAborted()
      applyMode(agent)
      if (!autonomous(agent)) return 'Standard mode is active. Autonomous supervision has ended.'
      const current = ctx.goals.get(agent)
      if (current?.id !== objective?.id || current?.revision !== objective?.revision
        || (current !== undefined && (current.phase !== 'active' || current.activation !== 'armed'))
        || [...agent.inbox.nextStep, ...agent.inbox.nextTurn].some(message => message.source.kind === 'user')) {
        return 'Human instructions changed while reviewing. Follow the latest human instructions before judging completion.'
      }
      const summary = `Supervisor: ${verdict.reason}\n${verdict.instruction}`
      const technical = verdict.decision === 'blocked' && verdict.blocker?.kind === 'technical'
      const unproductive = verdict.decision === 'continue' && recoveries > config.supervisorRecoveryLimit
      const audit = goals.state(agent).blocker
      const blocked = verdict.decision === 'blocked' && verdict.blocker?.kind === 'refusal'
        || (technical || unproductive) && (audit?.count ?? 0) >= config.supervisorBlockedTurns
      if (blocked) {
        vm.checkpoint(agent, { ...state, phase: 'stalled', detail: summary })
        if (current?.phase === 'active') ctx.goals.block(agent, current, {
          code: verdict.blocker?.kind === 'refusal' ? 'supervisor-refusal' : 'supervisor-blocked', message: verdict.reason,
        })
        const text = `${summary}\nThe task remains incomplete and execution is paused. A new human instruction can resume it.`
        agent.session.append('user/message', notice(text, verdict.reason), { surfaceOp: 'append' })
        return text
      }
      if (technical || unproductive) {
        const text = `${summary}\nBlocker audit ${audit?.count ?? 1}/${config.supervisorBlockedTurns}. The goal remains active. In the next round inspect this obstacle, verify alternatives and make concrete progress. Do not repeat failed actions or bypass a safety or authorization refusal.`
        vm.checkpoint(agent, { ...state, phase: 'running', noProgress: 0, failureStreak: 0, detail: text })
        yieldRound.add(agent)
        return text
      }
      if (verdict.decision === 'complete' && current?.phase === 'active') ctx.goals.complete(agent, current)
      vm.checkpoint(agent, { ...state, phase: verdict.decision === 'complete' ? 'completed' : 'running', continuations: 0, noProgress: 0, failureStreak: 0, detail: summary })
      if (verdict.decision === 'wait_login') {
        await waitLogin(agent, verdict.instruction, signal)
        return `${summary}\nThe user finished account assistance. Inspect the guest and continue the task.`
      }
      return summary + (verdict.decision === 'complete' ? '\nCompletion independently verified. Report the verified outcome.' : '\nThe task is incomplete. Execute these next steps; do not stop at a progress reply.')
    } catch (error) {
      signal.throwIfAborted()
      const current = vm.state(agent) ?? state
      if (current.phase !== 'stalled') vm.checkpoint(agent, { ...current, phase: 'error', detail: error instanceof Error ? error.message : String(error) })
      throw error
    }
  }
  async function run(agent: Agent | undefined, operation: string, input: Record<string, unknown>, signal: AbortSignal) {
    const owner = requireAgent(agent)
    if (supervisor.enabled && autonomous(owner)) {
      goals.sync(owner)
      if (vm.state(owner)?.phase === 'completed') return { code: 1, text: 'The objective has been independently verified. Report the result and wait for new human instructions.' }
    }
    if (autonomous(owner) && reviews.get(owner)?.trigger === 'repeated-observations') return { code: 1, text: 'Repeated observations require independent supervision before more guest operations. Do not repeat the failed action.' }
    if (autonomous(owner) && vm.state(owner)?.phase === 'stalled') return { code: 1, text: supervisor.enabled ? 'Repeated observations require independent supervision before more guest operations. Do not repeat the failed action.' : 'Execution is paused because repeated actions produced no progress. Report the unfinished work and wait for a new human message.' }
    if (autonomous(owner) && supervisor.enabled && vm.state(owner)?.phase === 'error') return { code: 1, text: 'Task verification failed. Do not perform further guest operations or claim completion.' }
    let result
    try { result = await vm.execute(owner, operation, input, signal) }
    catch (error) {
      signal.throwIfAborted()
      result = { code: 1, text: error instanceof Error ? error.message : String(error) }
    }
    if (autonomous(owner)) {
      const state = vm.state(owner) ?? initialState()
      const next = observedProgress(
        { ...state, phase: 'running', continuations: 0 }, vm.signature(operation, input, result),
        config.repeatWindow, config.repeatThreshold, result.code !== 0,
      )
      vm.checkpoint(owner, next.phase === 'stalled' && supervisor.enabled
        ? { ...next, phase: 'running', detail: 'Repeated observations require independent supervision before continuation.' } : next)
      if (next.phase === 'stalled') {
        if (supervisor.enabled) reviews.set(owner, { trigger: 'repeated-observations', claim: '' })
        else owner.inject(notice(next.detail + ' Explain the unfinished work and wait for new instructions.'))
      }
    } else {
      // A standard conversation keeps the same brake, as one reminder instead of
      // a paused task: the caller stays free to continue, but has to change the
      // approach after repeated failures or identical outcomes.
      const state = vm.state(owner) ?? initialState()
      const next = observedProgress(
        state, vm.signature(operation, input, result), config.repeatWindow, config.repeatThreshold, result.code !== 0,
      )
      if (next.phase === 'stalled') {
        vm.checkpoint(owner, { ...next, phase: 'running', noProgress: 0, failureStreak: 0, recent: [] })
        owner.inject(notice(next.detail + ' Re-inspect the page, desktop or terminal before acting again, and change the approach.'))
      } else {
        vm.checkpoint(owner, next)
      }
    }
    if (result.image !== undefined) {
      const route = owner.model.current()
      const info = route === undefined ? undefined : await ctx.llm.resolveModelInfo(route.provider, route.model, signal)
      if (info?.inputModalities?.includes('image') !== false) {
        const image = await ctx.attachments.saveImage({ data: Buffer.from(result.image, 'base64'), mediaType: 'image/jpeg', name: 'vm-desktop.jpg' })
        return { code: result.code, text: result.text, image: { attachmentId: image.attachmentId, mediaType: 'image/jpeg' as const, bytes: image.bytes, width: image.width, height: image.height, ...(image.name === undefined ? {} : { name: image.name }) } }
      }
      return { code: result.code, text: result.text + '\nThis model does not accept images. Use browser structure, desktop accessibility or the root terminal instead.' }
    }
    return { code: result.code, text: result.text }
  }
  ctx.tools.register(defineTool({
    name: 'vm_shell', environment: 'independent',
    description: 'Run a root Bash command inside the selected Linux virtual machine. Read/write any guest file, install packages, manage services and applications. This is the complete guest filesystem, never the user’s host computer. For long-running commands use vm_terminal. Recover from errors by inspecting the guest and choosing another approach.',
    parameters: { command: { type: 'string', required: true, description: 'Bash command, executed as root in the guest. Use explicit absolute guest paths.' } }, output,
    execute: (args, exec) => run(exec.agent, 'shell', args, exec.signal),
  }))
  ctx.tools.register(defineTool({
    name: 'vm_computer', environment: 'independent',
    description: 'See and operate the selected VM. operation picks the surface: screenshot captures the foreground desktop, input sends real mouse and keyboard events, browser drives guest Chromium through structured page elements, and desktop drives graphical applications through accessibility controls. Read the returned structure before interacting, and reuse the observed frame from a screenshot so a stale click is rejected. Every operation affects the VM.',
    parameters: {
      // Not an enum: a caller that swaps this with `op` still carries a valid
      // intent, and execute() restores the pair before reporting a bad value.
      operation: { type: 'string', required: true, description: 'Surface to operate: screenshot, input, browser or desktop.' },
      op: { type: 'string', description: 'browser: open, inspect, click, fill, press, find, scroll or capture. desktop: apps, inspect, launch, click or fill.' },
      action: { type: 'string', description: 'For operation=input: click, type, keys, scroll or drag.' },
      url: { type: 'string', description: 'For browser open.' },
      role: { type: 'string', description: 'browser and desktop: accessible role of the target element, such as button, textbox or link.' },
      name: { type: 'string', description: 'browser and desktop: accessible name of the target element.' },
      index: { type: 'integer', description: 'browser and desktop: 1-based pick when several elements share the same name.' },
      text: { type: 'string', description: 'For browser or desktop fill, and for input type.' },
      key: { type: 'string', description: 'For browser press, such as Enter.' },
      keys: { type: 'string', description: 'For input keys, such as ctrl+l.' },
      query: { type: 'string', description: 'For browser find.' },
      direction: { type: 'string', description: 'For scrolling: down, up, left or right.' },
      pages: { type: 'integer', description: 'For browser scroll.' },
      ticks: { type: 'integer', description: 'For input scroll.' },
      x: { type: 'integer', description: 'For input click or drag: pointer column.' },
      y: { type: 'integer', description: 'For input click or drag: pointer row.' },
      fromX: { type: 'integer', description: 'For input drag: start column.' },
      fromY: { type: 'integer', description: 'For input drag: start row.' },
      toX: { type: 'integer', description: 'For input drag: end column.' },
      toY: { type: 'integer', description: 'For input drag: end row.' },
      observed: { type: 'string', description: 'For input click: the frame reported by the screenshot this click was decided from.' },
      window: { type: 'string', description: 'For desktop: title of the target window.' },
      app: { type: 'string', description: 'For desktop launch: application identifier from desktop apps.' },
    }, output,
    execute(args, exec) {
      const { operation: declared, ...rest } = args as Record<string, unknown> & { operation?: string }
      const input: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(rest)) if (value !== undefined) input[key] = value
      // Two levels (operation + op/action) confuse a caller that swaps them; the
      // swapped shape carries the same intent, so restore it before validating.
      const operations = ['screenshot', 'input', 'browser', 'desktop']
      let operation = declared as string
      if (!operations.includes(String(operation)) && operations.includes(String(input.op))) {
        const swapped = String(input.op)
        input.op = operation === undefined ? undefined : operation
        operation = swapped
        if (input.op === undefined) delete input.op
      }
      // `op` names the action inside browser and desktop, `action` inside input;
      // without it the guest never navigates and reports a misleading element
      // timeout instead.
      // Every value the guest looks up is required by the operation that uses it.
      // Leaving one out used to reach Playwright as an empty locator and surface
      // as "control unavailable", which reads like a missing page element.
      const actions: Record<string, readonly string[]> = {
        browser: ['open', 'inspect', 'click', 'fill', 'press', 'find', 'scroll', 'capture'],
        desktop: ['apps', 'inspect', 'launch', 'click', 'fill'],
        input: ['click', 'type', 'keys', 'scroll', 'drag'],
      }
      const required: Record<string, Record<string, readonly string[]>> = {
        browser: { open: ['url'], click: ['role'], fill: ['role', 'text'], press: ['role', 'key'], find: ['query'], scroll: ['direction'] },
        desktop: { launch: ['app'], click: ['role', 'name'], fill: ['role', 'name', 'text'] },
        input: { click: ['x', 'y'], type: ['text'], keys: ['keys'], scroll: ['direction'], drag: ['fromX', 'fromY', 'toX', 'toY'] },
      }
      if (!operations.includes(operation)) {
        throw new ToolArgsError([`operation must be one of: ${operations.join(', ')}`])
      }
      const allowed = actions[operation]
      if (allowed !== undefined) {
        const field = operation === 'input' ? 'action' : 'op'
        if (input[field] === undefined) {
          // Infer the intended action from the operands the caller supplied.
          const inferred = inferAction(operation, input)
          if (inferred === undefined) {
            throw new ToolArgsError([`${field} is required for operation=${operation}; pass exactly one of: ${allowed.join(', ')}`])
          }
          input[field] = inferred
        }
        const action = String(input[field])
        if (!allowed.includes(action)) {
          throw new ToolArgsError([`unsupported ${field} "${action}" for operation=${operation}; pass one of: ${allowed.join(', ')}`])
        }
        const missing = (required[operation]?.[action] ?? []).filter(parameter => input[parameter] === undefined)
        if (missing.length !== 0) {
          const hint = operation === 'browser' && missing.includes('role')
            ? ' Read role from the controls returned by op=inspect, such as textbox or button.'
            : ''
          throw new ToolArgsError([`operation=${operation} ${field}=${action} requires: ${missing.join(', ')}.${hint}`])
        }
      }
      return run(exec.agent, operation, input, exec.signal)
    },
  }))
  ctx.tools.register(defineTool({
    name: 'vm_terminal', environment: 'independent', description: 'Persistent root terminal inside the selected VM for installation, interactive commands and long-running processes. Start once, write commands, then read output; interrupt or close when appropriate. It is bound to this session.',
    parameters: { op: { type: 'string', enum: ['start', 'write', 'read', 'interrupt', 'close'], required: true }, text: { type: 'string', description: 'Text for write; include a newline to run a command.' }, waitMs: { type: 'integer', description: 'Wait duration in milliseconds, from 0 to 10000.' } }, output,
    execute: (args, exec) => {
      if (args.waitMs !== undefined && (args.waitMs < 0 || args.waitMs > 10000)) throw new ToolArgsError(['waitMs must be between 0 and 10000'])
      if (args.op === 'write' && (args.text === undefined || args.text.length === 0)) {
        throw new ToolArgsError(['op=write requires text; include a trailing newline to run the command'])
      }
      return run(exec.agent, 'terminal', args, exec.signal)
    },
  }))
  ctx.tools.register(defineTool({
    name: 'vm_task', environment: 'independent',
    description: 'Checkpoint task progress, finish a verified task, or wait for human account login. In autonomous mode keep executing until the requested outcome is verified, then call complete with the result and verification. Use progress after meaningful milestones. wait_login opens a human assistance prompt and waits for the user to confirm login; do not ask the user to perform ordinary technical work.',
    parameters: { action: { type: 'string', enum: ['progress', 'complete', 'wait_login'], required: true }, summary: { type: 'string', required: true, description: 'Progress, verified outcome, or which account/site needs login.' } }, output,
    async execute(args, exec) {
      const agent = requireAgent(exec.agent)
      if (supervisor.enabled && autonomous(agent)) goals.sync(agent)
      const state = vm.state(agent) ?? initialState()
      if (autonomous(agent) && supervisor.enabled && state.phase === 'completed') return { code: 0, text: state.detail }
      if (autonomous(agent) && reviews.get(agent)?.trigger === 'repeated-observations') return { code: 1, text: 'A review of repeated observations is pending. Do not claim completion.' }
      if (state.phase === 'stalled') return { code: 1, text: 'Execution is paused. Wait for a new human message before resuming this task.' }
      if (autonomous(agent) && supervisor.enabled && state.phase === 'error') return { code: 1, text: 'Task verification failed. Do not claim completion.' }
      if (args.action === 'wait_login') {
        if (autonomous(agent) && supervisor.enabled) {
          reviews.set(agent, { trigger: 'account-assistance', claim: args.summary })
          return { code: 0, text: 'Account assistance requested. The supervisor will check whether human login is necessary.' }
        }
        await waitLogin(agent, args.summary, exec.signal)
        return { code: 0, text: 'The user finished assistance. Inspect the current guest state and continue the task.' }
      }
      if (args.action === 'complete' && autonomous(agent) && supervisor.enabled) {
        if (state.phase === 'completed') return { code: 0, text: state.detail }
        reviews.set(agent, { trigger: 'completion', claim: args.summary })
        return { code: 0, text: 'Completion requested. The supervisor will verify the task against actual guest results before accepting it.' }
      }
      vm.checkpoint(agent, { ...state, phase: args.action === 'complete' ? 'completed' : 'running', detail: args.summary })
      return { code: 0, text: args.summary }
    },
  }))
  const outputRetries = new WeakMap<Agent, number>()
  ctx.on('agent/pre-step', async ({ agent, messages, signal, step }, next) => {
    vm.bound(agent)
    const changed = applyMode(agent)
    const humanTurn = messages.some(message => message.source.kind === 'user')
    if (autonomous(agent) && supervisor.enabled && (step === 1 || humanTurn || changed === 'autonomous')) {
      try {
        await supervisor.requireConfiguredRoute(signal)
      } catch (error: unknown) {
        if (error instanceof LlmError && error.code === 'VM_SUPERVISOR_CONFIG' && !signal.aborted) {
          const current = ctx.goals.get(agent)
          if (current?.phase === 'active' && current.activation === 'armed' && messages.some(({ source }) =>
            source.kind === 'goal' && source.round > 0 && source.goalId === current.id && source.revision === current.revision)) {
            ctx.goals.block(agent, current, { code: 'vm-supervisor-config', message: error.message })
          }
        }
        throw error
      }
    }
    if (humanTurn) {
      outputRetries.delete(agent)
      reviews.delete(agent)
      yieldRound.delete(agent)
      if (autonomous(agent)) vm.checkpoint(agent, initialState())
      return await next()
    }
    if (!autonomous(agent) || !supervisor.enabled) { reviews.delete(agent); return await next() }
    goals.sync(agent)
    if (vm.state(agent)?.phase === 'running') goals.ensure(agent)
    const state = vm.state(agent)
    if (state?.phase === 'error') throw LlmError.fromFailure({ code: 'VM_SUPERVISION_FAILED', message: state.detail })
    if (state?.phase === 'stopped') return { kind: 'reject' }
    if (state?.phase === 'stalled' && !reviews.has(agent)) return { kind: 'reject' }
    const pending = reviews.get(agent) ?? (state !== null && state.noProgress >= config.repeatThreshold
      ? { trigger: 'repeated-observations' as const, claim: '' } : undefined)
    const periodic = state?.phase === 'running' && await supervisor.due(agent)
    if (pending === undefined && !periodic) return await next()
    reviews.delete(agent)
    const text = await review(agent, pending?.trigger ?? 'checkpoint', signal, pending?.claim)
    if (vm.state(agent)?.phase === 'stalled') return { kind: 'reject' }
    const decision = await next()
    return decision.kind === 'reject' ? decision : { ...decision, messages: [...decision.messages, notice(text, 'Task supervision')] }
  })
  ctx.on('agent/request', async ({ agent, signal }, next) => {
    signal.throwIfAborted()
    if (supervisor.enabled && autonomous(agent)) goals.sync(agent)
    return await next()
  })
  const truncated = new WeakMap<Agent, boolean>()
  ctx.on('agent/assistant-stream', ({ agent, frame }) => {
    if (frame.type === 'start') truncated.delete(agent)
    if (frame.type === 'chunk' && frame.chunk.type === 'finish') truncated.set(agent, frame.chunk.reason.kind === 'max-tokens')
  })
  ctx.on('agent/turn-stopping', async ({ agent, signal }) => {
    signal.throwIfAborted()
    applyMode(agent)
    if (!truncated.get(agent)) return
    const supervised = autonomous(agent) && supervisor.enabled
    const attempt = outputRetries.get(agent) ?? 0
    // A supervised autonomous task is driven by the goal round driver: its own
    // followup would race the pending round reservation and the driver answers
    // with a reject, which the loop reports as a blocked turn.
    if (!supervised && attempt < config.outputRetryLimit) {
      outputRetries.set(agent, attempt + 1)
      // A new turn preserves the truncated turn's outcome and re-enters normal compaction.
      agent.followup(notice('The previous response was cut off by the token limit. Continue the unfinished response or task from the logged partial output without repeating it. Do not repeat completed actions; inspect the guest if an action outcome is uncertain. A truncated tool call was not executed; issue a complete tool call if still needed.', 'Continue incomplete response'))
      return
    }
    if (!autonomous(agent)) return
    if (supervisor.enabled) {
      const text = await review(agent, 'response-ended', signal, 'The executor exhausted its output limit mid-response; the reply is truncated.')
      const resulting = vm.state(agent)
      // Leave the next round to the driver: inject while it owns the turn, append otherwise.
      if (resulting?.phase === 'completed' || resulting?.phase === 'stalled') agent.inject(notice(text, 'Task supervision'))
      else agent.session.append('user/message', notice(text, 'Task supervision'), { surfaceOp: 'append' })
      return
    }
    const state = vm.state(agent) ?? initialState()
    vm.checkpoint(agent, { ...state, phase: 'stalled', detail: 'The model repeatedly exhausted its output or context capacity after automatic continuation. Check the model context and output settings, then send a follow-up to resume.' })
  })
  ctx.on('agent/turn-stopping', async ({ agent, signal }) => {
    signal.throwIfAborted()
    if (truncated.get(agent) || !autonomous(agent)) return
    const state = vm.state(agent) ?? initialState()
    if (state.phase !== 'running') return
    if (yieldRound.delete(agent)) return
    if (supervisor.enabled) {
      const text = await review(agent, 'response-ended', signal)
      if (autonomous(agent) && vm.state(agent)?.phase === 'completed') agent.inject(notice(text, 'Task supervision'))
      else if (vm.state(agent)?.phase === 'stalled') agent.inject(notice(text, 'Task supervision'))
      else agent.session.append('user/message', notice(text, 'Task supervision'), { surfaceOp: 'append' })
      yieldRound.delete(agent)
      return
    }
    const continuations = state.continuations + 1
    if (continuations >= config.finalThreshold) {
      vm.checkpoint(agent, { ...state, phase: 'stalled', continuations, detail: 'The model repeatedly ended without executing or completing the task. Send a follow-up or change models to continue.' })
      agent.inject(notice('You have repeatedly ended without tool execution. Explain that the task is incomplete and execution is paused.'))
      return
    }
    vm.checkpoint(agent, { ...state, continuations })
    agent.inject(notice('This autonomous task is still active. Continue inspecting and executing toward the original request. A progress reply does not complete the task. Call vm_task complete only after verifying completion; call wait_login only for human account assistance.'))
  })
  const retries = new WeakMap<Agent, number>()
  ctx.on('goal/changed', ({ agent, change }) => {
    if (change.operation !== 'resume' || !autonomous(agent)) return
    const state = vm.state(agent)
    if (state === null || !['error', 'stalled', 'stopped'].includes(state.phase)) return
    reviews.delete(agent)
    yieldRound.delete(agent)
    outputRetries.delete(agent)
    retries.delete(agent)
    vm.checkpoint(agent, { ...initialState(), detail: state.detail })
  })
  const disposedTurns = new WeakSet<object>()
  ctx.on('session/event', (session, event) => {
    if (supervisor.enabled && event.type === 'veyrun/execution-mode' && event.data.mode === 'standard' && event.data.pending === null) {
      const owner = ctx.agents.get(session.id)
      if (owner !== undefined) {
        ctx.goals.disarm(owner)
        const state = vm.state(owner)
        if (owner.status === 'idle' && state?.phase === 'running') vm.checkpoint(owner, { ...state, phase: 'stopped' })
      }
    }
    if (event.type !== 'turn/end') return
    const agent = ctx.get('agents')?.get(session.id)
    if (agent !== undefined && event.data.reason.kind === 'aborted' && event.data.reason.reason.kind !== 'disposed') ctx.goals.disarm(agent)
    if (event.data.reason.kind === 'aborted' && event.data.reason.reason.kind === 'disposed') disposedTurns.add(session)
    else disposedTurns.delete(session)
  })
  ctx.on('agent/request-error', async (payload, next) => {
    const downstream = await next()
    if (downstream !== undefined) return downstream
    const { agent, failure, signal } = payload
    if (!autonomous(agent)) return undefined
    const retryable = failure.status === 429
      || (failure.status !== undefined && failure.status >= 500)
      || /TIMEOUT|NETWORK|CONNECTION|ECONN|FETCH|STREAM/u.test(failure.code)
    const attempt = retries.get(agent) ?? 0
    if (!retryable || attempt >= config.retryLimit) {
      const state = vm.state(agent) ?? initialState()
      vm.checkpoint(agent, { ...state, phase: 'error', detail: failure.message })
      return undefined
    }
    retries.set(agent, attempt + 1)
    const delay = Math.min(60000, failure.providerRetryAfterMs ?? config.retryDelayMs * 2 ** attempt)
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(signal.reason instanceof Error ? signal.reason : new Error('Request cancelled', { cause: signal.reason })) }
      const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, delay)
      signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort()
    })
    return { kind: 'retry' }
  })
  ctx.on('agent/pre-step', async ({ agent }, next) => { retries.delete(agent); return await next() })
  ctx.on('agent/created', ({ agent, source }) => {
    applyMode(agent)
    const state = vm.state(agent)
    if (!autonomous(agent)) return undefined
    if (source !== 'resume' || (state?.phase !== 'running' && state?.phase !== 'waiting')) return undefined
    if (supervisor.enabled) {
      const timer = setTimeout(() => {
        if (ctx.agents.get(agent.id) !== agent || !autonomous(agent)
          || (vm.state(agent)?.phase !== 'running' && vm.state(agent)?.phase !== 'waiting')) return
        try { goals.ensure(agent) } catch (error) {
          vm.checkpoint(agent, { ...state, phase: 'error', detail: error instanceof Error ? error.message : String(error) })
          ctx.logger.error('Could not restore the autonomous goal.', error)
        }
      }, 0)
      ctx.effect(() => () => { clearTimeout(timer) }, 'veyrun: resume interrupted goal')
      return undefined
    }
    const timer = setTimeout(() => { vm.checkpoint(agent, { ...state, phase: 'running' }); agent.followup(notice(`Resume the interrupted autonomous task from its logged history and saved checkpoint. Last checkpoint: ${state.detail}. ${state.phase === 'waiting' ? 'Account assistance was pending. Inspect the guest; use wait_login again if still needed.' : 'Inspect the guest before continuing; never repeat an operation whose outcome is unknown.'}`)) }, 0)
    ctx.effect(() => () => { clearTimeout(timer) }, 'veyrun: resume interrupted task')
    return undefined
  })
  ctx.on('agent/error', ({ agent, error }) => {
    if (!supervisor.enabled || !autonomous(agent)) return
    const state = vm.state(agent) ?? initialState()
    vm.checkpoint(agent, { ...state, phase: 'error', detail: error instanceof Error ? error.message : String(error) })
  })
  ctx.on('agent/status', ({ agent, status }) => {
    if (status !== 'idle') return
    applyMode(agent)
    const state = vm.state(agent)
    if (disposedTurns.has(agent.session)) return
    const goal = ctx.goals.get(agent)
    if (supervisor.enabled && autonomous(agent) && goal?.phase === 'active' && goal.activation === 'armed' && state?.phase === 'running') return
    if (state?.phase === 'running' || state?.phase === 'waiting') {
      goals.pause(agent)
      vm.checkpoint(agent, { ...state, phase: 'stopped' })
    }
  })
}
