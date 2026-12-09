/** Local service discovery never starts inference and retains conservative metadata. */
import { afterEach, expect, it, vi } from 'vitest'
import { LocalModelDiscovery, localBaseURL } from '../src/discovery.ts'
import type { DiscoveryConfig } from '../src/discovery.ts'

function requestURL(url: Parameters<typeof fetch>[0]): string {
  return typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
}

const config: DiscoveryConfig = {
  endpoints: [{ name: 'Ollama', baseURL: 'http://127.0.0.1:11434/v1', kind: 'ollama' },
    { name: 'LM Studio', baseURL: 'http://127.0.0.1:1234/v1', kind: 'openai' }],
  probeTimeoutMs: 1000, cacheMs: 60_000, maxResponseBytes: 4000, maxModels: 64,
  defaultContextWindow: 4096, defaultMaxTokens: 2048, ollamaThinking: false,
}
const instances: LocalModelDiscovery[] = []
afterEach(() => { for (const instance of instances.splice(0)) instance.dispose(); vi.restoreAllMocks() })
function discover(request: typeof fetch, overrides: Partial<DiscoveryConfig> = {}) {
  const instance = new LocalModelDiscovery({ ...config, ...overrides }, request)
  instances.push(instance)
  return instance
}

it('uses configured Ollama context and vision capabilities without loading a model', async () => {
  const request = vi.fn<typeof fetch>(async (url) => {
    if (requestURL(url).endsWith('/api/tags')) return Response.json({ models: [{ name: 'vision:4b' }, { name: 'vision:4b' }] })
    if (requestURL(url).endsWith('/api/show')) return Response.json({
      parameters: 'temperature 0.6\nnum_ctx 32768\n', capabilities: ['vision', 'completion'],
      model_info: { 'qwen.context_length': 262144 },
    })
    throw new Error('No service')
  })
  const servers = await discover(request).scan('', false)
  expect(servers[0]).toMatchObject({ name: 'Ollama', state: 'ready', models: [{
    id: 'vision:4b', contextWindow: 32768, maxTokens: 2048, input: ['text', 'image'],
  }] })
  expect(servers[1]).toMatchObject({ state: 'unavailable', models: [] })
  expect(request).toHaveBeenCalledTimes(3)
  expect(request.mock.calls.every(([url]) => !requestURL(url).includes('/chat'))).toBe(true)
})

it('reads a manually selected OpenAI-compatible local endpoint', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: [{
    id: 'model-a', name: 'Model A', context_length: 8192, max_tokens: 9000, input_modalities: ['text', 'image'],
  }] }))
  const [server] = await discover(request).scan('http://localhost:1234/v1/', false)
  expect(server).toMatchObject({ baseURL: 'http://localhost:1234/v1', state: 'ready', models: [{
    id: 'model-a', name: 'Model A', contextWindow: 8192, maxTokens: 8192, input: ['text', 'image'],
  }] })
  expect(request.mock.calls[0]?.[0]).toBe('http://localhost:1234/v1/models')
})

it('uses fallback limits when optional metadata is absent and bounds model count', async () => {
  const request = vi.fn<typeof fetch>(async (url) => {
    if (requestURL(url).endsWith('/api/tags')) return Response.json({ models: [{ name: 'a' }, { name: 'b' }] })
    return new Response('Unavailable', { status: 503 })
  })
  const [server] = await discover(request, { maxModels: 1 }).scan('http://127.0.0.1:11434/v1', false)
  expect(server?.models).toEqual([{ id: 'a', name: 'a', contextWindow: 4096, maxTokens: 2048, input: ['text'] }])
})

it('coalesces pending probes and caches completed results until explicit refresh', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: [] }))
  const instance = discover(request)
  const a = instance.scan('http://localhost:1234/v1', false)
  const b = instance.scan('http://localhost:1234/v1', true)
  expect(a).toBe(b)
  expect((await a)[0]?.state).toBe('empty')
  await instance.scan('http://localhost:1234/v1/', false)
  expect(request).toHaveBeenCalledTimes(1)
  await instance.scan('http://localhost:1234/v1', true)
  expect(request).toHaveBeenCalledTimes(2)
})

it.each(['https://example.com/v1', 'file:///tmp/models', 'http://user:pass@localhost/v1', 'http://localhost/v1?key=x'])
('rejects nonlocal or credential-bearing discovery addresses: %s', (address) => {
  expect(() => localBaseURL(address)).toThrow()
})

it.each(['not json', JSON.stringify({ unexpected: [] }), 'x'.repeat(5000)])
('contains malformed or oversized model listings', async (body) => {
  const instance = discover(async () => new Response(body))
  expect((await instance.scan('http://localhost:1234/v1', false))[0]?.state).toBe('unavailable')
})

