/** Subscription cards retain drafts across API/subscription tab switches. */
import { useCallback, useEffect, useId, useState } from 'react'
import type { SubscriptionTool, SubscriptionStatus } from '@deepseek-ai/dsh-api-remotes/client'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ModelsSectionInjected } from './ModelsSection.tsx'
import type { SubscriptionPage, SubscriptionPageState } from './subscriptions.ts'
import type { en } from './locales.ts'
import { ModelSelect } from './ModelSelect.tsx'
import styles from './ModelsSection.module.css'

const installCommands = { codex: 'npm install -g @openai/codex', cursor: 'curl https://cursor.com/install -fsS | bash' }

type Props = {
  page: SubscriptionPage
  state: SubscriptionPageState
  models: ReturnType<ModelsSectionInjected['controller']['store']['getSnapshot']>
  t: (key: keyof typeof en) => string
}

/** Show CLI readiness and preferences from the shared settings mirror.
 * @param props - shared page commands, snapshots and localized copy.
 * @returns the subscription configuration panel.
 */
export function SubscriptionPanel({ page, state, models, t }: Props) {
  useEffect(() => { page.load() }, [page])
  const namespace = models.namespaces.get('llm-subscription')
  const preferences = namespace?.value as Record<string, { model?: string; reasoningEffort?: string }> | undefined
  if (namespace === undefined && models.status === 'ready') return <p className={styles['notice']}>{t('subscriptionUnavailable')}</p>
  return <div className={styles['section']}>
    <p className={styles['intro']}>{t('subscriptionIntro')}</p>
    {(['codex', 'cursor'] as const).map(tool => <SubscriptionCard key={tool} tool={tool} page={page} state={state} saved={preferences?.[tool]} readOnly={!models.writable} t={t} />)}
  </div>
}

function statusKey(status: SubscriptionStatus | undefined): keyof typeof en {
  if (status === undefined) return 'subscriptionChecking'
  switch (status.state) {
    case 'ready': return 'subscriptionReady'
    case 'missing': return 'subscriptionMissing'
    case 'signed-out': return 'subscriptionSignedOut'
    case 'unavailable': return 'subscriptionCheckFailed'
    case 'unsupported': return 'subscriptionUnsupported'
  }
}

function SubscriptionCard({ tool, page, state, saved, readOnly, t }: {
  tool: SubscriptionTool
  page: SubscriptionPage
  state: SubscriptionPageState
  saved: { model?: string; reasoningEffort?: string } | undefined
  readOnly: boolean
  t: (key: keyof typeof en) => string
}) {
  const id = useId()
  const [draft, setDraft] = useState<{ model: string; effort: string } | undefined>()
  const [savedNotice, setSavedNotice] = useState(false)
  const model = draft?.model ?? saved?.model ?? 'auto'
  const effort = draft?.effort ?? saved?.reasoningEffort ?? ''
  const status = state.status[tool]
  const busy = state.busy[tool] === true
  const models = status?.models ?? []
  const selected = models.find(candidate => candidate.id === model)
  const available = models.filter(candidate => candidate.id !== 'auto')
  const isKnown = model === 'auto' || available.some(candidate => candidate.id === model)
  const url = state.loginUrls[tool]
  const refresh = useCallback(() => { void page.refresh(tool) }, [page, tool])
  const login = useCallback(() => { void page.login(tool) }, [page, tool])
  const save = useCallback(() => {
    void page.save(tool, model, effort).then((ok) => { if (ok) setSavedNotice(true) })
  }, [page, tool, model, effort])
  const selectModel = useCallback((value: string) => { setDraft({ model: value, effort: '' }); setSavedNotice(false) }, [])
  const selectEffort = useCallback((value: string) => { setDraft({ model, effort: value }); setSavedNotice(false) }, [model])
  return <div className={styles['editor']}>
    <div className={styles['subscriptionHeader']}>
      <span className={styles['rowName']}>{t(tool === 'codex' ? 'subscriptionCodex' : 'subscriptionCursor')}</span>
      <span className={styles['subscriptionStatus']} data-state={status?.state} role="status">
        <span className={styles['credentialDot']} aria-hidden="true" />{t(statusKey(status))}
      </span>
      <Button variant="outline" size="sm" disabled={busy} onClick={refresh}>{t('subscriptionRefresh')}</Button>
    </div>
    <p className={styles['advancedHint']}>{t(tool === 'codex' ? 'subscriptionCodexHint' : 'subscriptionCursorHint')}</p>
    {status?.state !== 'ready' && <div className={styles['subscriptionActions']}>
      <Button variant="outline" disabled={busy || status?.state === 'missing' || status?.state === 'unsupported'} onClick={login}>{busy ? t('subscriptionChecking') : t('subscriptionLogin')}</Button>
      {status?.state === 'missing' && <code className={styles['subscriptionCommand']}>{installCommands[tool]}</code>}
    </div>}
    {url !== undefined && <div className={styles['subscriptionActions']}>
      <a href={url} target="_blank" rel="noreferrer">{t('subscriptionOpenLogin')}</a>
      <Button variant="outline" size="sm" disabled={busy} onClick={refresh}>{t('subscriptionLoginDone')}</Button>
    </div>}
    <div className={styles['fieldPair']}>
      <label className={styles['field']} htmlFor={`${id}-model`}>
        <span className={styles['fieldLabel']}>{t('model')}</span>
        <ModelSelect id={`${id}-model`} label={t('model')} disabled={busy || readOnly} value={model}
          options={[{ value: 'auto', label: t('subscriptionAuto') }, ...(!isKnown ? [{ value: model, label: model }] : []), ...available.map(candidate => ({ value: candidate.id, label: candidate.name }))]}
          onChange={selectModel} />
      </label>
      {model !== 'auto' && selected !== undefined && selected.efforts.length > 0 && <label className={styles['field']} htmlFor={`${id}-effort`}>
        <span className={styles['fieldLabel']}>{t('subscriptionEffort')}</span>
        <ModelSelect id={`${id}-effort`} label={t('subscriptionEffort')} disabled={busy || readOnly} value={effort}
          options={[{ value: '', label: t('subscriptionEffortDefault') }, ...selected.efforts.map(value => ({ value, label: value }))]}
          onChange={selectEffort} />
      </label>}
    </div>
    {models.length === 0 && status?.state === 'ready' && <p className={styles['advancedHint']}>{t('subscriptionAutoHint')}</p>}
    <div className={styles['subscriptionFooter']}>
      <span aria-live="polite" className={styles['savedNotice']}>{savedNotice ? t('subscriptionSaved') : ''}</span>
      <Button variant="primary" disabled={busy || readOnly} onClick={save}>{t('apply')}</Button>
    </div>
    {state.errors[tool] !== undefined && <p className={styles['error']} role="alert">{state.errors[tool]}</p>}
  </div>
}
