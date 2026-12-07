/** Redacted subscription commands and settings writes for the Models page. */
import type { Context } from '@deepseek-ai/cordis'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SubscriptionStatus, SubscriptionTool } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelsOperations } from './operations.ts'

/** UI-owned operation state; authoritative configuration stays in the settings mirror. */
export interface SubscriptionPageState {
  status: Partial<Record<SubscriptionTool, SubscriptionStatus>>
  busy: Partial<Record<SubscriptionTool, boolean>>
  errors: Partial<Record<SubscriptionTool, string>>
  loginUrls: Partial<Record<SubscriptionTool, string>>
}

/** Commands and shared state for the subscription settings panel. */
export class SubscriptionPage {
  /** Shared readiness, authorization links and operation feedback. */
  readonly store = createSnapshotStore<SubscriptionPageState>({ status: {}, busy: {}, errors: {}, loginUrls: {} })
  private initialized = false

  constructor(private readonly ctx: Context, private readonly operations: ModelsOperations) {}

  /** Check tools once when this panel first opens, without polling on every render. */
  load(): void {
    if (this.initialized) return
    this.initialized = true
    for (const tool of ['codex', 'cursor'] as const) void this.refresh(tool, false)
  }

  /** Refresh readiness; a busy tool is not queried again.
   * @param tool - CLI to inspect.
   * @param force - request fresh status instead of cached status.
   * @returns after the result or visible error has been stored.
   */
  async refresh(tool: SubscriptionTool, force = true): Promise<void> {
    if (this.store.getSnapshot().busy[tool]) return
    this.start(tool)
    try {
      const response = await this.ctx.remote.subscriptionModels.status(tool, force)
      if (!response.ok) { this.fail(tool, response.error.message); return }
      this.store.update((state) => { state.status[tool] = response.value; Reflect.deleteProperty(state.loginUrls, tool) })
    } catch (error) { this.fail(tool, messageOf(error)) }
    finally { this.finish(tool) }
  }

  /** Start authorization from a user gesture with a link for blocked popups.
   * @param tool - CLI account to connect.
   * @returns after opening authorization or storing its visible error.
   */
  async login(tool: SubscriptionTool): Promise<void> {
    if (this.store.getSnapshot().busy[tool]) return
    this.start(tool)
    const popup = window.open('about:blank', '_blank')
    if (popup !== null) popup.opener = null
    try {
      const response = await this.ctx.remote.subscriptionModels.login(tool)
      if (!response.ok) { popup?.close(); this.fail(tool, response.error.message); return }
      if (response.value.url !== undefined) {
        const url = response.value.url
        this.store.update((state) => { state.loginUrls[tool] = url })
        if (popup !== null && !popup.closed) popup.location.replace(url)
        else window.open(url, '_blank', 'noopener,noreferrer')
      } else popup?.close()
    } catch (error) { popup?.close(); this.fail(tool, messageOf(error)) }
    finally { this.finish(tool) }
  }

  /** Store model preferences independently from installation and login.
   * @param tool - CLI whose preferences to save.
   * @param model - selected catalog identifier or auto.
   * @param effort - selected reasoning effort, empty for the CLI default.
   * @returns whether the settings write succeeded.
   */
  async save(tool: SubscriptionTool, model: string, effort: string): Promise<boolean> {
    if (this.store.getSnapshot().busy[tool]) return false
    this.start(tool)
    try {
      const result = await this.operations.writeSettings('llm-subscription', [{ op: 'set', path: [tool], value: { model: model.trim() || 'auto', reasoningEffort: effort } }], undefined)
      if (result.kind !== 'written') { this.fail(tool, result.message); return false }
      return true
    } catch (error) { this.fail(tool, messageOf(error)); return false }
    finally { this.finish(tool) }
  }

  private start(tool: SubscriptionTool): void {
    this.store.update((state) => { state.busy[tool] = true; Reflect.deleteProperty(state.errors, tool) })
  }
  private finish(tool: SubscriptionTool): void { this.store.update((state) => { state.busy[tool] = false }) }
  private fail(tool: SubscriptionTool, message: string): void { this.store.update((state) => { state.errors[tool] = message }) }
}
function messageOf(error: unknown): string { return error instanceof Error ? error.message : String(error) }
