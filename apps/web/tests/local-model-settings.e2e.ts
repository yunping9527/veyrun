/** Local model source selection, detection and saving through the built configuration page. */
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { captureStableAria, compareOrRefreshGolden, launchWebScaffold, webSnapshotMode, watchConsole } from './scaffold.ts'
import { openSettings, ZH_BROWSER_LOCALE } from './support.ts'

it('detects local models once and saves the selection without an API key', async () => {
  const scaffold = await launchWebScaffold({ developerTools: false,
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)) })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, locale: ZH_BROWSER_LOCALE })
  const consoleErrors = watchConsole(page)
  let probes = 0
  await page.route('**/api/localModels/scan', async (route) => {
    probes += 1
    const request = route.request().postDataJSON() as { rpcId: string }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      type: 'server-response', rpcId: request.rpcId, result: { ok: true, value: [{
        provider: 'local-fixture', name: 'Ollama', baseURL: 'http://127.0.0.1:11434/v1', state: 'ready', models: [
          { id: 'text:4b', name: 'Text model', contextWindow: 32768, maxTokens: 2048, input: ['text'] },
          { id: 'vision:4b', name: 'Vision model with a long descriptive name', contextWindow: 8192, maxTokens: 2048, input: ['text', 'image'] },
        ],
      }] },
    }) })
  })
  await page.route('**/api/localModels/prepare', async (route) => {
    const request = route.request().postDataJSON() as { rpcId: string }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      type: 'server-response', rpcId: request.rpcId, result: { ok: true, value: {
        id: 'veyrun/prepared:latest', name: 'Vision model with a long descriptive name',
        contextWindow: 16384, maxTokens: 8192, input: ['text', 'image'],
      } },
    }) })
  })
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await openSettings(page, 'zh')
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByRole('button', { name: '模型', exact: true }).first().click()
  const source = dialog.getByRole('button', { name: '模型来源', exact: true })
  await expect.poll(() => source.innerText()).toContain('本地模型')
  const model = dialog.getByLabel('模型', { exact: true })
  await model.click()
  await page.getByRole('menuitem', { name: 'Ollama · Vision model with a long descriptive name' }).click()
  await dialog.getByText(/http:\/\/127\.0\.0\.1:11434\/v1 · 支持图片/u).waitFor()
  await dialog.getByRole('textbox', { name: '显示名称', exact: true }).fill('Local Vision')
  expect(probes).toBe(1)
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.getByText('已保存', { exact: true }).waitFor()
  await source.click()
  await page.getByRole('menuitem', { name: 'API', exact: true }).click()
  await dialog.getByText('Ollama', { exact: true }).waitFor()
  await source.click()
  await page.getByRole('menuitem', { name: '本地模型', exact: true }).click()
  expect(await model.innerText()).toContain('Vision model with a long descriptive name')
  expect(probes).toBe(1)
  const expected = fileURLToPath(new URL('./expected/local-model-settings', import.meta.url))
  await mkdir(expected, { recursive: true })
  await compareOrRefreshGolden(join(expected, 'local.expected.md'), await captureStableAria(page, '[role="dialog"]', scaffold.workspaceCwd), webSnapshotMode())
  const screenshots = fileURLToPath(new URL('../../../.artifacts/local-model-settings', import.meta.url))
  await mkdir(screenshots, { recursive: true })
  for (const theme of ['light', 'dark'] as const) {
    await dialog.getByRole('button', { name: '通用设置', exact: true }).click()
    await dialog.getByRole('button', { name: theme === 'light' ? '浅色' : '深色', exact: true }).click()
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(theme === 'dark')
    await dialog.getByRole('button', { name: '模型', exact: true }).first().click()
    await expect.poll(() => source.innerText()).toContain('本地模型')
    for (const width of [1200, 390]) {
      await page.setViewportSize({ width, height: 900 })
      const panel = dialog.getByRole('tabpanel', { name: 'API 接入', exact: true })
      await panel.getByRole('button', { name: '保存', exact: true }).scrollIntoViewIfNeeded()
      expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
      await dialog.screenshot({ path: join(screenshots, `${theme}-${width}.png`), animations: 'disabled' })
      await model.click()
      const menu = page.getByRole('menu').last()
      await menu.waitFor()
      const box = await menu.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(width)
      await page.screenshot({ path: join(screenshots, `popup-${theme}-${width}.png`), animations: 'disabled' })
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'hidden' })
    }
    await page.setViewportSize({ width: 1200, height: 900 })
  }
  await dialog.getByRole('button', { name: '重新检测', exact: true }).click()
  await expect.poll(() => probes).toBe(2)
  expect(consoleErrors.pageErrors).toEqual([])
})
