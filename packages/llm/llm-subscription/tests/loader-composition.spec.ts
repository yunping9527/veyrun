import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import type { ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import LlmRuntime, { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import AgentRegistry from '@deepseek-ai/dsh-agent'
import BasicCompactionEngine from '@deepseek-ai/dsh-compaction-basic'
import { SessionId } from '@deepseek-ai/dsh-session'
import SessionStore from '@deepseek-ai/dsh-session-store'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import TokenMeter from '@deepseek-ai/dsh-token-meter'
import * as Subscription from '../src/index.ts'
import { SubscriptionCli } from '../src/cli.ts'

let ctx: Context | undefined
let directory: string | undefined
afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
  if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  directory = undefined
  vi.restoreAllMocks()
})

// External resources are dormant: the mocked CLI performs no process or image I/O.
const resources = {
  name: 'test-cli-resources',
  apply(ctx: Context) {
    class Processes extends Service { constructor(ctx: Context) { super(ctx, 'subprocess') } }
    class Attachments extends Service { constructor(ctx: Context) { super(ctx, 'attachments') } }
    new Processes(ctx)
    new Attachments(ctx)
  },
}

async function loadYaml(lines: readonly string[], extraModules: ReadonlyMap<string, unknown> = new Map()): Promise<Context> {
  directory = await mkdtemp(join(tmpdir(), 'dsh-subscription-composition-'))
  const file = join(directory, 'cordis.yml')
  await writeFile(file, [...lines, ''].join('\n'))
  ctx = new Context()
  ctx.baseUrl = pathToFileURL(directory).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-llm', LlmRuntime],
    ['test-cli-resources', resources],
    ['@deepseek-ai/dsh-llm-subscription', Subscription],
    ['@deepseek-ai/dsh-agent-loop', AgentLoop],
    ['@deepseek-ai/dsh-token-meter', TokenMeter],
    ['@deepseek-ai/dsh-compaction-basic', BasicCompactionEngine],
    ['@deepseek-ai/dsh-agent', AgentRegistry],
    ['@deepseek-ai/dsh-session-store', SessionStore],
    ['@deepseek-ai/dsh-session-data-persisted', PersistedSessionDataService],
    ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-tool-registry-native', NativeToolRegistry],
    ...extraModules,
  ])
  const sourceModules: ModuleLoaderV2 = {
    version: 'v2', loadCache: new Map(),
    import: (specifier) => {
      if (!modules.has(specifier)) throw new Error(`Unexpected module: ${specifier}`)
      return Promise.resolve(modules.get(specifier))
    },
    register(): never { throw new Error('Unexpected hook registration') },
    getOrCreateModuleJob(): never { throw new Error('Unexpected module job') },
    resolveSync(): never { throw new Error('Unexpected synchronous resolution') },
    load(): never { throw new Error('Unexpected module load') },
  }
  ctx.loader.internal = sourceModules
  await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(file).href } })
  await ctx.loader.await()
  return ctx
}

it('routes a checkpoint through the Loader-mounted subscription and removes its routes on disposal', async () => {
  const status = vi.spyOn(SubscriptionCli.prototype, 'status').mockResolvedValue({ tool: 'cursor', state: 'ready', models: [] })
  const complete = vi.spyOn(SubscriptionCli.prototype, 'complete').mockResolvedValue('{"text":"Goal: install a guest application. Download complete. Next: verify installation.","tool_calls":[]}')
  const loaded = await loadYaml([
    "- name: '@deepseek-ai/dsh-llm'",
    "- name: 'test-cli-resources'",
    "- name: '@deepseek-ai/dsh-llm-subscription'",
  ])
  const assembler = new BlockAssembler()
  for await (const chunk of loaded.llm.stream({
    provider: 'subscription-cursor', model: 'grok-4.7-high', purpose: 'compaction', maxTokens: 4096,
    messages: [createUserMessage({ content: [{ type: 'text', text: 'Download finished; installation verification remains.' }], source: { kind: 'user' } })],
  })) assembler.push(chunk)
  expect(status).toHaveBeenCalledWith('cursor')
  expect(complete.mock.calls[0]?.[1]).toBe('grok-4.7-high')
  expect({ blocks: assembler.blocks(), finish: assembler.finish }).toMatchSnapshot()
  const llm = loaded.llm
  await loaded.fiber.dispose()
  ctx = undefined
  expect(llm.listProviders()).toEqual([])
})

