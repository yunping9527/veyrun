/** Same-conversation execution policy, independent of model and guest permissions. */
import { useCallback, useState, type MouseEvent } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { VMExecutionMode } from '@deepseek-ai/dsh-veyrun-vm/types'
import type { VMT } from './vm-locales.ts'
import css from './VMModeSwitch.module.css'

/** Registration-owned commands; Session state arrives through the standard projection hook. */
export interface VMModeSwitchInjected {
  t: VMT
  selectMode: (sessionId: SessionId, mode: VMExecutionMode) => Promise<void>
}

type Props = PropsRuntime<'conversation.input.left'> & InjectFace<VMModeSwitchInjected>

/** Render both policies without hiding the input or replacing the conversation.
 * @param props - Session projection and policy command.
 * @returns compact policy buttons and visible failure or pending feedback.
 */
export function VMModeSwitch({ sessionId, useSessions, selectMode, t }: Props) {
  const state = useSessions(snapshot => snapshot.byId[sessionId]?.projectionValues?.vmExecutionMode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selected = state?.pending ?? state?.mode
  const select = useCallback(async (mode: VMExecutionMode): Promise<void> => {
    if (busy || mode === selected) return
    setBusy(true); setError(null)
    try { await selectMode(sessionId, mode) }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
    finally { setBusy(false) }
  }, [busy, selected, sessionId, selectMode])
  const onSelect = useCallback((event: MouseEvent<HTMLButtonElement>): void => {
    const mode = event.currentTarget.value
    if (mode === 'standard' || mode === 'autonomous') void select(mode)
  }, [select])
  if (state == null) return null
  return <div className={css.control}>
    <div className={css.group} role="group" aria-label={t('modeLabel')} aria-busy={busy}>
      {(['standard', 'autonomous'] as const).map(mode => <Button variant="ghost" size="sm"
        key={mode} type="button" className={css.option} aria-pressed={selected === mode}
        disabled={busy} title={t(mode === 'standard' ? 'modeStandardHint' : 'modeAutonomousHint')}
        value={mode} onClick={onSelect}
      >{t(mode === 'standard' ? 'modeStandard' : 'modeAutonomous')}</Button>)}
    </div>
    {state.pending !== null && <span className={css.pending} role="status" title={t('modePending')}>{t('modePendingShort')}</span>}
    {error !== null && <span className={css.error} role="alert">{t('modeFailed')} {error}</span>}
  </div>
}
