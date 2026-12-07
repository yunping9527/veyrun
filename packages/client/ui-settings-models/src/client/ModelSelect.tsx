/** Model settings selector using the application's keyboard-accessible popup. */
import { useCallback, useState } from 'react'
import { Button, Menu, IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import styles from './ModelsSection.module.css'

/** Render a full-width model selector with the shared menu material.
 * @param props - localized choices and current selection.
 * @returns the trigger and portaled popup.
 */
export function ModelSelect({ id, label, value, options, disabled, onChange }: {
  id: string
  label: string
  value: string
  options: readonly { value: string; label: string }[]
  disabled?: boolean
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => { setOpen(false) }, [])
  const toggle = useCallback(() => { setOpen(value => !value) }, [])
  const select = useCallback((selected: string) => { onChange(selected); setOpen(false) }, [onChange])
  return <Menu open={open && !disabled} portal minWidthFromAnchor maxVisibleRows={7}
    className={styles['modelSelectRoot']} selectedId={value}
    items={options.map(option => ({ id: option.value, label: option.label }))}
    onSelect={select} onClose={close}
    anchor={<Button id={id} variant="outline" className={styles['modelSelectTrigger']} disabled={disabled}
      aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
      <span>{options.find(option => option.value === value)?.label ?? value}</span>
      <IconChevronDownOutlineRegular size={14} />
    </Button>} />
}
