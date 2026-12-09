/** Exercise the unmocked upstream client through the shipped synchronous module format. */
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInContext } from 'node:vm'
import { build } from 'tsdown'
import { JSDOM } from 'jsdom'
import { expect, it, onTestFinished } from 'vitest'
import { clientBundle } from '../../tsdown.client.ts'
import type { ClientBundleRegistration } from '../../modules/src/client/index.ts'

it('loads a constructible RFB client from the actual browser bundle', async () => {
  const root = mkdtempSync(join(tmpdir(), 'vmdsh-novnc-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  mkdirSync(join(root, 'lib/types/client'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-client-novnc-fixture', type: 'module' }))
  const source = fileURLToPath(new URL('../src/client/novnc.ts', import.meta.url))
  writeFileSync(join(root, 'lib/types/client/index.js'), `export { RFB } from ${JSON.stringify(source)}\n`)
  const config = clientBundle(root, ['lib/types/index.js'])({ env: { DSH_BUILD_FACE: 'client' } })
    .find(candidate => candidate.platform === 'browser')
  if (config === undefined) throw new Error('Browser bundle config missing')
  const bundles = await build({ ...config, cwd: root, config: false, tsconfig: false, exports: false, report: false, logLevel: 'silent' })
  for (const bundle of bundles) await bundle[Symbol.asyncDispose]()
  const dom = new JSDOM('', { runScripts: 'outside-only' })
  onTestFinished(() => { dom.window.close() })
  let exports: Record<string, unknown> = {}
  const unexpected = () => { throw new Error('Unexpected external') }
  const require = Object.assign(unexpected, { async: async () => unexpected(), asset: unexpected })
  Object.assign(dom.window, { __ModuleLoader__: { load: (registration: ClientBundleRegistration) => {
    exports = registration.factory(require)
  } } })
  runInContext(readFileSync(join(root, 'lib/client.js'), 'utf8'), dom.getInternalVMContext())
  expect(typeof exports.RFB).toBe('function')
  const prototype = Reflect.get(exports.RFB as object, 'prototype') as Record<string, unknown>
  expect(typeof prototype.disconnect).toBe('function')
  expect(typeof prototype.sendKey).toBe('function')
})
