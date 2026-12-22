import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

// The lobby where something is amiss, or the screen is low. No GPU is needed: the pages show the still picture or
// stop before the 3D side is asked for. (With a GPU: prototypes/playground-lobby/scripts/check.mjs.)

const PREFS = 'pirafu-lobby-prefs'
const data = (page: Page, name: string) => page.locator('html').getAttribute(`data-${name}`)

test('ロビーのデータを読み込めないときは、案内と一覧へのリンクを出す', async ({ page }) => {
  await page.route('**/lobby/assets/lobby.json', (route) => route.abort())
  await page.goto('/lobby/')
  await expect(page.getByRole('heading', { name: 'ロビーを読み込めませんでした' })).toBeFocused()
  await expect(page.locator('#intro')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '作品の一覧' })).toHaveAttribute('href', '/')
  await page.unroute('**/lobby/assets/lobby.json')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'もう一度読み込む' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('navigation', { name: 'ロビーのメニュー' }).getByRole('link', { name: 'ゲーム' })).toBeVisible()
})

test('ロビーのデータの中身が壊れているときも、案内を出す', async ({ page }) => {
  await page.route('**/lobby/assets/lobby.json', (route) => route.fulfill({ json: { works: null } }))
  await page.goto('/lobby/')
  await expect(page.getByRole('heading', { name: 'ロビーを読み込めませんでした' })).toBeFocused()
})

test('開いているシートの名前が、ページの題名に出る', async ({ page }) => {
  await page.goto('/lobby/?quality=still')
  await expect(page).toHaveTitle('ロビー | Pirafu2411 Playground')
  await page.getByRole('navigation', { name: 'ロビーのメニュー' }).getByRole('link', { name: 'プロフィール' }).click()
  await expect(page).toHaveTitle('プロフィール - ロビー | Pirafu2411 Playground')
  await page.goBack()
  await expect(page).toHaveTitle('ロビー | Pirafu2411 Playground')
  // On the sheets of the works it is the work that is open.
  await page.goto('/lobby/?quality=still#/games')
  await expect(page).toHaveTitle('DOPASWEEPER - ロビー | Pirafu2411 Playground')
})

test('保存された設定が壊れていても、初期値でロビーを開ける', async ({ page }) => {
  const failures: string[] = []
  page.on('pageerror', (error) => failures.push(error.message))
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [PREFS, JSON.stringify({ scene: 'space', time: 'dawn', view: 'vr', motion: 'zzz', quality: 'still' })])
  await page.goto('/lobby/')
  await expect(page.locator('html')).toHaveAttribute('data-ready', '')
  await expect(page.locator('#intro')).toHaveCount(0)
  expect(await data(page, 'scene')).toBe('sky')
  expect(await data(page, 'mode')).toBe('still')
  await expect(page.getByRole('navigation', { name: 'ロビーのメニュー' }).getByRole('link', { name: 'ツール' })).toBeVisible()
  expect(failures).toEqual([])
})

test.describe('スマートフォンの横向き', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })

  test('シートの本文に高さがあり、作品名と説明がスクロールなしで読める', async ({ page }) => {
    for (const size of [{ width: 844, height: 390 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(size)
      await page.goto('/lobby/?quality=still&intro=off#/tools')
      const body = page.locator('.sheet-body')
      for (const area of ['tools', 'games', 'x', 'settings', 'profile']) {
        await page.evaluate((key) => { location.hash = `#/${key}` }, area)
        await expect(page.locator('#sheet')).toHaveAttribute('data-area', area)
        expect(await body.evaluate((element) => element.clientHeight), `${area} ${size.width}`).toBeGreaterThanOrEqual(120)
        if (area !== 'tools' && area !== 'games') continue
        const inside = await body.evaluate((element) => {
          const box = element.getBoundingClientRect()
          return ['.work-title', '.work-lead'].every((name) => { const r = element.querySelector(name)!.getBoundingClientRect(); return r.top >= box.top && r.bottom <= box.bottom })
        })
        expect(inside, `${area} ${size.width}`).toBe(true)
      }
    }
  })

  test('横長のパネルでも、開発中の作品だと分かり、画面の画像を見られる', async ({ page }) => {
    await page.goto('/lobby/?quality=still&intro=off#/tools/blue-archive-db')
    const work = page.locator('.work[data-work="blue-archive-db"]')
    await expect(work.locator('.work-state')).toBeVisible()
    await expect(work.locator('.work-state')).toContainText('開発中')
    await expect(work.locator('.work-visual')).toBeVisible()
    // Held upright, the row of pictures above says both: the work does not repeat them.
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.pick .pk-meta')).toBeVisible()
    await expect(work.locator('.work-state')).toBeHidden()
    await expect(work.locator('.work-visual')).toBeHidden()
  })

  test('このタブに残った画質の記録が壊れていても、景色を描き続ける', async ({ page }) => {
    const failures: string[] = []
    page.on('pageerror', (error) => failures.push(error.message))
    await page.addInitScript(() => sessionStorage.setItem('pirafu-lobby-level', 'constructor'))
    await page.goto('/lobby/?intro=off')
    await expect(page.locator('html')).toHaveAttribute('data-space', 'sky')
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('pirafu-lobby-level'))).toMatch(/^(high|standard|low)$/)
    expect(failures).toEqual([])
  })

  test('縦から横に回しても、3D空間を読み込まない', async ({ page }) => {
    const heavy: string[] = []
    page.on('request', (request) => { if (/space\.glb|\.vrm/.test(request.url())) heavy.push(request.url()) })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/lobby/?intro=off')
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'sky')
    await page.setViewportSize({ width: 844, height: 390 })
    await page.waitForTimeout(1000)
    expect(await data(page, 'mode')).toBe('sky')
    expect(heavy).toEqual([])
  })
})
