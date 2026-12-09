import GoalService from '@deepseek-ai/dsh-goal'
import * as GoalDriver from '@deepseek-ai/dsh-goal-round-driver'
/** Real loop composition with only the external guest and attachment storage replaced. */
import type { Context } from '@deepseek-ai/cordis'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import UserQuestions from '@deepseek-ai/dsh-user-questions'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { VMService } from '../../../src/index.ts'
import type { AutonomyState } from '../../../src/types.ts'
import { VMExecutionModes } from '../../../src/execution-mode.ts'

export const name = 'execution-mode-test-runtime'
export async function apply(ctx: Context): Promise<void> {
  await mountAgentLoopTestDependencies(ctx)
  await ctx.plugin(GoalService)
  await ctx.plugin(GoalDriver)
  await ctx.plugin(AgentLoop, { agents: [] })
  await ctx.plugin(UserQuestions)
  await ctx.inject(['sessionProjections', 'systemPrompt', 'agents'], async (ctx) => {
    const modes = new VMExecutionModes(ctx)
    await modes.initialize()
    const states = new Map<string, AutonomyState>()
    ctx.provide('veyrunVM', {
      bound: () => 'test-guest',
      execute: async () => ({ code: 0, text: 'uid=0(root)' }),
      autonomous: (agent, fallback) => modes.autonomous(agent, fallback),
      applyExecutionMode: agent => modes.apply(agent),
      state: agent => states.get(agent.id) ?? null,
      checkpoint: (agent, state) => { states.set(agent.id, state) },
      signature: (op, args, result) => JSON.stringify([op, args, result]),
      setExecutionMode: async (id, mode) => {
        const agent = ctx.agents.get(id)
        if (agent === undefined) throw new Error('Missing test Agent')
        return modes.select(agent, mode)
      },
    } as Partial<VMService> as VMService)
    ctx.provide('attachments', { saveImage: async () => { throw new Error('This text-only fixture does not capture images') } } as Partial<AttachmentStore> as AttachmentStore)
  })
}
