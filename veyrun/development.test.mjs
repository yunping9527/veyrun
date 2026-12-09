import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { developmentEnvironment } from './development.mjs'

test('development uses checkout-owned state instead of the installed DSH accounts and sessions', () => {
  const source = {
    PATH: '/example/bin',
    DSH_HOME: '/existing/accounts-and-sessions',
    DSH_DESKTOP_USER_DATA_DIR: '/existing/browser-profile',
    ELECTRON_RUN_AS_NODE: '1',
    DSH_BUILD_CLIENT_PROFILE: 'official',
    DSH_CLIENT_TITLE: 'DeepSeek Harness',
    DSH_CLIENT_UNEXPECTED: 'must-not-be-inlined',
  }
  const actual = developmentEnvironment('/checkout', source)
  assert.equal(actual.DSH_HOME, resolve('/checkout/.local/veyrun/home'))
  assert.equal(actual.DSH_DESKTOP_USER_DATA_DIR, resolve('/checkout/.local/veyrun/desktop'))
  assert.equal(actual.PATH, '/example/bin')
  assert.equal(actual.DSH_CLIENT_TITLE, 'VMDSH')
  assert.equal(actual.ELECTRON_RUN_AS_NODE, undefined)
  assert.equal(actual.DSH_BUILD_CLIENT_PROFILE, undefined)
  assert.equal(actual.DSH_CLIENT_UNEXPECTED, undefined)
  assert.equal(source.DSH_HOME, '/existing/accounts-and-sessions')
  assert.equal(actual.VEYRUN_COMPACTION_PROVIDER, '')
  assert.equal(actual.VEYRUN_COMPACTION_MODEL, '')
})

test('a dedicated checkpoint model leaves the execution model configuration alone', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'vmdsh-compaction-'))
  try {
    mkdirSync(resolve(root, '.local/veyrun'), { recursive: true })
    writeFileSync(resolve(root, '.local/veyrun/compaction.json'), JSON.stringify({ provider: 'subscription-cursor', model: 'grok-4.7-high' }))
    const actual = developmentEnvironment(root, {})
    assert.equal(actual.VEYRUN_COMPACTION_PROVIDER, 'subscription-cursor')
    assert.equal(actual.VEYRUN_COMPACTION_MODEL, 'grok-4.7-high')
    const cleared = developmentEnvironment(root, { VEYRUN_COMPACTION_PROVIDER: '', VEYRUN_COMPACTION_MODEL: '' })
    assert.equal(cleared.VEYRUN_COMPACTION_MODEL, '')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('incomplete checkpoint routes fail before launching the application', () => {
  assert.throws(() => developmentEnvironment('/checkout', { VEYRUN_COMPACTION_PROVIDER: 'subscription-cursor' }), /both compaction/)
})

test('supervision uses an independent route and can be disabled explicitly', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'vmdsh-supervisor-'))
  try {
    mkdirSync(resolve(root, '.local/veyrun'), { recursive: true })
    writeFileSync(resolve(root, '.local/veyrun/supervisor.json'), JSON.stringify({ provider: 'subscription-cursor', model: 'grok-4.7-high' }))
    const actual = developmentEnvironment(root, {})
    assert.equal(actual.VEYRUN_SUPERVISOR_PROVIDER, 'subscription-cursor')
    assert.equal(actual.VEYRUN_SUPERVISOR_MODEL, 'grok-4.7-high')
    assert.equal(actual.VEYRUN_COMPACTION_MODEL, '')
    assert.equal(developmentEnvironment(root, { VEYRUN_SUPERVISOR_PROVIDER: '', VEYRUN_SUPERVISOR_MODEL: '' }).VEYRUN_SUPERVISOR_MODEL, '')
  } finally { rmSync(root, { recursive: true, force: true }) }
  assert.throws(() => developmentEnvironment('/checkout', { VEYRUN_SUPERVISOR_PROVIDER: 'subscription-cursor' }), /both supervisor/)
})

test('a caller can explicitly select a Veyrun data directory', () => {
  assert.equal(developmentEnvironment('/checkout', { VEYRUN_HOME: 'private-data' }).DSH_HOME,
    resolve('/checkout/private-data'))
})
