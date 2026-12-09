/** Deterministic progress detection survives session reload and compaction. */
import type { AutonomyState } from './types.ts'
/** Begin a new human-requested task.
   * @returns an empty progress checkpoint.
   */
export function initialState(): AutonomyState {
  return { phase: 'running', continuations: 0, noProgress: 0, failureStreak: 0, recent: [], detail: '' }
}
/** Recognize repeated actions and short cycles with identical observations.
 * @param state - previous checkpoint.
 * @param signature - action and observation digest.
 * @param window - bounded observation history.
 * @param threshold - repeated identical or cyclic outcomes before pausing.
 * @returns the next checkpoint.
 */
export function observedProgress(
  state: AutonomyState, signature: string, window: number, threshold: number, failed = false,
): AutonomyState {
  const repeated = state.recent.includes(signature)
  const noProgress = repeated ? state.noProgress + 1 : 0
  // A caller that retries the same broken control with slightly different
  // arguments never repeats a signature, so failures are counted separately.
  const failureStreak = failed ? state.failureStreak + 1 : 0
  const failureLimit = Math.min(4, threshold)
  const stalled = noProgress >= threshold || failureStreak >= failureLimit
  return { ...state, noProgress, failureStreak, recent: [...state.recent, signature].slice(-window),
    phase: stalled ? 'stalled' : state.phase,
    detail: stalled
      ? (failureStreak >= failureLimit && noProgress < threshold
        ? 'Consecutive guest actions failed without a successful result. Execution paused; re-inspect the guest and change the approach.'
        : 'Repeated actions produced identical observations. Execution paused; send a follow-up to change the approach.')
      : state.detail }
}
