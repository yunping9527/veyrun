/** Shipped VM presets reserve usable compaction budgets for local inference windows. */
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { expect, it } from 'vitest'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import BasicCompactionEngine from '@deepseek-ai/dsh-compaction-basic'
import { resolveCompactSpec, resolveConfig, resolveTargetPolicy } from '@deepseek-ai/dsh-compaction-basic/src/config.ts'

function plugins(value: unknown): { id: string; config: unknown }[] {
  assert(Array.isArray(value))
  return value.map((entry: unknown) => {
    assert(typeof entry === 'object' && entry !== null && 'id' in entry && typeof entry.id === 'string')
    return { id: entry.id, config: 'config' in entry ? entry.config : undefined }
  })
}

it.each(['standard', 'autonomous'])('%s keeps automatic compaction usable with 4K and 16K local models', (preset) => {
  const [row] = loadOverlayPatches('vm-compaction', fileURLToPath(new URL(`../presets/${preset}.patch.yml`, import.meta.url)))
    .flatMap(patch => patch.insert ?? [])
  const declaration: unknown = row?.config
  assert(typeof declaration === 'object' && declaration !== null && 'plugins' in declaration)
  const group = plugins(declaration.plugins).find(plugin => plugin.id === 'compaction')
  const budgets = plugins(group?.config).find(plugin => plugin.id === 'compaction-basic')?.config
  assert(typeof budgets === 'object' && budgets !== null && 'headroomTokens' in budgets && 'maxTokens' in budgets)
  assert(typeof budgets.headroomTokens === 'number' && typeof budgets.maxTokens === 'number')
  const config = resolveConfig(BasicCompactionEngine.Config({ headroomTokens: budgets.headroomTokens, maxTokens: budgets.maxTokens }))
  const policy = resolveTargetPolicy(config, { provider: 'local', model: 'small' })
  expect(config.auto).toBe(true)
  expect(resolveCompactSpec(policy, 16_384, 8192)).toMatchObject({ thresholdTokens: 7168, retainTokens: 1310, maxTokens: 4096 })
  expect(resolveCompactSpec(policy, 4096, 2048)).toMatchObject({ thresholdTokens: 1024, retainTokens: 327 })
})
