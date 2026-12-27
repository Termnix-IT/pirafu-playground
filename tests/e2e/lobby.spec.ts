import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

// The lobby where something is amiss, or the screen is low. No GPU is needed: the pages show the still picture or
// stop before the 3D side is asked for. (With a GPU: prototypes/playground-lobby/scripts/check.mjs.)

const PREFS = 'pirafu-lobby-prefs'
const data = (page: Page, name: string) => page.locator('html').getAttribute(`data-${name}`)

test('ロビーのデータを読み込めないときは、案内と一覧へのリンクを出す', async ({ page }) => {
  await page.route('**/lobby/assets/lobby.json', (route) => route.abort())
  await page.goto('/lobby/')
  await expect(page.getByRole('heading', { name: '読込失敗' })).toBeFocused()
  await expect(page.getByRole('link', { name: '作品一覧' })).toHaveAttribute('href', '/')
  await page.unroute('**/lobby/assets/lobby.json')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '再試行' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('navigation', { name: 'ロビーのメニュー' }).getByRole('link', { name: 'ゲーム' })).toBeVisible()
})

test('ロビーのデータの中身が壊れているときも、案内を出す', async ({ page }) => {
  await page.route('**/lobby/assets/lobby.json', (route) => route.fulfill({ json: { works: null } }))
  await page.goto('/lobby/')
  await expect(page.getByRole('heading', { name: '読込失敗' })).toBeFocused()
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
  expect(await data(page, 'scene')).toBe('sky')
  expect(await data(page, 'mode')).toBe('still')
  await expect(page.getByRole('navigation', { name: 'ロビーのメニュー' }).getByRole('link', { name: 'ツール' })).toBeVisible()
  expect(failures).toEqual([])
})

test('URLで指定した値は、ほかの設定を変えても保存されない', async ({ page }) => {
  const own = { scene: 'water', quality: 'low', bgm: 'on', sfx: 'on', air: 'on' }
  const saved = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), PREFS)
  await page.addInitScript(([key, value]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, value) }, [PREFS, JSON.stringify(own)])
  await page.goto('/lobby/?quality=still&scene=cloud&sound=off#/settings')
  await expect(page.locator('html')).toHaveAttribute('data-scene', 'cloud')
  await page.getByRole('tab', { name: 'UI' }).click()
  await page.locator('input[name="motion"][value="reduce"]').check({ force: true })
  expect(await saved()).toMatchObject({ ...own, motion: 'reduce' })
  // What the visitor changes here is their own from then on, and nothing else is.
  await page.getByRole('tab', { name: '景色' }).click()
  await page.locator('input[name="scene"][value="sky"]').check({ force: true })
  await page.getByRole('tab', { name: 'サウンド' }).click()
  await page.locator('input[name="sfx"]').setChecked(true, { force: true })
  await page.locator('input[name="sfx"]').setChecked(false, { force: true })
  expect(await saved()).toMatchObject({ ...own, scene: 'sky', sfx: 'off', motion: 'reduce' })
  await page.goto('/lobby/?quality=still&bgm=off#/settings')
  await page.getByRole('tab', { name: 'サウンド' }).click()
  await expect(page.locator('input[name="bgm"]')).not.toBeChecked()
  await page.locator('input[name="air"]').setChecked(false, { force: true })
  expect(await saved()).toMatchObject({ ...own, scene: 'sky', sfx: 'off', air: 'off' })
})

