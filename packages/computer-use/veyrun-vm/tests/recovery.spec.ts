/** Restart recovery uses the owning Session controller rather than creating duplicate Agents. */
import { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import { expect, it, vi } from 'vitest'
import type { VMService } from '../src/index.ts'
import type { SessionController } from '@deepseek-ai/dsh-api-session-controller'
import type { Agent } from '@deepseek-ai/dsh-agent'
import * as Recovery from '../src/recovery.ts'

it('reactivates each pending task through the existing Session lifecycle', async () => {
  const ctx = new Context()
  const ids = [SessionId('running'), SessionId('waiting')]
  ctx.provide('veyrunVM', { pending: () => ids } as Partial<VMService> as VMService)
  const resolveAgent = vi.fn<SessionController['resolveAgent']>(async (_id: SessionId) => ({ agent: {} as Agent }))
  ctx.provide('sessionController', { resolveAgent } as Partial<SessionController> as SessionController)
  try {
    await ctx.plugin(Recovery)
    expect(resolveAgent.mock.calls.map(call => call[0])).toEqual(ids)
  } finally { await ctx.fiber.dispose() }
})
