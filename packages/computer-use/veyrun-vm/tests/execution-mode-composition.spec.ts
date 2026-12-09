/** Verify mode changes through a Loader composition, real Session and real AgentLoop. */
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'

it('keeps one conversation and root guest tools when switching both ways through the composed service', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--import', 'tsx/esm', fileURLToPath(new URL('./fixtures/execution-mode/run.ts', import.meta.url)),
  ], { timeout: 20000, maxBuffer: 1024 * 1024 })
  expect(JSON.parse(stdout)).toMatchSnapshot()
}, 25000)

it('routes autonomous completion through an independent supervisor in the real Loader composition', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--import', 'tsx/esm', fileURLToPath(new URL('./fixtures/execution-mode/supervision.ts', import.meta.url)),
  ], { timeout: 20000, maxBuffer: 1024 * 1024 })
  expect(JSON.parse(stdout)).toMatchSnapshot()
}, 25000)

it('rejects a missing review model before a composed autonomous session can act on the guest', async () => {
  await promisify(execFile)(process.execPath, [
    '--import', 'tsx/esm', fileURLToPath(new URL('./fixtures/execution-mode/missing-reviewer.ts', import.meta.url)),
  ], { timeout: 20000, maxBuffer: 1024 * 1024 })
}, 25000)

it('rechecks failed observations after an unsupported wait in the real Loader composition', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--import', 'tsx/esm', fileURLToPath(new URL('./fixtures/execution-mode/wait-recovery.ts', import.meta.url)),
  ], { timeout: 20000, maxBuffer: 1024 * 1024 })
  expect(JSON.parse(stdout)).toMatchSnapshot()
}, 25000)

it('retries failed guest work only after explicit goal resume in the real Loader composition', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, [
    '--import', 'tsx/esm', fileURLToPath(new URL('./fixtures/execution-mode/retry-task.ts', import.meta.url)),
  ], { timeout: 20000, maxBuffer: 1024 * 1024 })
  expect(JSON.parse(stdout)).toMatchSnapshot()
}, 25000)