test.describe('スマートフォンの横向き', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })

  test('作品名と説明とボタンがスクロールなしで見え、閉じるボタンはいつも右上にある', async ({ page }) => {
    for (const size of [{ width: 932, height: 430 }, { width: 844, height: 390 }, { width: 667, height: 375 }, { width: 568, height: 320 }]) {
      await page.setViewportSize(size)
      await page.goto('/lobby/?quality=still#/tools')
      for (const area of ['tools', 'games', 'x', 'profile', 'settings']) {
        await page.evaluate((key) => { location.hash = `#/${key}` }, area)
        await expect(page.locator('#sheet')).toHaveAttribute('data-area', area)
        const at = `${area} ${size.width}x${size.height}`
        const seen = await page.locator('#sheet').evaluate(async (sheet) => {
          await Promise.all(sheet.getAnimations({ subtree: true }).map((move) => move.finished.catch(() => {})))   // (the links slide in)
          const box = sheet.getBoundingClientRect(), close = sheet.querySelector('.close')!.getBoundingClientRect(), dock = document.querySelector('#dock')!.getBoundingClientRect()
          const shown = [...sheet.querySelectorAll('.work-title:not(.sr), .work-lead, .sheet-foot .btn, .rows a')].map((item) => item.getBoundingClientRect())
          return { count: shown.length, inside: shown.every((r) => r.top >= box.top && r.bottom <= box.bottom && r.left >= box.left && r.right <= box.right), corner: box.right - close.right < 16 && close.top - box.top < 16, free: box.bottom <= dock.top }
        })
        expect(seen, at).toEqual({ count: { tools: 3, games: 4, x: 1, profile: 3, settings: 0 }[area], inside: true, corner: true, free: true })
      }
      // The settings have the whole height between the bars.
      expect(await page.locator('.sheet-body').evaluate((element) => element.clientHeight), `${size.width}`).toBeGreaterThanOrEqual(size.height > 340 ? 200 : 120)
    }
  })

  test('作品を名前で選ぶ分類では、画像を出さない', async ({ page }) => {
    await page.goto('/lobby/?quality=still#/games')
    await expect(page.locator('.work-visual')).toBeVisible()
    await page.goto('/lobby/?quality=still#/tools/blue-archive-db')
    await expect(page.locator('.pick a[aria-current]')).toHaveText('Blue Archive DB')
    await expect(page.locator('.work-visual')).toHaveCount(0)
  })

  test('このタブに残った画質の記録が壊れていても、景色を描き続ける', async ({ page }) => {
    test.slow()   // (the sky is really drawn here: with many browsers at once its shaders take far more than 5 s)
    const failures: string[] = []
    page.on('pageerror', (error) => failures.push(error.message))
    await page.addInitScript(() => sessionStorage.setItem('pirafu-lobby-level', 'constructor'))
    await page.goto('/lobby/')
    await expect(page.locator('html')).toHaveAttribute('data-space', 'sky', { timeout: 60_000 })
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('pirafu-lobby-level')), { timeout: 60_000 }).toMatch(/^(high|standard|low)$/)
    expect(failures).toEqual([])
  })

  test('縦から横に回しても、3D空間を読み込まない', async ({ page }) => {
    const heavy: string[] = []
    page.on('request', (request) => { if (/space\.glb|\.vrm/.test(request.url())) heavy.push(request.url()) })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/lobby/')
    await expect(page.locator('html')).toHaveAttribute('data-mode', 'sky')
    await page.setViewportSize({ width: 844, height: 390 })
    await page.waitForTimeout(1000)
    expect(await data(page, 'mode')).toBe('sky')
    expect(heavy).toEqual([])
  })
})

