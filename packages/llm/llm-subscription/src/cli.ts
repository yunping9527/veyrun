/** Isolated, managed subscription CLI transport. No CLI tools execute outside DSH. */
import { constants } from 'node:fs'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import type { SubprocessRuntime } from '@deepseek-ai/dsh-subprocess'
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { SubscriptionLogin, SubscriptionModel, SubscriptionStatus, SubscriptionTool } from './types.ts'

/** Explicit deployment limits for CLI operations. */
export interface CliLimits {
  /** Deadline for CLI availability and model probes, in milliseconds. */
  probeTimeoutMs: number
  /** Deadline for one CLI inference request, in milliseconds. */
  requestTimeoutMs: number
  /** Deadline for a browser authorization attempt, in milliseconds. */
  loginTimeoutMs: number
  /** Lifetime of a completed readiness check, in milliseconds. */
  statusCacheMs: number
  /** Maximum captured output bytes from a CLI subprocess. */
  maxOutputBytes: number
  /** Delay before force-stopping a cancelled subprocess, in milliseconds. */
  graceMs: number
}

interface CommandOptions {
  signal?: AbortSignal | undefined
  timeoutMs: number
  input?: string
  env?: NodeJS.ProcessEnv
  onEvent?: (event: Record<string, unknown>, send: (entry: object) => void) => void
  onText?: (text: string) => void
  finish?: (event: Record<string, unknown>) => boolean
}
interface CommandResult { code: number | null; stdout: string; stderr: string }
interface Workspace {
  cwd: string
  run: (args: string[], options: CommandOptions) => Promise<CommandResult>
}

/** Validate objects received from CLI JSON.
 * @param value - decoded CLI value.
 * @returns an object, or undefined for a scalar, array or null.
 */
export function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>
  return undefined
}

/** Parse one bounded JSON line; progress lines in non-JSON CLI output are ignored. */
function eventOf(line: string): Record<string, unknown> | undefined {
  try { return record(JSON.parse(line)) }
  catch (error) { if (error instanceof SyntaxError) return undefined; throw error }
}

/** Resolve only installed executables; missing candidates are not command failures. */
async function executable(candidates: string[]): Promise<string | undefined> {
  for (const candidate of candidates) {
    try {
      const file = await realpath(candidate)
      await access(file, constants.X_OK)
      if ((await stat(file)).isFile()) return file
    } catch (error) {
      if (record(error)?.['code'] !== 'ENOENT' && record(error)?.['code'] !== 'EACCES') throw error
    }
  }
  return undefined
}

function failure(text: string): LlmError {
  if (/context.{0,30}(length|window|limit)|too many tokens/i.test(text)) return new LlmError('Subscription context limit exceeded.', 'CONTEXT_WINDOW_EXCEEDED')
  if (/quota|usage limit|rate limit|too many requests|429/i.test(text)) return new LlmError('Subscription usage limit reached. Try again later.', 'QUOTA')
  if (/not (?:logged|signed) in|unauthori[sz]ed|expired token|authentication required|401/i.test(text)) return new LlmError('Sign in to the subscription tool in Models settings.', 'AUTH')
  return new LlmError('The subscription CLI did not complete the request. Check its login, model and connection.', 'TRANSPORT')
}

/** Decode the CLI model catalog without inventing identifiers.
 * @param text - CLI catalog output.
 * @returns recognized model rows in catalog order.
 */
