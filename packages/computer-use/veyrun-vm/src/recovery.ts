/** Reactivate interrupted VM tasks through the application's Session owner. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from './index.ts'

/** Loader identity. */
export const name = 'veyrun-vm-recovery'
/** Resume only after both managed guests and Session services are initialized. */
export const inject = ['veyrunVM', 'sessionController']
/** Restore active tasks without requiring the user to reopen their chat.
 * @param ctx - application scope; Session Controller owns resumed Agents.
 */
export async function apply(ctx: Context): Promise<void> {
  for (const id of ctx.veyrunVM.pending()) {
    ctx.fiber.assertActive()
    try {
      const result = await ctx.sessionController.resolveAgent(id)
      if ('error' in result) throw result.error
    } catch (error) {
      ctx.logger.error('Could not resume virtual machine task %s: %s', id, error)
      ctx.emit('api-session/error', id, 'The interrupted virtual machine task could not resume. Open this conversation and retry.')
    }
  }
}
