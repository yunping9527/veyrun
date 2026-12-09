import { describe, expect, it } from 'vitest'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { cursorModels } from '../src/cli.ts'
import { preparePrompt, responseChunks } from '../src/prompt.ts'
import { Config } from '../src/index.ts'

const options = {
  provider: 'subscription-cursor', model: 'auto',
  messages: [createUserMessage({ content: [{ type: 'text' as const, text: 'List the files' }], source: { kind: 'user' as const } })],
  tools: [{ name: 'shell', description: 'Run a guest command', parameters: { type: 'object' } }],
}

describe('subscription request bridge', () => {
  it('keeps auto usable before any account is configured', () => {
    const config = Config({} as Config)
    expect(config.codex.get()).toEqual({ model: 'auto', reasoningEffort: '' })
    expect(config.cursor.get()).toEqual({ model: 'auto', reasoningEffort: '' })
  })

  it('passes the complete history and exact tools to CLI inference', async () => {
    const result = await preparePrompt(options, {} as AttachmentStore)
    const payload: unknown = JSON.parse(result.text.split('\n\n')[1]!)
    expect(payload).toMatchObject({ messages: [{ content: options.messages[0]!.content }], tools: options.tools })
    expect(result.images).toEqual([])
    expect(result.text).toContain('never invoke your own tools')
  })

  it('emits DSH tool-call blocks followed by one finish event', () => {
    const chunks = responseChunks('{"text":"Checking","tool_calls":[{"name":"shell","arguments":{"command":"pwd"}}]}', options)
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' } })
    const block = chunks.find(chunk => chunk.type === 'block-end' && chunk.block.type === 'tool-call')
    expect(block).toMatchObject({ type: 'block-end', block: { type: 'tool-call', name: 'shell', arguments: '{"command":"pwd"}' } })
    if (block?.type === 'block-end' && block.block.type === 'tool-call') expect(ToolCallId(block.block.id)).toBe(block.block.id)
  })

  it('projects checkpoint history with no tools and a dedicated summary instruction', async () => {
    const result = await preparePrompt({
      ...options, purpose: 'compaction', maxTokens: 4096,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'List the files' }] }],
    }, {} as AttachmentStore)
    expect(result.text).toMatchSnapshot()
    expect(result.images).toEqual([])
  })

  it('encodes the supervision verdict inside the subscription envelope without executable tools', async () => {
    const request = { ...options, purpose: 'vm-supervision',
      messages: [{ role: 'user' as const, content: [{ type: 'text' as const, text: 'List the files' }] }],
    }
    const prompt = await preparePrompt(request, {} as AttachmentStore)
    expect(prompt.text).toContain('Do not return the verdict directly at the outer level')
    expect(JSON.parse(prompt.text.split('\n\n')[1]!) as object).toMatchObject({ tools: [] })
    expect(prompt.text).toMatchSnapshot()
    expect(() => responseChunks('{"text":"","tool_calls":[{"name":"shell","arguments":{}}]}', request)).toThrow('cannot request tools')
  })

  it.each([
    '{"text":"","tool_calls":[{"name":"host_shell","arguments":{}}]}',
    '{"text":"","tool_calls":[{"name":"shell","arguments":"pwd"}]}',
    '{"text":"partial","tool_calls":[{"name":"shell","arguments":{}},{"name":"unknown","arguments":{}}]}',
    'plain response',
  ])('refuses malformed or undeclared tool requests before any event is emitted', (text) => {
    expect(() => responseChunks(text, options)).toThrow()
  })

  it('parses only real cursor catalog rows and removes terminal color codes', () => {
    expect(cursorModels('\u001b[32mauto - Auto\u001b[0m\nclaude-sonnet - Sonnet\nModels available: 2\n')).toEqual([
      { id: 'auto', name: 'Auto', efforts: [] }, { id: 'claude-sonnet', name: 'Sonnet', efforts: [] },
    ])
  })
})
