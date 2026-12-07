/** Compact local inference configuration using the shared settings controls. */
import { useCallback, useId, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { LocalModelsPage, LocalModelsState } from './local-models.ts'
import type { en } from './locales.ts'
import { ModelSelect } from './ModelSelect.tsx'
import { localModelName } from './model-name.ts'
import styles from './ModelsSection.module.css'

/** Local model fields keep their draft while the API source is selected.
 * @param props - discovered services, commands, settings availability and localized copy.
 * @returns the local model configuration card.
 */
export function LocalModelsPanel({ page, state, writable, onSaved, savedNames, t }: {
  page: LocalModelsPage
  state: LocalModelsState
  writable: boolean
  onSaved: () => void
  savedNames?: ReadonlyMap<string, string> | undefined
  t: (key: keyof typeof en) => string
}) {
  const id = useId()
  const [address, setAddress] = useState('')
  const [manual, setManual] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string>()
  const [names, setNames] = useState<Record<string, string>>({})
  const choices = state.servers.flatMap(server => server.models.map(model => ({
    server, model, key: JSON.stringify([server.provider, model.id]),
  })))
  const failure = error ?? state.error
  const selected = choices.find(choice => choice.key === state.selection) ?? choices[0]
  const displayName = selected === undefined ? '' : names[selected.key] ?? savedNames?.get(selected.server.provider) ?? localModelName(selected.model.name)
  const busy = state.phase === 'loading' || saving
  const detect = useCallback(() => {
    setSaved(false); setError(undefined)
    void page.scan(manual ? address : '')
  }, [page, manual, address])
  const save = useCallback(() => {
    if (selected === undefined) return
    setSaving(true); setSaved(false); setError(undefined)
    void page.save(selected.server, selected.model, displayName).then((failure) => {
      if (failure !== undefined) setError(failure)
      else { setSaved(true); onSaved() }
    }).finally(() => { setSaving(false) })
  }, [page, selected, displayName, onSaved])
  const select = useCallback((value: string) => { page.select(value); setSaved(false) }, [page])
  return <div className={styles['editor']}>
    <div className={styles['subscriptionHeader']}>
      <span className={styles['rowName']}>{t('localModels')}</span>
      <Button variant="outline" size="sm" disabled={busy} onClick={detect}>{busy ? t('localDetecting') : t('localRescan')}</Button>
    </div>
    <p className={styles['advancedHint']}>{t('localHint')}</p>
    {state.phase === 'loading' && <p className={styles['advancedHint']} role="status">{t('localDetecting')}</p>}
    {choices.length > 0 && <label className={styles['field']} htmlFor={`${id}-model`}>
      <span className={styles['fieldLabel']}>{t('model')}</span>
      <ModelSelect id={`${id}-model`} label={t('model')} disabled={busy} value={selected?.key ?? ''}
        options={choices.map(choice => ({ value: choice.key, label: `${choice.server.name} · ${localModelName(choice.model.name)}` }))}
        onChange={select} />
    </label>}
    {selected !== undefined && <label className={styles['field']} htmlFor={`${id}-name`}>
      <span className={styles['fieldLabel']}>{t('localDisplayName')}</span>
      <input id={`${id}-name`} aria-label={t('localDisplayName')} className={styles['input']} maxLength={80} value={displayName} disabled={busy || !writable}
        onChange={(event) => { setNames({ ...names, [selected.key]: event.target.value }); setSaved(false) }} />
      <span className={styles['advancedHint']}>{t('localDisplayHint')}</span>
    </label>}
    {selected !== undefined && <p className={styles['advancedHint']} style={{ overflowWrap: 'anywhere' }}>
      {selected.model.id}<br />
      {selected.server.baseURL} · {t(selected.model.input.includes('image') ? 'localVision' : 'localText')}
    </p>}
    {choices.length === 0 && state.phase !== 'loading' && <p className={styles['notice']}>{t('localEmpty')}</p>}
    <details open={manual} onToggle={(event) => { setManual(event.currentTarget.open) }}>
      <summary className={styles['advancedHint']}>{t('localManual')}</summary>
      <label className={styles['field']} htmlFor={`${id}-address`}>
        <span className={styles['fieldLabel']}>{t('localAddress')}</span>
        <input id={`${id}-address`} className={styles['input']} type="url" placeholder={t('localAddressPlaceholder')}
          value={address} disabled={busy} onChange={(event) => { setAddress(event.target.value) }} />
      </label>
    </details>
    {failure !== null && <p className={styles['error']} role="alert">{failure}</p>}
    <div className={styles['subscriptionFooter']}>
      <span className={styles['savedNotice']} role="status">{saved ? t('subscriptionSaved') : ''}</span>
      <Button variant="primary" disabled={busy || !writable || selected === undefined} onClick={save}>{t('apply')}</Button>
    </div>
  </div>
}