export function cursorModels(text: string): SubscriptionModel[] {
  const found = new Map<string, SubscriptionModel>()
  for (const line of text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').split(/\r?\n/)) {
    const match = /^([a-z0-9][a-z0-9_.-]{0,100})[ \t]+-[ \t]+([^\x00-\x1f]+)$/i.exec(line)
    if (match === null) continue
    const [, id, name] = match
    assert(id !== undefined && name !== undefined)
    found.set(id, { id, name: name.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').trim().slice(0, 120), efforts: [] })
  }
  return [...found.values()].slice(0, 1000)
}

/** Owns CLI discovery, cache, browser authorization and isolated inference. */
export class SubscriptionCli {
  private readonly cached = new Map<SubscriptionTool, { at: number; value: SubscriptionStatus }>()
  private readonly pending = new Map<SubscriptionTool, Promise<SubscriptionStatus>>()
  private readonly logins = new Map<SubscriptionTool, { controller: AbortController; ready: Promise<SubscriptionLogin> }>()
  private readonly lifetime = new AbortController()

  constructor(private readonly subprocess: SubprocessRuntime, private readonly dataDir: string, private readonly limits: CliLimits) {}

  /** Abort in-flight operations when the plugin unloads. */
  dispose(): void { this.lifetime.abort() }

  private async find(tool: SubscriptionTool): Promise<string | undefined> {
    const binary = tool === 'cursor' ? 'cursor-agent' : 'codex'
    const candidates = (process.env['PATH'] ?? '').split(':').filter(Boolean).map(dir => resolve(dir, binary))
    if (tool === 'codex') candidates.unshift('/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex', '/Applications/Codex.app/Contents/Resources/codex')
    candidates.push(join(homedir(), '.local/bin', binary), `/opt/homebrew/bin/${binary}`, `/usr/local/bin/${binary}`)
    return executable(candidates)
  }

  private async command(argv: string[], cwd: string, options: CommandOptions): Promise<CommandResult> {
    const deadline = AbortSignal.timeout(options.timeoutMs)
    const signals = [this.lifetime.signal, deadline]
    if (options.signal !== undefined) signals.push(options.signal)
    const signal = AbortSignal.any(signals)
    const child = this.subprocess.spawn({
      argv, cwd, env: options.env, signal, graceMs: this.limits.graceMs,
      stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
    })
    const output = child.stdout, errors = child.stderr
    assert(output !== undefined && errors !== undefined)
    const decoder = new StringDecoder('utf8')
    let stdout = '', stderr = '', carry = '', finished = false, outputBytes = 0
    const accept = (text: string): void => {
      outputBytes += Buffer.byteLength(text)
      if (outputBytes > this.limits.maxOutputBytes) throw new LlmError('Subscription CLI output exceeded its configured limit.', 'INVALID_RESPONSE')
      options.onText?.(text)
    }
    const send = (entry: object): void => { child.stdin?.write(`${JSON.stringify(entry)}\n`) }
    // Account/model RPCs are initialized over stdin; batch commands close after the prompt.
    if (options.input !== undefined) child.stdin?.end(options.input)
    else if (options.onEvent !== undefined) send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'veyrun', version: '0.1.0' } } })
    else child.stdin?.end()
    const outcome = child.done
    // Install a handler before draining stdout so early spawn failures are always observed.
    void outcome.catch(() => undefined)
    try {
      await Promise.all([(async () => { for await (const bytes of output) {
        const text = decoder.write(bytes as Buffer)
        accept(text)
        stdout += text
        carry += text
        const lines = carry.split('\n'); carry = lines.pop() ?? ''
        for (const line of lines) {
          const event = eventOf(line)
          if (event === undefined || finished) continue
          if (event['id'] === 1 && event['result'] !== undefined) send({ method: 'initialized' })
          options.onEvent?.(event, send)
          if (options.finish?.(event) === true) { finished = true; child.stdin?.end() }
        }
      } })(), (async () => {
        const stderrDecoder = new StringDecoder('utf8')
        for await (const bytes of errors) {
          const text = stderrDecoder.write(bytes as Buffer)
          accept(text); stderr += text
        }
        const tail = stderrDecoder.end()
        accept(tail); stderr += tail
      })()])
      const last = eventOf(carry + decoder.end())
      if (last !== undefined) options.onEvent?.(last, send)
      const result = await outcome
      signal.throwIfAborted()
      return { code: result.exitCode, stdout, stderr }
    } catch (error) {
      child.terminate()
      await outcome.catch(() => undefined)
      if (deadline.aborted && !this.lifetime.signal.aborted && options.signal?.aborted !== true) throw new LlmError('Subscription CLI timed out. Try again or increase its timeout.', 'TIMEOUT')
      throw error
    } finally {
      child.stdin?.destroy()
    }
  }

  private async workspace<T>(
    tool: SubscriptionTool,
    operation: (workspace: Workspace) => Promise<T>,
    isolated = true,
  ): Promise<T> {
    if (process.platform !== 'darwin') throw new LlmError('Subscription CLI isolation is currently supported on macOS.', 'UNSUPPORTED_OPTION')
    const bin = await this.find(tool)
    if (bin === undefined) throw new LlmError(`Install ${tool === 'codex' ? 'Codex CLI' : 'Cursor CLI'} before connecting this subscription.`, 'MISSING_CREDENTIAL')
    const cwd = await mkdtemp(join(await realpath(tmpdir()), 'veyrun-subscription-'))
    try {
      const privateDir = join(this.dataDir, 'codex')
      await mkdir(privateDir, { recursive: true, mode: 0o700 })
      let argv = [bin]
      let readTrees = [await realpath(privateDir)]
      let executables = [bin]
      const env: NodeJS.ProcessEnv = { HOME: homedir(), LANG: 'en_US.UTF-8', NO_COLOR: '1', TMPDIR: cwd }
      if (tool === 'codex') env['CODEX_HOME'] = privateDir
      if (tool === 'cursor' && isolated) {
        const bundle = dirname(bin), node = join(bundle, 'node'), entry = join(bundle, 'index.js')
        if (await executable([node]) === undefined) throw new LlmError('This Cursor CLI installation cannot run in the local subscription sandbox.', 'INVALID_CONFIG')
        await access(entry, constants.R_OK)
        argv = [node, '--use-system-ca', entry]
        executables = [node, '/usr/bin/security']
        readTrees = [bundle]
        Object.assign(env, { CURSOR_CONFIG_DIR: cwd, CURSOR_DATA_DIR: cwd, NODE_DISABLE_COMPILE_CACHE: '1', CI: '1' })
        await writeFile(join(cwd, 'cli-config.json'), JSON.stringify({ permissions: { allow: [], deny: ['Read(*)', 'Read(**)', 'Write(*)', 'Shell(*)'] } }), { mode: 0o600 })
        await writeFile(join(cwd, 'mcp.json'), '{"mcpServers":{}}', { mode: 0o600 })
      }
      if (isolated) {
        const literal = (file: string): string => `(literal ${JSON.stringify(file)})`
        const tree = (file: string): string => `(subpath ${JSON.stringify(file)})`
        const keychain = join(homedir(), 'Library/Keychains/login.keychain-db')
        const rules = `(version 1) (allow default)
(deny process-exec (with no-log)) (allow process-exec ${executables.map(literal).join(' ')})
(deny file-read-data ${[homedir(), '/Users', '/Volumes', '/private/tmp', '/private/var/folders'].map(tree).join(' ')} (with no-log))
(allow file-read-data ${executables.map(literal).join(' ')} ${literal(keychain)}
${[cwd, ...readTrees].map(tree).join(' ')})
(deny file-write* (with no-log))
(allow file-write* ${[cwd, ...tool === 'codex' ? [await realpath(privateDir)] : []].map(tree).join(' ')}
${literal('/dev/null')})`
        argv = ['/usr/bin/sandbox-exec', '-p', rules, ...argv]
      }
      return await operation({
        cwd,
        run: (args, options) => this.command([...argv, ...args], cwd, { ...options, env: { ...env, ...options.env } }),
      })
    } finally { await rm(cwd, { recursive: true, force: true }) }
  }

  private codexArgs(): string[] {
    return ['-c', 'cli_auth_credentials_store="file"', '-c', 'forced_login_method="chatgpt"', '-c', 'web_search="disabled"', '-c', 'mcp_servers={}', '-c', 'project_doc_max_bytes=0', '--disable', 'shell_tool', '--disable', 'hooks', '--disable', 'plugins', '--disable', 'apps', '--disable', 'browser_use', '--disable', 'browser_use_external']
  }

  /** Read readiness without exposing account details.
   * @param tool - CLI to inspect.
   * @param refresh - bypass the status cache.
   * @returns cached or refreshed readiness and catalog.
   */
  status(tool: SubscriptionTool, refresh = false): Promise<SubscriptionStatus> {
    const cached = this.cached.get(tool)
    if (!refresh && cached !== undefined && Date.now() - cached.at < this.limits.statusCacheMs) return Promise.resolve(cached.value)
    const pending = this.pending.get(tool)
    if (pending !== undefined) return pending
    const operation = this.inspect(tool).then((value) => {
      this.cached.set(tool, { at: Date.now(), value })
      return value
    }).finally(() => { this.pending.delete(tool) })
    this.pending.set(tool, operation)
    return operation
  }

  private async inspect(tool: SubscriptionTool): Promise<SubscriptionStatus> {
    const result: SubscriptionStatus = { tool, state: 'unavailable', models: [] }
    if (process.platform !== 'darwin') return { ...result, state: 'unsupported' }
    if (await this.find(tool) === undefined) return { ...result, state: 'missing' }
    try {
      return await this.workspace(tool, async ({ run }) => {
        const args = tool === 'codex' ? ['login', ...this.codexArgs(), 'status'] : ['status', '--format', 'json']
        const auth = await run(args, { timeoutMs: this.limits.probeTimeoutMs })
        const text = auth.stdout + auth.stderr
        let signedIn: boolean
        if (tool === 'codex') signedIn = auth.code === 0 && /logged in using chatgpt/i.test(text)
        else signedIn = eventOf(auth.stdout)?.['isAuthenticated'] === true
        if (!signedIn) {
          const known = /not logged in|API key/i.test(text) || eventOf(auth.stdout)?.['isAuthenticated'] === false
          return { ...result, state: known ? 'signed-out' : 'unavailable' }
        }
        let models: SubscriptionModel[] = []
        // A failed model listing never makes an authenticated auto route unusable.
        try { models = await this.models(tool) } catch (error) { if (this.lifetime.signal.aborted) throw error }
        return { ...result, state: 'ready', models }
      }, tool === 'codex')
    } catch (error) {
      if (this.lifetime.signal.aborted) throw error
      return result
    }
  }

  private async models(tool: SubscriptionTool): Promise<SubscriptionModel[]> {
    return this.workspace(tool, async ({ run }) => {
      if (tool === 'cursor') {
        const result = await run(['models'], { timeoutMs: this.limits.probeTimeoutMs })
        if (result.code !== 0) throw failure(result.stderr)
        return cursorModels(result.stdout)
      }
      let data: unknown
      await run([...this.codexArgs(), 'app-server', '--listen', 'stdio://'], {
        timeoutMs: this.limits.probeTimeoutMs,
        onEvent(event, send) {
          if (event['id'] === 1) send({ id: 2, method: 'model/list', params: { includeHidden: false, limit: 100 } })
          if (event['id'] === 2) data = record(event['result'])?.['data']
        }, finish: event => event['id'] === 2,
      })
      if (!Array.isArray(data)) throw new LlmError('Could not read the Codex model list.', 'DISCOVERY_FAILED')
      return data.flatMap((value: unknown) => {
        const item = record(value), id = item?.['model']
        if (item === undefined || typeof id !== 'string' || item['hidden'] === true) return []
        const rawEfforts = item['supportedReasoningEfforts']
        const efforts = Array.isArray(rawEfforts) ? rawEfforts.flatMap((v: unknown) => {
          const effort = record(v)?.['reasoningEffort']; return typeof effort === 'string' ? [effort] : []
        }) : []
        const name = typeof item['displayName'] === 'string' ? item['displayName'] : id
        const modalities = item['inputModalities']
        return [{ id, name, efforts, ...Array.isArray(modalities) ? { inputImage: modalities.includes('image') } : {} }]
      })
    }, tool === 'codex')
  }

  /** Begin official browser authorization; duplicate calls share one process.
   * @param tool - CLI account to connect.
   * @returns its authorization URL or completed readiness.
   */
  login(tool: SubscriptionTool): Promise<SubscriptionLogin> {
    const existing = this.logins.get(tool)
    if (existing !== undefined) return existing.ready
    const controller = new AbortController()
    const start = Promise.withResolvers<SubscriptionLogin>()
    const startup = setTimeout(() => { controller.abort(); start.reject(new LlmError('Could not open subscription sign-in. Try again.', 'AUTH')) }, this.limits.probeTimeoutMs)
    const publish = (raw: string): void => {
      let url: URL
      try { url = new URL(raw) } catch (error) { if (error instanceof TypeError) return; throw error }
      const origin = tool === 'codex' ? 'https://auth.openai.com' : 'https://cursor.com'
      const pathname = tool === 'codex' ? '/oauth/authorize' : '/loginDeepControl'
      if (url.origin !== origin || url.pathname !== pathname || url.username || url.password) return
      clearTimeout(startup); start.resolve({ state: 'pending', url: url.href })
    }
    this.logins.set(tool, { controller, ready: start.promise })
    void this.workspace(tool, async ({ run }) => {
      const login = { success: false }
      let carry = ''
      if (tool === 'cursor') {
        const result = await run(['login'], { signal: controller.signal, timeoutMs: this.limits.loginTimeoutMs, env: { NO_OPEN_BROWSER: '1' }, onText(text) {
          carry = (carry + text).slice(-16_384)
          for (const url of carry.match(/https:\/\/[^\s\u001b]+/g) ?? []) publish(url)
        } })
        login.success = result.code === 0
      } else {
        const result = await run([...this.codexArgs(), 'app-server', '--listen', 'stdio://'], {
          signal: controller.signal, timeoutMs: this.limits.loginTimeoutMs,
          onEvent(event, send) {
            if (event['id'] === 1) send({ id: 2, method: 'account/login/start', params: { type: 'chatgpt' } })
            const response = record(event['result'])
            if (event['id'] === 2 && typeof response?.['authUrl'] === 'string') publish(response['authUrl'])
            if (event['method'] === 'account/login/completed') login.success = record(event['params'])?.['success'] === true
          }, finish: event => event['method'] === 'account/login/completed',
        })
        login.success = login.success && result.code === 0
      }
      if (!login.success) throw new LlmError('Subscription sign-in did not complete. Try again.', 'AUTH')
      this.cached.delete(tool)
      start.resolve({ state: 'ready' })
    }, tool === 'codex').catch((error: unknown) => { start.reject(error) }).finally(() => {
      clearTimeout(startup); this.logins.delete(tool)
    })
    return start.promise
  }

  /** Cancel authorization without deleting an existing credential.
   * @param tool - CLI authorization process to cancel.
   */
  cancelLogin(tool: SubscriptionTool): void { this.logins.get(tool)?.controller.abort() }

  /** Run inference and reject attempts to execute CLI-owned tools.
   * @param tool - connected CLI.
   * @param model - model identifier or auto.
   * @param effort - optional CLI-supported reasoning effort.
   * @param prompt - serialized DSH request.
   * @param images - image inputs written only to the temporary workspace.
   * @param signal - caller cancellation.
   * @param progress - public reasoning summaries emitted by the CLI.
   * @returns the completed response text.
   */
  async complete(
    tool: SubscriptionTool,
    model: string,
    effort: string | undefined,
    prompt: string,
    images: readonly { bytes: Uint8Array; mediaType: string }[],
    signal: AbortSignal | undefined,
    progress: (text: string) => void,
  ): Promise<string> {
    return this.workspace(tool, async ({ cwd, run }) => {
      const imageArgs: string[] = []
      for (const [index, image] of images.entries()) {
        const extensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
        const extension = extensions[image.mediaType]
        if (extension === undefined) throw new LlmError('The subscription CLI cannot read this image format.', 'UNSUPPORTED_OPTION')
        const file = join(cwd, `image-${index}.${extension}`)
        await writeFile(file, image.bytes, { mode: 0o600 }); imageArgs.push('--image', file)
      }
      let output = '', terminalError: unknown
      const onEvent = (event: Record<string, unknown>): void => {
        const item = record(event['item'])
        if (tool === 'codex') {
          if (event['type'] === 'turn.failed') terminalError = event['error']
          if (item?.['type'] === 'reasoning' && event['type'] === 'item.completed' && typeof item['text'] === 'string') progress(item['text'])
          if (event['type'] === 'item.completed' && item?.['type'] === 'agent_message' && typeof item['text'] === 'string') output = item['text']
          if (item !== undefined && ['command_execution', 'mcp_tool_call', 'web_search', 'file_change'].includes(String(item['type']))) throw new LlmError('The CLI attempted to run its own tool. Only DSH tools may execute.', 'UNSUPPORTED_OPTION')
        } else {
          const message = record(event['message']), content = message?.['content']
          if (event['type'] === 'tool_call' || Array.isArray(content) && content.some((v: unknown) => record(v)?.['type'] === 'tool_use')) throw new LlmError('Cursor attempted to run its own tool. Only DSH tools may execute.', 'UNSUPPORTED_OPTION')
          if (event['type'] === 'result') {
            if (event['is_error'] === true || event['subtype'] !== 'success') terminalError = event
            else if (typeof event['result'] === 'string') output = event['result']
          }
        }
      }
      const args = tool === 'codex'
        ? ['-a', 'never', ...this.codexArgs(), ...effort === undefined ? [] : ['-c', `model_reasoning_effort=${JSON.stringify(effort)}`], 'exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--json', ...imageArgs, ...model === 'auto' ? [] : ['--model', model], '--', '-']
        : ['--print', '--mode', 'ask', '--output-format', 'stream-json', '--model', model, '--workspace', cwd, '--trust', ...imageArgs]
      const result = await run(args, { input: prompt, signal, timeoutMs: this.limits.requestTimeoutMs, onEvent })
      if (terminalError !== undefined) throw failure(JSON.stringify(terminalError))
      if (result.code !== 0 || !output.trim()) throw failure(result.stderr + result.stdout)
      return output
    })
  }
}