it('cancels pending discovery on disposal and refuses later scans', async () => {
  const request: typeof fetch = async (_url, init) => {
    const signal = init?.signal
    if (!signal) throw new Error('Missing cancellation signal')
    await new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => { reject(new Error('Aborted')) }, { once: true })
    })
    return Response.json({ data: [] })
  }
  const instance = discover(request)
  const pending = instance.scan('http://localhost:1234/v1', false)
  instance.dispose()
  await expect(pending).rejects.toThrow()
  expect(() => instance.scan('', false)).toThrow()
})

it('prepares a weight-sharing Ollama alias with verified context instead of advertising architectural capacity', async () => {
  const bodies: Record<string, unknown>[] = []
  const request = vi.fn<typeof fetch>(async (url, init) => {
    const address = requestURL(url)
    const body = init?.body === undefined ? {} : JSON.parse(typeof init.body === 'string' ? init.body : '') as Record<string, unknown>
    if (address.endsWith('/api/tags')) return Response.json({ models: [{ name: 'vision:4b' }, { name: 'veyrun/managed:latest' }] })
    if (address.endsWith('/api/create')) { bodies.push(body); return Response.json({ status: 'success' }) }
    return Response.json({ parameters: body['model'] === 'vision:4b' ? '' : 'num_ctx 16384\n',
      capabilities: ['vision'], model_info: { 'qwen.context_length': 262144 } })
  })
  const instance = discover(request)
  expect((await instance.scan('http://127.0.0.1:11434/v1', false))[0]?.models).toHaveLength(1)
  const model = await instance.prepare('http://127.0.0.1:11434/v1', 'vision:4b')
  expect(model).toMatchObject({ name: 'vision:4b', contextWindow: 16384, maxTokens: 8192, input: ['text', 'image'] })
  expect(bodies).toEqual([{ model: model.id, from: 'vision:4b', parameters: { num_ctx: 16384 }, stream: false }])
  expect(model.id).toMatch(/^veyrun\/[a-f\d]+:latest$/)
  expect(await instance.prepare('http://127.0.0.1:11434/v1', 'vision:4b')).toEqual(model)
})

it('refuses to persist unconfirmed Ollama capacities and unavailable model selections', async () => {
  const request = vi.fn<typeof fetch>(async url => requestURL(url).endsWith('/api/tags')
    ? Response.json({ models: [{ name: 'text:4b' }] }) : Response.json({ parameters: 'num_ctx 4096' }))
  const instance = discover(request)
  await expect(instance.prepare('http://127.0.0.1:11434/v1', 'text:4b')).rejects.toMatchObject({ code: 'INVALID_CONFIG' })
  const count = request.mock.calls.length
  await expect(instance.prepare('http://127.0.0.1:11434/v1', 'missing')).rejects.toMatchObject({ code: 'DISCOVERY_FAILED' })
  expect(request.mock.calls.slice(count).every(([url]) => !requestURL(url).endsWith('/api/create'))).toBe(true)
})

it('prepares other local services without creating or modifying their models', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: [{ id: 'model-a', context_length: 8192 }] }))
  const model = await discover(request).prepare('http://localhost:1234/v1', 'model-a')
  expect(model).toMatchObject({ id: 'model-a', contextWindow: 8192, maxTokens: 2048 })
  expect(request).toHaveBeenCalledOnce()
})

it.each([false, true])('detects an Ollama thinking toggle and uses configured default %s', async (enabled) => {
  const request: typeof fetch = async url => requestURL(url).endsWith('/api/tags')
    ? Response.json({ models: [{ name: 'toggle:4b' }] })
    : Response.json({ capabilities: ['completion', 'thinking'], template: '{% if enable_thinking %}<think>{% endif %}' })
  const [server] = await discover(request, { ollamaThinking: enabled }).scan('', false)
  expect(server?.models[0]?.thinking).toEqual({ enabled })
})

it('does not infer a thinking toggle from capability alone or from a non-Ollama listing', async () => {
  const request: typeof fetch = async (url) => {
    if (requestURL(url).endsWith('/api/tags')) return Response.json({ models: [{ name: 'levels:4b' }] })
    if (requestURL(url).endsWith('/api/show')) return Response.json({ capabilities: ['thinking'], template: 'named reasoning levels only' })
    return Response.json({ data: [{ id: 'custom', thinking: true }] })
  }
  const servers = await discover(request).scan('', false)
  expect(servers.flatMap(server => server.models).every(model => model.thinking === undefined)).toBe(true)
})
