import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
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
})

test('a caller can explicitly select a Veyrun data directory', () => {
  assert.equal(developmentEnvironment('/checkout', { VEYRUN_HOME: 'private-data' }).DSH_HOME,
    resolve('/checkout/private-data'))
})
