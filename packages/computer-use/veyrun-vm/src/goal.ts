/** Persistent VM objectives reuse the Session goal domain and its round driver. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-goal'
import type { ProjectionDefinition, ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { z } from 'zod'
import type {} from './supervisor.ts'

const auditSchema = z.object({
  turn: z.number().int(),
  human: z.string(), humanSeq: z.number().int(), appliedHumanSeq: z.number().int(),
  phase: z.enum(['active', 'paused', 'blocked', 'complete']).nullable(),
  blocker: z.object({ key: z.string(), turn: z.number().int(), count: z.number().int().positive() }).nullable(),
})
/** Current human request and consecutive distinct-turn technical blocker audit. */
export type VMGoalAudit = z.infer<typeof auditSchema>

/** Replay only committed evidence; neither tools nor continuation run during recovery. */
export const vmGoalAuditProjection = {
  key: 'vmGoalAudit', stateVersion: 1, stateSchema: auditSchema,
  init: (): VMGoalAudit => ({ turn: -1, human: '', humanSeq: -1, appliedHumanSeq: -1, phase: null, blocker: null }),
  apply: (state: VMGoalAudit, event: SessionEvent): VMGoalAudit => {
    if (event.type === 'turn/start') return { ...state, turn: event.seq,
      blocker: state.blocker?.turn === state.turn ? state.blocker : null }
    if (event.type === 'user/message' && event.data.source.kind === 'user') {
      const instruction = event.data.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n').trim()
        || `Complete the human instruction and attachments at session event ${event.seq}.`
      return { ...state, blocker: null, humanSeq: event.seq,
        human: state.humanSeq > state.appliedHumanSeq ? `${state.human}\n\nHuman follow-up:\n${instruction}` : instruction }
    }
    if (event.type === 'goal/change') {
      const phase = event.data.operation === 'clear' ? null : event.data.goal.phase
      if (event.data.operation === 'create' || event.data.operation === 'edit') return { ...state, phase, appliedHumanSeq: state.humanSeq, blocker: null }
      return { ...state, phase, blocker: event.data.operation === 'resume' ? null : state.blocker }
    }
    if (event.type !== 'veyrun/supervision' || event.data.kind !== 'result') return state
    const verdict = event.data.verdict
    const key = verdict.decision === 'blocked' && verdict.blocker?.kind === 'technical' && event.data.recoveries > 0 ? verdict.blocker.key
      : verdict.decision === 'continue' && event.data.recoveries > 0 ? 'executor-no-progress' : undefined
    if (key === undefined) return state.blocker === null ? state : { ...state, blocker: null }
    const prior = state.blocker
    return { ...state, blocker: { key, turn: state.turn,
      count: prior?.key === key ? prior.count + (prior.turn === state.turn ? 0 : 1) : 1 } }
  },
} satisfies ProjectionDefinition<'vmGoalAudit', VMGoalAudit>

/** Owns VM goal mutations; scheduling and admission remain with the existing goal driver. */
export class VMGoals {
  private readonly owners = new Set<Agent>()
  private audit!: ProjectionHandle<VMGoalAudit>
  constructor(private readonly ctx: Context, private readonly autonomous: (agent: Agent) => boolean) {}

  /** Register replay before accepting human requests or exposing audit reads. */
  async initialize(): Promise<void> {
    this.audit = await this.ctx.sessionProjections.register(vmGoalAuditProjection)
    this.ctx.on('agent/disposed', ({ agent }) => { this.owners.delete(agent) })
    this.ctx.effect(() => () => {
      for (const agent of this.owners) {
        if (this.ctx.agents.get(agent.id) === agent) this.ctx.goals.disarm(agent)
      }
      this.owners.clear()
    }, 'veyrun: disarm released goals')
    this.ctx.systemPrompt.section({
      name: 'veyrun:goal', order: this.ctx.systemPrompt.getSectionOrder('PLAN_POLICY'),
      retirement: 'The VM goal is no longer active.',
      text: ({ agent }) => {
        if (agent === undefined || !this.autonomous(agent)) return ''
        const goal = this.ctx.goals.get(agent)
        return goal?.phase === 'active' ? `Current persistent objective:\n${goal.objective}\nUse vm_task for progress, verified completion and account assistance. The supervisor verifies completion. Preserve the whole objective across continuation rounds.` : ''
      },
    })
  }

  /** Read the current distinct-turn audit without rescanning conversation history.
   * @param agent - exact live owner.
   * @returns current audit.
   */
  state(agent: Agent): VMGoalAudit { return this.audit.stateOf(agent.session) }

  /** Activate interrupted or newly switched autonomous work from its retained objective.
   * @param agent - exact live owner with an authorized running checkpoint.
   */
  ensure(agent: Agent): void {
    this.owners.add(agent)
    const goal = this.ctx.goals.get(agent)
    if (goal === undefined) {
      const human = this.state(agent).human
      if (human.length > 0) this.ctx.goals.create(agent, { objective: human, maxGoalRounds: null })
    } else if ((goal.phase === 'active' || goal.phase === 'paused') && goal.activation === 'disarmed') this.ctx.goals.resume(agent, goal)
  }

  /** Stop automatic rounds at a user stop or standard-mode transition.
   * @param agent - exact live owner.
   */
  pause(agent: Agent): void {
    const goal = this.ctx.goals.get(agent)
    if (goal?.phase === 'active') this.ctx.goals.pause(agent, goal)
  }

  /** Synchronize committed human scope before the model request; no mutation runs from Session publication.
   * @param agent - exact live owner.
   */
  sync(agent: Agent): void {
    this.owners.add(agent)
    const state = this.state(agent)
    if (state.humanSeq <= state.appliedHumanSeq) return
    const instruction = state.human
    const goal = this.ctx.goals.get(agent)
    if (goal === undefined || goal.phase === 'complete') {
      this.ctx.goals.create(agent, { objective: instruction, maxGoalRounds: null })
      return
    }
    const edited = this.ctx.goals.edit(agent, goal, { objective: `${goal.objective}\n\nHuman follow-up:\n${instruction}` })
    if (edited.phase !== 'active' || edited.activation !== 'armed') this.ctx.goals.resume(agent, edited)
  }
}
