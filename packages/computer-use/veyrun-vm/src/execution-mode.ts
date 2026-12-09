/** Durable VM execution policy, applied without replacing the Agent or its tools. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ProjectionDefinition, ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { z } from 'zod'
import type { VMExecutionMode, VMExecutionState } from './types.ts'

const modeSchema = z.enum(['standard', 'autonomous'])
const stateSchema = z.object({ mode: modeSchema, pending: modeSchema.nullable() }).nullable()

/** Restore the latest policy without replaying tools, prompts or task scheduling. */
export const executionModeProjection = {
  key: 'vmExecutionMode', stateVersion: 1, stateSchema,
  init: header => header.agentPreset === 'standard' || header.agentPreset === 'autonomous'
    ? { mode: header.agentPreset, pending: null } : null,
  apply: (state, event) => {
    if (event.type === 'veyrun/execution-mode') return event.data
    if (event.type === 'agent-preset/selected') {
      const preset = event.data.agentPreset
      return preset === 'standard' || preset === 'autonomous' ? { mode: preset, pending: null } : null
    }
    return state
  },
  wire: { viewSchema: stateSchema, view: state => state },
} satisfies ProjectionDefinition<'vmExecutionMode', VMExecutionState | null>

/** Policy state belongs to the Session projection; this owner retains only its registration. */
export class VMExecutionModes {
  private handle!: ProjectionHandle<VMExecutionState | null>
  constructor(private readonly ctx: Context) {}

  /** Register recovery and model-visible instructions before exposing policy operations. */
  async initialize(): Promise<void> {
    this.handle = await this.ctx.sessionProjections.register(executionModeProjection)
    this.ctx.systemPrompt.section({
      name: 'veyrun:execution-mode',
      retirement: 'The virtual-machine execution policy is no longer available.',
      order: this.ctx.systemPrompt.getSectionOrder('PLAN_POLICY'),
      text: ({ agent }) => {
        if (agent === undefined) return ''
        const state = this.handle.stateOf(agent.session)
        if (state === null) return ''
        return (state.pending ?? state.mode) === 'autonomous'
          ? 'Autonomous mode is active. Keep working toward the user’s current objective without asking them to handle ordinary decisions or technical failures. Inspect failures, change approach and retry. Use vm_task progress for milestones. A progress reply does not finish the task. Use vm_task complete only after verifying completion; use wait_login only when human account login is necessary.'
          : 'Standard mode is active. Execute the current user request, verify the outcome and reply. After completing this request, wait for the next user message. Do not continue an earlier autonomous objective unless the user requests it. All virtual-machine tools and root access remain available.'
      },
    })
  }

  /** Read the effective policy, retaining the preset default for custom legacy compositions.
   * @param agent - Session owner.
   * @param autonomous - preset fallback when no policy has been recorded.
   * @returns whether automatic task continuation is enabled.
   */
  autonomous(agent: Agent, autonomous: boolean): boolean {
    const state = this.handle.stateOf(agent.session)
    return state === null ? autonomous : state.mode === 'autonomous'
  }

  /** Persist a selection; an active step keeps the policy it started with.
   * @param agent - Session owner.
   * @param mode - requested policy.
   * @returns committed and pending values after the write.
   */
  select(agent: Agent, mode: VMExecutionMode): VMExecutionState {
    modeSchema.parse(mode)
    const current = this.handle.stateOf(agent.session)
    if (current === null) throw new Error('This conversation does not support virtual-machine execution modes')
    const next: VMExecutionState = agent.status === 'idle'
      ? { mode, pending: null }
      : { mode: current.mode, pending: mode === current.mode ? null : mode }
    if (next.mode !== current.mode || next.pending !== current.pending) agent.session.append('veyrun/execution-mode', next)
    return next
  }

  /** Commit a queued selection at a model-step or settled-turn boundary.
   * @param agent - Session owner at the boundary.
   * @returns the newly applied mode, or null when unchanged.
   */
  apply(agent: Agent): VMExecutionMode | null {
    const current = this.handle.stateOf(agent.session)
    if (current?.pending === null || current === null) return null
    agent.session.append('veyrun/execution-mode', { mode: current.pending, pending: null })
    return current.pending
  }
}
