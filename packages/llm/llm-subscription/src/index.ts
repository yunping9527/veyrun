/** Local Codex/Cursor subscription providers and their redacted model-settings operations. */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from 'zod'
import { SubscriptionAdapter } from './adapter.ts'
import { SubscriptionCli, type CliLimits } from './cli.ts'
import type { SubscriptionLogin, SubscriptionPreferences, SubscriptionStatus, SubscriptionTool } from './types.ts'
export type * from './types.ts'

/** Deployment limits and live model preferences. */
export interface Config extends CliLimits {
  /** Adapter-declared combined context budget for CLI routes; not discovered model capacity. */
  contextWindow?: number
  /** Live model and reasoning preferences for the Codex CLI. */
  codex: Volatile<SubscriptionPreferences>
  /** Live model and reasoning preferences for the Cursor CLI. */
  cursor: Volatile<SubscriptionPreferences>
}
const preferences = () => z.object({ model: z.string().default('auto'), reasoningEffort: z.string().default('') }).default({ model: 'auto', reasoningEffort: '' }).volatile()
/** Model preferences can be saved before login; operation limits are deployment settings. */
export const Config: z<Config> = z.object({
  codex: preferences(), cursor: preferences(),
  contextWindow: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER),
  probeTimeoutMs: z.number().step(1).min(1).max(600_000).default(15_000),
  requestTimeoutMs: z.number().step(1).min(1).max(3_600_000).default(300_000),
  loginTimeoutMs: z.number().step(1).min(1).max(3_600_000).default(300_000),
  statusCacheMs: z.number().step(1).min(1).max(3_600_000).default(60_000),
  maxOutputBytes: z.number().step(1).min(1).default(4_000_000),
  graceMs: z.number().step(1).min(1).max(60_000).default(1000),
})

declare module '@deepseek-ai/cordis' { interface Context { subscriptionModels: SubscriptionService } }

/** Trusted local settings operations; responses exclude tokens, emails and executable paths. */
export class SubscriptionService extends TypertRemoteService {
  constructor(ctx: Context, private readonly cli: SubscriptionCli) { super(ctx, 'subscriptionModels') }

  /** Inspect an installed tool without exposing account information.
   * @param tool - installed tool to inspect.
   * @param refresh - bypass cached status.
   * @returns redacted readiness and model list.
   */
  @Remote
  async status(tool: SubscriptionTool, refresh: boolean): Promise<SubscriptionStatus> {
    const result = await this.cli.status(tool, refresh)
    if (refresh) this.ctx.emit('llm/models-updated', `subscription-${tool}`)
    return result
  }

  /** Start official browser authorization.
   * @param tool - subscription to connect.
   * @returns its authorization page, never credentials.
   */
  @Remote
  login(tool: SubscriptionTool): Promise<SubscriptionLogin> { return this.cli.login(tool) }

  /** Cancel a running authorization.
   * @param tool - CLI whose authorization to cancel.
   */
  @Remote
  cancelLogin(tool: SubscriptionTool): void { this.cli.cancelLogin(tool) }
}

/** Provider plugin name. */
export const name = 'llm-subscription'
/** Required model, attachment and managed subprocess providers. */
export const inject = ['llm', 'subprocess', 'attachments']
/** Register subscription routes and let DSH own model calls, sessions and tools.
 * @param ctx - owning plugin context.
 * @param config - validated limits and live model preferences.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
  const cli = new SubscriptionCli(ctx.subprocess, dshHomePath('subscriptions'), config)
  ctx.effect(() => () => { cli.dispose() }, 'subscriptions: cancel owned processes')
  new SubscriptionService(ctx, cli)
  const adapter = new SubscriptionAdapter(cli, tool => config[tool].get(), ctx.attachments, config.contextWindow)
  ctx.llm.registerAdapter(['subscription-codex', 'subscription-cursor'], adapter)
  // Preferences use their own page; no API credential editor should claim these routes.
  ctx.on('loader/volatile-update', () => {
    for (const tool of ['codex', 'cursor'] as const) ctx.emit('llm/models-updated', `subscription-${tool}`)
  })
}
