import assert from 'node:assert/strict'
import test from 'node:test'
import { veyrunProduct } from './product.mjs'
import { developmentEnvironment } from './development.mjs'

test('one product name configures the desktop title and installer naming', () => {
  assert.deepEqual(veyrunProduct({}), { name: 'VMDSH', artifact: 'vmdsh' })
  const custom = { VEYRUN_PRODUCT_NAME: 'My Agent', VEYRUN_ARTIFACT_NAME: 'my-agent' }
  assert.deepEqual(veyrunProduct(custom), { name: 'My Agent', artifact: 'my-agent' })
  assert.equal(developmentEnvironment('/checkout', custom).DSH_CLIENT_TITLE, 'My Agent')
  assert.throws(() => veyrunProduct({ VEYRUN_PRODUCT_NAME: '../unsafe' }))
  assert.throws(() => veyrunProduct({ VEYRUN_ARTIFACT_NAME: 'bad/name' }))
})
