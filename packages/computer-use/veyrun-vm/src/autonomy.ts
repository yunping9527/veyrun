/** Deterministic progress detection survives session reload and compaction. */
import type { AutonomyState } from './types.ts'
/** Begin a new human-requested task.
   * @returns an empty progress checkpoint.
   */
export function initialState(): AutonomyState {
  return { phase: 'running', continuations: 0, noProgress: 0, recent: [], detail: '' }
}
/** Recognize repeated actions and short cycles with identical observations.
 * @param state - previous checkpoint.
 * @param signature - action and observation digest.
 * @param window - bounded observation history.
 * @param threshold - repeated identical or cyclic outcomes before pausing.
 * @returns the next checkpoint.
 */
export function observedProgress(state: AutonomyState, signature: string, window: number, threshold: number): AutonomyState {
  const repeated = state.recent.includes(signature)
  const noProgress = repeated ? state.noProgress + 1 : 0
  const stalled = noProgress >= threshold
  return { ...state, noProgress, recent: [...state.recent, signature].slice(-window),
    phase: stalled ? 'stalled' : state.phase,
    detail: stalled ? 'Repeated actions produced identical observations. Execution paused; send a follow-up to change the approach.' : state.detail }
}