// Everything that is written on the screens of the lobby, whole. A sentence that explains, a note, a word said twice:
// whatever is added to a screen has to be added here first.
test('画面に出る文字は、決めたものだけにする', async ({ page }) => {
  const words = () => page.evaluate(() => [...document.querySelectorAll('.ui *')]
    .filter((element) => !element.closest('.sr, svg') && element.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    .flatMap((element) => [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent!.trim()).filter(Boolean)))
  const frame = ['Pirafu2411 Playground']
  const dock = ['ゲーム', 'ツール', 'プロフィール', '設定', 'X', 'YouTube']
  const tabs = ['設定', '景色', '表示', 'UI', 'サウンド']
  const songs = ['Ocean Atelier', 'Creative Days', 'Midnight Observatory', 'Between the Worlds', 'Digital Sanctuary'].flatMap((name) => [name, '1', '2'])
  const screens: [string, string, string[]][] = [
    ['', '', []],
    ['games', '', ['ゲーム', 'DOPASWEEPER', '60秒のマインスイーパー', 'あそぶ', '詳細']],
    ['tools/blue-archive-db', '', ['ツール', 'Blue Archive DB', 'PoseRef', 'ブルアカ育成・編成・素材の個人DB', 'つかう', '詳細']],
    ['tools/poseref', '', ['ツール', 'Blue Archive DB', 'PoseRef', 'AI用ポーズ参考画像・プロンプト作成', 'つかう', '詳細']],
    ['x', '', ['X', '@Pirafu2411', 'ひらく']],
    ['youtube', '', ['YouTube', '@Pirafu2411', 'ひらく']],
    ['profile', '', ['プロフィール', 'Pirafu2411', '作品一覧', '更新履歴', 'GitHub']],
    ['lab', '', ['ラボ', '準備中']],
    ['settings', 'look', [...tabs, '空', '雲', '水面', '自動', '朝', '昼', '夕方', '夜']],
    ['settings', 'draw', [...tabs, '自動', '3D', '空', '画質', '自動', '静止画', '低', '中', '高', '住人', '散歩']],
    ['settings', 'feel', [...tabs, '背景透過', '動き', '自動', '減らす', 'UIを隠す']],
    ['settings', 'sound', [...tabs, '全体', '効果音', '環境音', 'BGM', ...songs, '非表示時再生']],
  ]
  await page.goto('/lobby/?quality=still')
  for (const [address, tab, own] of screens) {
    await page.evaluate((to) => { location.hash = `#/${to}` }, address)
    if (address) await expect(page.locator('#sheet')).toHaveAttribute('data-area', address.split('/')[0])
    if (tab) await page.locator(`#tab-${tab}`).click()
    await expect.poll(words, { message: `#/${address} ${tab}` }).toEqual([...frame, ...own, ...dock])
  }
})

test('設定は、切り替えた値を次に開いたときも保つ', async ({ page }) => {
  await page.goto('/lobby/?quality=still#/settings')
  await page.locator('#tab-feel').click()
  await page.getByRole('switch', { name: '背景透過' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-opaque', '')
  await page.locator('#tab-sound').click()
  await page.getByRole('switch', { name: '効果音' }).click()
  await page.getByRole('switch', { name: '環境音' }).click()
  await page.getByRole('switch', { name: '非表示時再生' }).click()
  await page.getByRole('button', { name: '消音' }).click()
  await page.reload()
  await page.locator('#tab-feel').click()
  await expect(page.getByRole('switch', { name: '背景透過' })).not.toBeChecked()
  await page.locator('#tab-sound').click()
  await expect(page.getByRole('switch', { name: '効果音' })).not.toBeChecked()
  await expect(page.getByRole('switch', { name: '環境音' })).toBeChecked()
  await expect(page.getByRole('switch', { name: '非表示時再生' })).toBeChecked()
  await expect(page.getByRole('button', { name: '消音' })).toHaveAttribute('aria-pressed', 'true')
})

test('スイッチになる前の設定を読み、同じ形のまま保存する', async ({ page }) => {
  const old = { opaque: true, away: 'keep', resident: 'off', roam: 'off', sfx: 'off', air: 'on', mute: 'on', quality: 'still' }
  await page.addInitScript(([key, value]) => { if (!localStorage.getItem(key)) localStorage.setItem(key, value) }, [PREFS, JSON.stringify(old)])
  await page.goto('/lobby/#/settings')
  await page.locator('#tab-feel').click()
  await expect(page.getByRole('switch', { name: '背景透過' })).not.toBeChecked()
  await page.locator('#tab-sound').click()
  await expect(page.getByRole('switch', { name: '環境音' })).toBeChecked()
  await expect(page.getByRole('switch', { name: '非表示時再生' })).toBeChecked()
  await page.getByRole('switch', { name: '効果音' }).click()
  const kept = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}'), PREFS)
  expect(kept).toMatchObject({ ...old, sfx: 'on' })
})

test('曲を読み込めなくても、BGMを流す設定は次に開くときまで残る', async ({ page }) => {
  await page.route('**/*.mp3', (route) => route.abort())
  await page.goto('/lobby/?quality=still#/settings')
  await page.locator('#tab-sound').click()
  await page.getByRole('switch', { name: 'BGM' }).click()
  await expect(page.locator('.song-now.is-failed')).toHaveText('再生失敗')
  await expect(page.getByRole('switch', { name: 'BGM' })).not.toBeChecked()
  await page.getByRole('switch', { name: '環境音' }).click()
  const bgm = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').bgm, PREFS)
  expect(await bgm()).toBe('on')
  await page.getByRole('switch', { name: 'BGM' }).click()
  await expect(page.locator('.song-now.is-failed')).toHaveText('再生失敗')
  expect(await bgm()).toBe('on')
})

test('UIを隠したまま前のページへ戻ると、UIも一緒に戻る', async ({ page }) => {
  await page.goto('/lobby/?quality=still#/settings')
  await page.locator('#tab-feel').click()
  await page.getByRole('button', { name: 'UIを隠す' }).click()
  await expect(page.locator('#restore')).toBeFocused()
  await page.goBack()
  await expect(page.locator('html')).not.toHaveAttribute('data-ui', 'hidden')
  await expect(page.locator('#sheetTitle')).toBeFocused()
  await page.locator('#tab-sound').click()
  await expect(page.locator('#panel-sound')).toBeVisible()
})

test('ページを大きく拡大した大きさでも、パネルの最後のボタンまで届く', async ({ page }) => {
  for (const size of [{ width: 320, height: 320 }, { width: 320, height: 256 }]) {
    await page.setViewportSize(size)
    for (const area of ['games', 'tools', 'settings']) {
      await page.goto(`/lobby/?quality=still#/${area}`)
      const last = area === 'settings' ? page.locator('#panel-look label').last() : page.locator('.sheet-foot .more')
      await last.scrollIntoViewIfNeeded()
      const clear = await last.evaluate((element) => { const r = element.getBoundingClientRect(); return r.top >= 0 && r.bottom <= document.querySelector('#dock')!.getBoundingClientRect().top })
      expect(clear, `${area} ${size.width}x${size.height}`).toBe(true)
    }
  }
})

test('UIを隠したあと、目のボタンでもEscキーでも元に戻せる', async ({ page }) => {
  await page.goto('/lobby/?quality=still#/settings')
  const dock = page.getByRole('navigation', { name: 'ロビーのメニュー' })
  for (const back of ['button', 'key']) {
    await page.evaluate(() => { location.hash = '#/settings' })
    await page.locator('#tab-feel').click()
    await page.getByRole('button', { name: 'UIを隠す' }).click()
    await expect(dock).toBeHidden()
    const restore = page.getByRole('button', { name: 'UIを表示' })
    await expect(restore).toBeFocused()
    if (back === 'button') await restore.click()
    else await page.keyboard.press('Escape')
    await expect(dock).toBeVisible()
    await expect(restore).toBeHidden()
  }
})

test('どの画面の幅でも、押せるものとパネルが画面からはみ出さない', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/lobby/?quality=still')
  for (const viewport of [{ width: 1280, height: 720 }, { width: 768, height: 1024 }, { width: 430, height: 932 }, { width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }, { width: 667, height: 375 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(viewport)
    for (const area of ['', 'games', 'tools', 'x', 'profile', 'updates', 'settings']) {
      await page.evaluate((to) => { location.hash = `#/${to}` }, area)
      if (area) await expect(page.locator('#sheet')).toHaveAttribute('data-area', area)
      // (what scrolls inside the panel may lie beyond its edge; the panel itself and all that is fixed may not)
      const out = await page.evaluate(() => [...document.querySelectorAll('.ui .plate, .ui a, .ui button')]
        .filter((element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !element.closest('.sheet-body, .pick, .tabs'))
        .filter((element) => { const r = element.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight })
        .map((element) => element.id || element.className))
      expect(out, `#/${area} ${viewport.width}x${viewport.height}`).toEqual([])
    }
  }
})
