// @vitest-environment jsdom
/** Composer policy selections retain the last confirmed mode on failure. */
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { VMExecutionState } from '@deepseek-ai/dsh-veyrun-vm/types'
import { VMModeSwitch } from '../src/client/VMModeSwitch.tsx'
import { vmEn, vmZh } from '../src/client/vm-locales.ts'

afterEach(cleanup)
const sessionId = 'vm-mode-test' as SessionId

function props(mode: VMExecutionState | null, selectMode = vi.fn(async () => {})): ComponentProps<typeof VMModeSwitch> {
  const snapshot = { byId: { [sessionId]: { projectionValues: { vmExecutionMode: mode } } } } as SessionListState
  return { sessionId, useSessions: select => select(snapshot), selectMode, t: key => vmZh[key] } as ComponentProps<typeof VMModeSwitch>
}

it('shows both policies and sends a same-session selection', async () => {
  const view = props({ mode: 'standard', pending: null })
  render(<VMModeSwitch {...view} />)
  expect(screen.getByRole('button', { name: '标准' }).getAttribute('aria-pressed')).toBe('true')
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '自主' })) })
  expect(view.selectMode).toHaveBeenCalledWith(sessionId, 'autonomous')
})

it('shows the pending choice and keeps the opposite policy available', () => {
  render(<VMModeSwitch {...props({ mode: 'autonomous', pending: 'standard' })} />)
  expect(screen.getByRole('button', { name: '标准' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('status').textContent).toBe('下步生效')
  expect(screen.getByRole('button', { name: '自主' })).not.toHaveProperty('disabled', true)
})

it('keeps the confirmed selection and displays a failed save', async () => {
  const select = vi.fn(async () => { throw new Error('Connection unavailable') })
  render(<VMModeSwitch {...props({ mode: 'standard', pending: null }, select)} />)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '自主' })) })
  expect(screen.getByRole('alert').textContent).toContain('Connection unavailable')
  expect(screen.getByRole('button', { name: '标准' }).getAttribute('aria-pressed')).toBe('true')
})

it('disables duplicate writes only while a save is in flight', async () => {
  const saving = Promise.withResolvers<undefined>()
  const select = vi.fn(() => saving.promise)
  render(<VMModeSwitch {...props({ mode: 'standard', pending: null }, select)} />)
  fireEvent.click(screen.getByRole('button', { name: '自主' }))
  expect(screen.getByRole('button', { name: '自主' })).toHaveProperty('disabled', true)
  await act(async () => { saving.resolve(undefined); await saving.promise })
  expect(screen.getByRole('button', { name: '自主' })).toHaveProperty('disabled', false)
})

it('hides the VM policy control for other conversations and supports English copy', () => {
  const view = render(<VMModeSwitch {...props(null)} />)
  expect(screen.queryByRole('group')).toBeNull()
  view.rerender(<VMModeSwitch {...props({ mode: 'standard', pending: null })} t={key => vmEn[key]} />)
  expect(screen.getByRole('button', { name: 'Autonomous' })).toBeDefined()
})
