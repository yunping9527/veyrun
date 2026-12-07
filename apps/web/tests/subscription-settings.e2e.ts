/** Built Models settings retain drafts and expose subscription readiness in both themes. */
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { captureStableAria, compareOrRefreshGolden, launchWebScaffold, webSnapshotMode, watchConsole } from './scaffold.ts'
import { openSettings, ZH_BROWSER_LOCALE } from './support.ts'

it('configures API and subscription connections without losing drafts or repeating probes', async () => {
  const scaffold = await launchWebScaffold({ developerTools: false, subscriptionModels: true, extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)) })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, locale: ZH_BROWSER_LOCALE })
  const consoleErrors = watchConsole(page)
  let probes = 0
  await page.route('**/api/subscriptionModels/status', async (route) => {
    const request = route.request().postDataJSON() as { rpcId: string; payload: { args: { tool: 'codex' | 'cursor' } } }
    const tool = request.payload.args.tool
    probes += 1
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      type: 'server-response', rpcId: request.rpcId, result: { ok: true, value: {
        tool, state: tool === 'codex' ? 'signed-out' : 'ready',
        models: tool === 'cursor' ? [{ id: 'example-model-with-a-long-identifier', name: 'Example model with a long readable name', efforts: [] }] : [],
      } },
    }) })
  })
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await openSettings(page, 'zh')
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByRole('button', { name: '模型', exact: true }).click()
  const modes = dialog.getByRole('tablist', { name: '接入方式' })
  await modes.getByRole('tab', { name: 'API 接入', exact: true }).waitFor()
  expect(probes).toBe(0)
  await dialog.getByRole('button', { name: '添加模型提供商' }).click()
  await dialog.getByRole('tab', { name: '自定义模型 API', exact: true }).click()
  const draft = dialog.getByRole('textbox').first()
  await draft.fill('draft-provider')
  await modes.getByRole('tab', { name: '订阅接入', exact: true }).click()
  const panel = dialog.getByRole('tabpanel', { name: '订阅接入', exact: true })
  await panel.getByText('已连接', { exact: true }).waitFor()
  expect(probes).toBe(2)
  expect(await panel.getByRole('button', { name: '模型', exact: true }).first().innerText()).toContain('auto')
  await panel.getByRole('button', { name: '保存', exact: true }).first().click()
  await panel.getByText('已保存', { exact: true }).waitFor()
  const models = panel.getByRole('button', { name: '模型', exact: true })
  await models.nth(1).click()
  await page.getByRole('menuitem', { name: 'Example model with a long readable name' }).click()
  await modes.getByRole('tab', { name: 'API 接入', exact: true }).click()
  expect(await draft.inputValue()).toBe('draft-provider')
  await modes.getByRole('tab', { name: '订阅接入', exact: true }).click()
  expect(await models.nth(1).innerText()).toContain('Example model with a long readable name')
  expect(probes).toBe(2)
  await models.nth(1).click()
  await page.getByRole('menuitem', { name: /auto/ }).click()
  const expected = fileURLToPath(new URL('./expected/subscription-settings', import.meta.url))
  await mkdir(expected, { recursive: true })
  await compareOrRefreshGolden(join(expected, 'connections.expected.md'), await captureStableAria(page, '[role="dialog"]', scaffold.workspaceCwd), webSnapshotMode())
  const screenshots = fileURLToPath(new URL('../../../.artifacts/subscription-settings', import.meta.url))
  await mkdir(screenshots, { recursive: true })
  for (const theme of ['light', 'dark'] as const) {
    await dialog.getByRole('button', { name: '通用设置', exact: true }).click()
    await dialog.getByRole('button', { name: theme === 'light' ? '浅色' : '深色', exact: true }).click()
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(theme === 'dark')
    await dialog.getByRole('button', { name: '模型', exact: true }).click()
    await modes.getByRole('tab', { name: '订阅接入', exact: true }).click()
    for (const width of [1200, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await panel.getByRole('button', { name: '保存', exact: true }).last().scrollIntoViewIfNeeded()
      const overflow = await panel.evaluate(node => node.scrollWidth - node.clientWidth)
      expect(overflow).toBeLessThanOrEqual(1)
      await dialog.screenshot({ path: join(screenshots, `${theme}-${width}.png`), animations: 'disabled' })
    }
    await page.setViewportSize({ width: 1200, height: 900 })
  }
  expect(consoleErrors.pageErrors).toEqual([])
})