/** Only local inference is scripted; the real loop owns requests and compaction. */
class LocalExecutor extends LlmAdapter {
  readonly requests: GenerateOptions[] = []

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model, context: { contextWindow: 32_768 }, defaultMaxTokens: 1024 })
  }

  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    const text = 'Local executor resumed.'
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

it('compacts on a local-to-subscription switch and continues across Cursor, Codex and local routes', async () => {
  vi.spyOn(SubscriptionCli.prototype, 'status').mockImplementation(async tool => ({ tool, state: 'ready', models: [] }))
  const complete = vi.spyOn(SubscriptionCli.prototype, 'complete').mockImplementation(async (_tool, _model, _effort, prompt) => JSON.stringify({
    text: prompt.includes('CONTEXT CHECKPOINT COMPACTION') ? 'The guest application was inspected. Verify its version next.' : 'Subscription executor answered.',
    tool_calls: [],
  }))
  const local = new LocalExecutor()
  const executor = {
    name: 'test-local-executor',
    inject: ['llm'],
    apply(ctx: Context) {
      ctx.llm.registerAdapter(['local'], local)
    },
  }
  const loaded = await loadYaml([
    "- name: '@deepseek-ai/dsh-llm'",
    "- name: '@deepseek-ai/dsh-session-store'",
    "- name: '@deepseek-ai/dsh-session-data-persisted'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-registry-native'",
    "- name: '@deepseek-ai/dsh-agent'",
    "- name: 'test-local-executor'",
    "- name: 'test-cli-resources'",
    "- name: '@deepseek-ai/dsh-llm-subscription'",
    '  config:',
    '    contextWindow: 4096',
    "- name: '@deepseek-ai/dsh-token-meter'",
    "- name: '@deepseek-ai/dsh-compaction-basic'",
    '  config:',
    '    headroomTokens: 128',
    '    maxTokens: 256',
    '    retainTokens: 0',
    '    summarizationProvider: subscription-cursor',
    '    summarizationModel: auto',
    "- name: '@deepseek-ai/dsh-agent-loop'",
    '  config:',
    '    agents: []',
  ], new Map([['test-local-executor', executor]]))
  await expect(loaded.llm.resolveModelInfo('subscription-cursor', 'auto')).resolves.toMatchObject({ context: { contextWindow: 4096 } })
  const agent = await loaded.agentLoop.create(SessionId('subscription-model-switch'), { provider: 'local', model: 'qwen' })
  const prompt = async (text: string): Promise<void> => {
    agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    await agent.whenIdle()
    const end = agent.session.snapshotEvents().at(-1)
    expect(end?.type).toBe('turn/end')
    if (end?.type === 'turn/end') expect(end.data.reason).toEqual({ kind: 'completed' })
  }
  await prompt('Inspect the guest application.\n' + 'Guest application details. '.repeat(800))
  expect(local.requests[0]?.maxTokens).toBe(1024)
  expect(loaded.tokenMeter.measure(agent.session).totalTokens).toBeGreaterThan(4096)
  agent.model.select({ provider: 'subscription-cursor', model: 'auto' })
  await prompt('Verify the application version.')
  expect(complete).toHaveBeenCalledTimes(2)
  expect(complete.mock.calls[0]?.[3]).toContain('CONTEXT CHECKPOINT COMPACTION')
  expect(complete.mock.calls[1]?.[3]).toContain('Verify the application version.')
  expect(agent.session.requestHeader()?.config).toMatchObject({ provider: 'subscription-cursor', model: 'auto' })
  expect(agent.session.requestHeader()?.config.maxTokens).toBeUndefined()
  expect(agent.inbox.nextTurn).toEqual([])

  agent.model.select({ provider: 'subscription-codex', model: 'auto' })
  await prompt('Report the version check.')
  expect(complete.mock.calls.at(-1)?.slice(0, 2)).toEqual(['codex', 'auto'])
  agent.model.select({ provider: 'local', model: 'qwen' })
  await prompt('Continue locally.')
  expect(local.requests.at(-1)?.maxTokens).toBe(1024)
  const events = agent.session.snapshotEvents()
  expect({
    summaries: events.flatMap(event => event.type === 'compaction/summary' ? [{ provider: event.data.provider, model: event.data.model }] : []),
    routes: events.flatMap(event => event.type === 'request/header' ? [event.data.header.config] : []),
    answers: events.flatMap(event => event.type === 'assistant/message' && event.data.message.content.some(block => block.type === 'text' && block.text === 'Subscription executor answered.') ? ['Subscription executor answered.'] : []),
  }).toMatchSnapshot()
})
