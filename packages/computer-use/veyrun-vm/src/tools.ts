/** Guest-only tools and autonomous continuation through DSH lifecycle hooks. */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { AttachmentId } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock, ContextFormed } from '@deepseek-ai/dsh-llm'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-user-questions'
import type {} from './index.ts'
import { initialState, observedProgress } from './autonomy.ts'

declare module '@deepseek-ai/dsh-llm' { interface MessageSourceMap { 'veyrun-autonomy': { kind: 'veyrun-autonomy' } & ContextFormed } }
/** Mode and repeated-observation limits; no total task lifetime or step budget. */
export interface Config {
  autonomous: boolean
  repeatWindow: number
  repeatThreshold: number
  finalThreshold: number
  retryLimit: number
  retryDelayMs: number
  /** Automatic continuation requests allowed per human message after truncated output. */
  outputRetryLimit: number
}
/** Resolve autonomous recovery policy from the preset. */
export const Config: z<Config> = z.object({
  autonomous: z.boolean().default(false), repeatWindow: z.number().step(1).min(2).default(12),
  repeatThreshold: z.number().step(1).min(2).default(8), finalThreshold: z.number().step(1).min(2).default(5),
  retryLimit: z.number().step(1).min(0).default(5), retryDelayMs: z.number().step(1).min(1).default(3000),
  outputRetryLimit: z.number().step(1).min(0).default(2),
})
/** Loader identity. */
export const name = 'veyrun-guest-tools'
/** All execution is routed by the managed VM service. */
export const inject = ['veyrunVM', 'tools', 'userQuestions', 'attachments', 'llm']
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
export function apply(ctx: Context, config: Config): void {
  const vm = ctx.veyrunVM
  const requireAgent = (agent?: Agent): Agent => {
    if (agent === undefined) throw new ToolContextUnavailableError('A VM-bound session is required')
    vm.bound(agent); return agent
  }
  async function run(agent: Agent | undefined, operation: string, input: Record<string, unknown>, signal: AbortSignal) {
    const owner = requireAgent(agent)
    if (config.autonomous && vm.state(owner)?.phase === 'stalled') return { code: 1, text: 'Execution is paused because repeated actions produced no progress. Report the unfinished work and wait for a new human message.' }
    let result
    try { result = await vm.execute(owner, operation, input, signal) }
    catch (error) {
      signal.throwIfAborted()
      result = { code: 1, text: error instanceof Error ? error.message : String(error) }
    }
    if (config.autonomous) {
      const state = vm.state(owner) ?? initialState()
      const next = observedProgress(
        { ...state, continuations: 0 }, vm.signature(operation, input, result), config.repeatWindow, config.repeatThreshold,
      )
      vm.checkpoint(owner, next)
      if (next.phase === 'stalled') owner.inject(notice(next.detail + ' Explain the unfinished work and wait for new instructions.'))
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
    description: 'See and operate the selected VM. screenshot returns the current foreground desktop; input sends real mouse/keyboard events. browser controls guest Chromium through structured page elements; desktop provides accessibility controls for graphical applications. Screenshots are automatically sent to image-capable models. Use the observed state from a screenshot to reject stale clicks. All operations affect the VM.',
    parameters: {
      operation: { type: 'string', enum: ['screenshot', 'input', 'browser', 'desktop'], required: true },
      input: { type: 'string', required: true, description: 'JSON object. screenshot: {}. input: {action:"click",x,y,observed}, {action:"type",text}, {action:"keys",keys:"ctrl+l"}, {action:"scroll",direction:"down",ticks:3}, {action:"drag",fromX,fromY,toX,toY}. browser: {op:"open",url}, {op:"inspect"}, {op:"click",role:"button",name:"Save",index:0}, {op:"fill",role:"textbox",name:"Search",text}, {op:"press",role:"textbox",name:"Search",key:"Enter"}, {op:"find",query}, {op:"scroll",direction:"down",pages:1}. desktop: {op:"apps"}, {op:"inspect"}, {op:"launch",app:"application.desktop"}, {op:"click",window:"current title",role:"push button",name:"Save",index:0}, or {op:"fill",window,role,name,text}. Read the returned structure before interacting.' },
    }, output,
    execute(args, exec) {
      const parsed: unknown = JSON.parse(args.input)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new ToolArgsError(['input must be a JSON object'])
      return run(exec.agent, args.operation, parsed as Record<string, unknown>, exec.signal)
    },
  }))
  ctx.tools.register(defineTool({
    name: 'vm_terminal', environment: 'independent', description: 'Persistent root terminal inside the selected VM for installation, interactive commands and long-running processes. Start once, write commands, then read output; interrupt or close when appropriate. It is bound to this session.',
    parameters: { op: { type: 'string', enum: ['start', 'write', 'read', 'interrupt', 'close'], required: true }, text: { type: 'string', description: 'Text for write; include a newline to run a command.' }, waitMs: { type: 'integer', description: 'Wait duration in milliseconds, from 0 to 10000.' } }, output,
    execute: (args, exec) => {
      if (args.waitMs !== undefined && (args.waitMs < 0 || args.waitMs > 10000)) throw new ToolArgsError(['waitMs must be between 0 and 10000'])
      return run(exec.agent, 'terminal', args, exec.signal)
    },
  }))
  ctx.tools.register(defineTool({
    name: 'vm_task', environment: 'independent',
    description: 'Checkpoint task progress, finish a verified task, or wait for human account login. In autonomous mode keep executing until the requested outcome is verified, then call complete with the result and verification. Use progress after meaningful milestones. wait_login opens a human assistance prompt and waits for the user to confirm login; do not ask the user to perform ordinary technical work.',
    parameters: { action: { type: 'string', enum: ['progress', 'complete', 'wait_login'], required: true }, summary: { type: 'string', required: true, description: 'Progress, verified outcome, or which account/site needs login.' } }, output,
    async execute(args, exec) {
      const agent = requireAgent(exec.agent), state = vm.state(agent) ?? initialState()
      if (state.phase === 'stalled') return { code: 1, text: 'Execution is paused. Wait for a new human message before resuming this task.' }
      if (args.action === 'wait_login') {
        vm.checkpoint(agent, { ...state, phase: 'waiting', detail: args.summary })
        await ctx.userQuestions.ask({ agent, signal: exec.signal, questions: [{ id: 'login', question: args.summary, options: [{ label: '已完成登录，继续', description: 'Continue after logging in inside the virtual machine.' }] }] })
        exec.signal.throwIfAborted()
        vm.checkpoint(agent, { ...state, phase: 'running', detail: args.summary })
        return { code: 0, text: 'The user finished assistance. Inspect the current guest state and continue the task.' }
      }
      vm.checkpoint(agent, { ...state, phase: args.action === 'complete' ? 'completed' : 'running', detail: args.summary })
      return { code: 0, text: args.summary }
    },
  }))
  const outputRetries = new WeakMap<Agent, number>()
  ctx.on('agent/pre-step', async ({ agent, messages }, next) => {
    vm.bound(agent)
    if (messages.some(message => message.source.kind === 'user')) {
      outputRetries.delete(agent)
      if (config.autonomous) vm.checkpoint(agent, initialState())
    }
    return await next()
  })
  const truncated = new WeakMap<Agent, boolean>()
  ctx.on('agent/assistant-stream', ({ agent, frame }) => {
    if (frame.type === 'start') truncated.delete(agent)
    if (frame.type === 'chunk' && frame.chunk.type === 'finish') truncated.set(agent, frame.chunk.reason.kind === 'max-tokens')
  })
  ctx.on('agent/turn-stopping', ({ agent, signal }) => {
    signal.throwIfAborted()
    if (!truncated.get(agent)) return
    const attempt = outputRetries.get(agent) ?? 0
    if (attempt < config.outputRetryLimit) {
      outputRetries.set(agent, attempt + 1)
      // A new turn preserves the truncated turn's outcome and re-enters normal compaction.
      agent.followup(notice('The previous response was cut off by the token limit. Continue the unfinished response or task from the logged partial output without repeating it. Do not repeat completed actions; inspect the guest if an action outcome is uncertain. A truncated tool call was not executed; issue a complete tool call if still needed.', 'Continue incomplete response'))
      return
    }
    if (!config.autonomous) return
    const state = vm.state(agent) ?? initialState()
    vm.checkpoint(agent, { ...state, phase: 'stalled', detail: 'The model repeatedly exhausted its output or context capacity after automatic continuation. Check the model context and output settings, then send a follow-up to resume.' })
  })
  if (!config.autonomous) return
  ctx.on('agent/turn-stopping', ({ agent, signal }) => {
    signal.throwIfAborted()
    if (truncated.get(agent)) return
    const state = vm.state(agent) ?? initialState()
    if (state.phase !== 'running') return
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
  const disposedTurns = new WeakSet<object>()
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'turn/end') return
    if (event.data.reason.kind === 'aborted' && event.data.reason.reason.kind === 'disposed') disposedTurns.add(session)
    else disposedTurns.delete(session)
  })
  ctx.on('agent/request-error', async (payload, next) => {
    const downstream = await next()
    if (downstream !== undefined) return downstream
    const { agent, failure, signal } = payload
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
    const state = vm.state(agent)
    if (source !== 'resume' || (state?.phase !== 'running' && state?.phase !== 'waiting')) return undefined
    const timer = setTimeout(() => { vm.checkpoint(agent, { ...state, phase: 'running' }); agent.followup(notice(`Resume the interrupted autonomous task from its logged history and saved checkpoint. Last checkpoint: ${state.detail}. ${state.phase === 'waiting' ? 'Account assistance was pending. Inspect the guest; use wait_login again if still needed.' : 'Inspect the guest before continuing; never repeat an operation whose outcome is unknown.'}`)) }, 0)
    ctx.effect(() => () => { clearTimeout(timer) }, 'veyrun: resume interrupted task')
    return undefined
  })
  ctx.on('agent/status', ({ agent, status }) => {
    if (status !== 'idle') return
    const state = vm.state(agent)
    if (disposedTurns.has(agent.session)) return
    if (state?.phase === 'running' || state?.phase === 'waiting') vm.checkpoint(agent, { ...state, phase: 'stopped' })
  })
}
