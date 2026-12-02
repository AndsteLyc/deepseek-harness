// Web e2e scenario: a hand-declared model's `reasoningEfforts` reaches the
// composer's effort pane — the levels a settings profile declares are exactly
// what the picker offers, and picking one records it with the Agent default.
// Zero model calls: declaring, describing, and switching are settings/llm
// traffic only, so there is no fixture and a stray stream would fail loud.
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import type { Browser, Page, Request } from 'playwright'
import { chromium, webkit } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed, onTestFinished } from 'vitest'
import {
  assertFixtureInventory, captureStableAria, compareOrRefreshGolden,
  launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { ZH_BROWSER_LOCALE, connectFreshWorkspaceZh, saveFailureShot } from './support.ts'

/** Starts the shipped default on this scenario's declared reasoning model. */
const OVERLAY = fileURLToPath(new URL('./declared-reasoning.overlay.yml', import.meta.url))
const SNAPSHOT_DIR = fileURLToPath(new URL('./expected/declared-reasoning', import.meta.url))
const UI_EXPECTED = fileURLToPath(new URL('./expected/declared-reasoning/ui.expected.md', import.meta.url))
const POINTER_EXPECTED = fileURLToPath(new URL('./expected/declared-reasoning/pointer-menu.expected.md', import.meta.url))
const MODE = webSnapshotMode()

describe.skipIf(MODE === 'record').each([
  { name: 'Chromium', engine: chromium },
  { name: 'WebKit', engine: webkit },
])('web e2e: declared reasoning efforts reach the composer ($name)', ({ engine }) => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({ extraOverlayPath: OVERLAY })
    // The whole reasoning offer is the profile: key = selectable level, value
    // = the wire spelling dispatch would send (`max: ultra` renames; the
    // valueless `off` means "supported, send nothing"). The route sets no
    // deployment default, so the pane leads with the provider-default entry.
    await scaffold.ctx.settings.update('llm-pi-ai', {
      providers: {
        'acme-gateway': {
          displayName: 'Acme Gateway',
          api: 'openai-completions',
          baseURL: 'https://gateway.acme.example/v1',
          models: [
            { id: 'acme-think', name: 'Acme Think' },
            { id: 'acme-swift', name: 'Acme Swift' },
            { id: 'acme-lite', name: 'Acme Lite' },
          ].map(model => ({
            ...model,
            reasoningEfforts: { off: null, high: 'high', max: 'ultra' },
          })),
        },
      },
    })
    browser = await engine.launch()
    page = await browser.newPage({ viewport: { width: 1680, height: 1000 }, locale: ZH_BROWSER_LOCALE })
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
    await connectFreshWorkspaceZh(page, scaffold.workspaceCwd)
  }, 120_000)

  afterAll(async () => {
    try {
      await browser?.close()
    } finally {
      await scaffold?.close()
    }
  })

  it('offers exactly the declared levels and records the picked one', async () => {
    onTestFailed(() => saveFailureShot(page, `web-e2e-declared-reasoning-${engine.name()}`))
    const trigger = page.getByRole('button', { name: /^选择模型/ })
    await trigger.waitFor({ timeout: 15_000 })
    const route = { provider: 'acme-gateway', model: 'acme-think' }
    const slider = page.getByRole('slider', { name: '选择推理强度' })
    expect(await trigger.getAttribute('aria-keyshortcuts')).toBe('Control+Shift+M')
    await page.locator('[data-composer-input]').first().focus()
    await page.keyboard.press('Control+Shift+m')
    await expect.poll(() => slider.evaluate(node => node === document.activeElement)).toBe(true)
    expect(await slider.getAttribute('max')).toBe('3')
    expect(await slider.getAttribute('aria-valuetext')).toBe('默认')
    await compareOrRefreshGolden(UI_EXPECTED,
      await captureStableAria(page, 'input[type="range"][aria-label="选择推理强度"]', scaffold.workspaceCwd), MODE)

    for (const [key, label, effort] of [['ArrowRight', '关闭', 'off'], ['ArrowRight', '高', 'high']] as const) {
      await page.keyboard.press(key)
      await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')
      await expect.poll(() => scaffold.ctx.agentDefaultModel.currentSelection()).toEqual({ ...route, reasoningEffort: effort })
      await page.keyboard.press('Control+Shift+m')
      expect(await slider.getAttribute('aria-valuetext')).toBe(label)
    }
    await expect.poll(() => readFile(join(scaffold.harnessHome, 'profiles', 'scaffold', 'cordis.patch.yml'), 'utf8'))
      .toContain('reasoningEffort: high')
    await page.keyboard.press('End')
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')
    await expect.poll(() => scaffold.ctx.agentDefaultModel.currentSelection()).toEqual({ ...route, reasoningEffort: 'max' })
    await trigger.click()
    expect(await slider.getAttribute('aria-valuetext')).toBe('最高')
    await page.getByRole('button', { name: /重置/ }).click()
    await expect.poll(() => scaffold.ctx.agentDefaultModel.currentSelection()).toEqual(route)
    await expect.poll(() => readFile(join(scaffold.harnessHome, 'profiles', 'scaffold', 'cordis.patch.yml'), 'utf8'))
      .not.toContain('reasoningEffort:')
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('opens from the pointer with keyboard focus and closes from the trigger in every pane', async () => {
    onTestFailed(() => saveFailureShot(page, `web-e2e-model-trigger-${engine.name()}`))
    const trigger = page.getByRole('button', { name: /^选择模型/ })
    const slider = page.getByRole('slider')
    for (const pane of ['root', 'model']) {
      await page.locator('[data-composer-input][contenteditable="true"]').focus()
      await trigger.click()
      await expect.poll(() => slider.evaluate(element => element === document.activeElement)).toBe(true)
      if (pane === 'model') {
        await page.locator('[data-model-pane="model"]').click()
        const search = page.getByRole('searchbox', { name: '搜索模型…' })
        await expect.poll(() => search.evaluate(element => element === document.activeElement)).toBe(true)
      }
      await trigger.click()
      await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')
      await expect.poll(() => trigger.evaluate(element => element === document.activeElement)).toBe(true)
    }
    expect(tripwire.pageErrors).toEqual([])
  })

  it('selects model and effort by mouse and keeps keyboard control after cancelled or rejected clicks', async () => {
    onTestFailed(() => saveFailureShot(page, `web-e2e-model-pointer-${engine.name()}`))
    let selections = 0
    const countSelection = (request: Request): void => {
      if (new URL(request.url()).pathname.endsWith('/session/selectModel')) selections++
    }
    page.on('request', countSelection)
    onTestFinished(() => { page.off('request', countSelection) })
    const trigger = page.getByRole('button', { name: /^选择模型/ })
    const menu = page.getByRole('menu')
    await trigger.click()
    await page.locator('[data-model-pane="model"]').click()
    const current = page.getByRole('menuitemradio', { name: 'Acme Think', exact: true })
    const target = page.getByRole('menuitemradio', { name: 'Acme Swift', exact: true })
    const search = page.getByRole('searchbox', { name: '搜索模型…' })
    await expect.poll(() => search.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
    expect(await search.getAttribute('aria-activedescendant')).toBe(await current.getAttribute('id'))

    // Native mousedown must not blur search and unmount the menu before click in WebKit.
    await target.getByText('Acme Swift', { exact: true }).hover()
    await page.mouse.down()
    try {
      await expect.poll(() => menu.count()).toBe(1)
      await expect.poll(() => search.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
      await page.getByText('Acme Gateway', { exact: true }).hover()
    } finally {
      await page.mouse.up()
    }
    // Later selection counts also include any request from this cancelled press.
    expect(selections).toBe(0)
    await search.press('ArrowUp')
    expect(await search.getAttribute('aria-activedescendant')).toBe(await current.getAttribute('id'))
    await search.press('ArrowDown')
    expect(await search.getAttribute('aria-activedescendant')).toBe(await target.getAttribute('id'))
    await expect.poll(() => search.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Shift+Tab')
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')

    await trigger.click()
    await page.locator('[data-model-pane="model"]').click()
    await target.getByText('Acme Swift', { exact: true }).click()
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')
    expect(selections).toBe(1)
    await expect.poll(() => scaffold.ctx.agentDefaultModel.currentSelection().model, { timeout: 10_000 })
      .toBe('acme-swift')

    await trigger.click()
    const slider = page.getByRole('slider')
    const bounds = await slider.boundingBox()
    if (bounds === null) throw new Error('Effort slider is hidden')
    const y = bounds.y + bounds.height / 2
    const route = { provider: 'acme-gateway', model: 'acme-swift' }
    await page.mouse.move(bounds.x + bounds.height / 2, y)
    await page.mouse.down()
    try {
      await page.mouse.move(bounds.x + bounds.width * 2 / 3, y, { steps: 4 })
      await expect.poll(() => slider.getAttribute('aria-valuetext')).toBe('高')
      await page.mouse.move(bounds.x + bounds.width - 2, y, { steps: 4 })
      await expect.poll(() => slider.getAttribute('aria-valuetext')).toBe('最高')
      expect(selections).toBe(1)
      expect(scaffold.ctx.agentDefaultModel.currentSelection()).toEqual(route)
    } finally {
      await page.mouse.up()
    }
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')
    expect(selections).toBe(2)
    await expect.poll(() => scaffold.ctx.agentDefaultModel.currentSelection()).toEqual({ ...route, reasoningEffort: 'max' })

    await page.route('**/api/session/selectModel', async (route) => {
      const envelope = route.request().postDataJSON() as { rpcId: string }
      await route.fulfill({
        json: {
          type: 'server-response', rpcId: envelope.rpcId,
          result: {
            ok: false,
            error: { code: 'session/writer-held', message: 'writer held', details: { sessionId: 'held-session' } },
          },
        },
      })
    }, { times: 1 })
    await trigger.click()
    await page.locator('[data-model-pane="model"]').click()
    await expect.poll(() => search.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
    expect(await search.getAttribute('aria-activedescendant')).toBe(await target.getAttribute('id'))
    await current.click()
    await page.getByRole('alert').waitFor()
    expect(selections).toBe(3)
    await compareOrRefreshGolden(POINTER_EXPECTED,
      await captureStableAria(page, '[role="group"][aria-label="模型与推理等级"]', scaffold.workspaceCwd), MODE)
    await expect.poll(() => trigger.evaluate(element => element === document.activeElement)).toBe(true)
    await page.keyboard.press('Tab')
    await expect.poll(() => search.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
    expect(await search.getAttribute('aria-activedescendant')).toBe(await target.getAttribute('id'))
    await search.press('ArrowUp')
    expect(await search.getAttribute('aria-activedescendant')).toBe(await current.getAttribute('id'))
    expect(await search.evaluate(element => element === element.ownerDocument.activeElement)).toBe(true)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')

    await trigger.click()
    await page.locator('[data-model-pane="model"]').click()
    await page.locator('[data-composer-input][contenteditable="true"]').focus()
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')
    await trigger.click()
    await page.mouse.click(0, 0)
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false')
    expect(tripwire.pageErrors).toEqual([])
  })

  it('keeps its snapshot inventory closed', async () => {
    await assertFixtureInventory(SNAPSHOT_DIR, ['ui.expected.md', 'pointer-menu.expected.md'])
  })
})
