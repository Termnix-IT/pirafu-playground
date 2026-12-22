// Drives the lobby the way a visitor would and reports what holds: loading that never blocks, the topics
// carousel, routes, keyboard, settings, the music and the seam of its loops, the still-image mode, the terminals of
// the 3D room (by pointer and by keyboard), the resident of the room, her two settings and what becomes of the lobby
// when she cannot be fetched, and what a phone downloads.
// Start the dev server first (npm run dev), then:  node scripts/check.mjs [--url http://127.0.0.1:5175/] [--only pc|tablet|context|phone|intro]
// Exits with 1 if any check fails. Do not edit sources while it runs.
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { measureFloor, sights, stroll, misfits, judgeStroll } from './floor.mjs'
import { PLACES, DAIS } from '../src/space/places.js'
import { ACTS, createRoam } from '../src/space/roam.js'
import { STEP, voiceOf, createFootsteps } from '../src/footsteps.js'
import { createBeat, createPace, putsOff } from '../src/pace.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(here, '..', '..', '..', 'package.json'))
const { chromium } = require('@playwright/test')
const args = process.argv.slice(2)
const url = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://127.0.0.1:5175/'
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null

let failed = 0
function check(name, ok, detail = '') { if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`) }
// (--autoplay-policy: a browser that is driven lets every page sound at once; this one asks for the visitor's doing
// first, as the browsers of visitors do)
const launchArgs = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=document-user-activation-required']
let browser = null
for (const channel of [undefined, 'chrome', 'msedge']) {
  try { browser = await chromium.launch({ args: launchArgs, ...(channel ? { channel } : {}) }); break } catch { continue }
}
if (!browser) throw new Error('No Chromium-based browser found. Run "npm run browser:install" at the repository root.')
const space = (page) => page.evaluate(() => document.documentElement.dataset.space)
const settled = (page) => page.waitForFunction(() => ['ready', 'sky', 'still', 'failed', 'none'].includes(document.documentElement.dataset.space) && 'ready' in document.documentElement.dataset, null, { timeout: 180000 })
const active = (page) => page.evaluate(() => document.activeElement?.id ?? '')
const hash = (page) => page.evaluate(() => location.hash)
const topicIndex = (page) => page.evaluate(() => [...document.querySelectorAll('.tp-slide')].findIndex((s) => s.classList.contains('is-on')))
// The settings are spread over tabs: the tab that holds a control is opened before the control is used.
const openTabOf = (page, selector) => page.evaluate((sel) => { const panel = document.querySelector(sel).closest('[role="tabpanel"]'); if (panel?.hidden) document.getElementById(panel.getAttribute('aria-labelledby')).click() }, selector)
const choose = async (page, name, value) => { const sel = `input[name="${name}"][value="${value}"]`; await openTabOf(page, sel); await page.locator(sel).check({ force: true }) }
const clearPrefs = (page) => page.evaluate(() => { localStorage.clear(); sessionStorage.clear() })
// The signs of the room's terminals are buttons. They may take the focus only while the room is on screen with
// nothing over it: this asks each of them to take it, and says whether one did.
const signsReachable = (page) => page.evaluate(() => [...document.querySelectorAll('#tags button')].some((b) => { b.focus(); return document.activeElement === b }))
const signsNamed = (page) => page.getByRole('navigation', { name: '部屋の端末' }).count()

// ------------------------------------------------------------------ PC
if (!only || only === 'pc') {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  // nothing may be fetched from another site: the lobby shows X and YouTube as links, never as content of theirs
  const foreign = []
  page.on('request', (r) => { if (!/^(?:data|blob):/.test(r.url()) && new URL(r.url()).origin !== new URL(url).origin) foreign.push(r.url()) })
  // The two links out are followed below. No request of any tab leaves this machine: the two accounts are answered
  // by a stand-in, and anything else that asks for another site is refused and counted.
  const ACCOUNTS = ['https://x.com/Pirafu2411', 'https://www.youtube.com/@Pirafu2411']
  const stray = []
  await context.route((to) => /^https?:$/.test(to.protocol) && to.origin !== new URL(url).origin, (route) => {
    if (ACCOUNTS.includes(route.request().url())) return route.fulfill({ contentType: 'text/html', body: '<title>stand-in</title>' })
    stray.push(route.request().url())
    return route.abort()
  })

  // loading never blocks: the UI is there and usable before the room is
  await page.goto(`${url}?intro=off&t=12.5&scene=sky#/`, { waitUntil: 'commit' })
  await page.waitForSelector('.dock a')
  // (the dev server puts the styles in by script, some time after the page is there, and the signs are hidden with a
  // delay of 0.2 s, which a page busy with the room may stretch: until then they are as a page without styles has them)
  await page.waitForFunction(() => getComputedStyle(document.getElementById('tags')).visibility === 'hidden', null, { timeout: 5000 }).catch(() => {})
  const early = await space(page)
  const before = await page.evaluate(() => { const signs = [...document.querySelectorAll('#tags button')]; return { space: document.documentElement.dataset.space ?? '', signs: signs.length, took: signs.filter((b) => { b.focus(); return document.activeElement === b }).length } })
  check('before the room is drawn, the signs of its terminals cannot take the focus', before.space !== 'ready' && before.signs === 4 && before.took === 0, JSON.stringify(before))
  await page.click('#dock-games')
  await page.waitForSelector('#sheet.is-in .work-title')
  check('a work can be opened while the room is still loading', early !== 'ready' && await page.locator('.sheet-foot .btn.primary').isVisible(), `space was "${early}"`)
  await page.keyboard.press('Escape')
  await settled(page)
  await page.waitForTimeout(1200)
  check('the room loads', await space(page) === 'ready')
  check('the still is hidden once the room is drawn', await page.evaluate(() => getComputedStyle(document.getElementById('backdrop')).visibility === 'hidden' && getComputedStyle(document.getElementById('gl')).opacity === '1'))
  check('the loading note is gone', !(await page.locator('#spaceNote').isVisible()))

  // layout and wording
  check('the site name appears once', await page.getByText('Pirafu2411 Playground', { exact: true }).count() === 1)
  check('the lobby is labelled in Japanese', await page.locator('#topicsTitle').textContent() === '最新トピック' && await page.locator('#updatesTitle').textContent() === '更新情報'
    && (await page.locator('.dock a').allTextContents()).join() === 'ゲーム,ツール,X（新しいタブで開きます）,YouTube（新しいタブで開きます）,プロフィール,設定')
  const dock = await page.locator('.dock').boundingBox()
  check('the dock touches the bottom edge', Math.abs(dock.y + dock.height - 1080) < 0.5, `bottom ${dock.y + dock.height}`)
  check('no blur, glow or shadow on the UI', await page.evaluate(() => [...document.querySelectorAll('.ui *, .restore, .tag')].every((el) => {
    const s = getComputedStyle(el)
    return s.backdropFilter === 'none' && s.filter === 'none' && s.textShadow === 'none' && (s.boxShadow === 'none' || s.boxShadow.includes('inset'))
  })))
  check('one latest update, with a way to the history', await page.locator('.upd-latest').count() === 1 && await page.locator('.updates li').count() === 0 && await page.locator('.updates .more').getAttribute('href') === '#/updates')

  // 最新トピック
  const slides = await page.locator('.tp-slide').count()
  check('topics: every banner is one link holding one image', slides >= 2 && await page.evaluate(() => [...document.querySelectorAll('.tp-slide')].every((a) => a.tagName === 'A' && a.children.length === 1 && a.querySelector('img').alt.length > 0 && a.getAttribute('aria-label').includes('：'))))
  check('topics: the heading stands outside the banner', await page.evaluate(() => !document.querySelector('.tp-view').contains(document.getElementById('topicsTitle')) && !document.getElementById('topicsTitle').closest('.tp')))
  check('the headings and the carousel controls are plain marks on the room, with no slab drawn under them', await page.evaluate(() => ['#topicsTitle', '#updatesTitle', '.tp-bar'].every((s) => { const el = document.querySelector(s); return !el.querySelector(':scope > .frame') && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)' })))
  check('topics: the banner stands in from the left edge, in line with its heading and its marks', await page.evaluate(() => {
    const left = (s) => document.querySelector(s).getBoundingClientRect().left
    const banner = left('.tp-view')
    return banner >= 24 && Math.abs(left('#topicsTitle') - banner) <= 1 && Math.abs(left('.tp-dots i') - banner) <= 1
      && Math.abs(document.querySelector('.tp-step:last-child .icon').getBoundingClientRect().right - document.querySelector('.tp-view').getBoundingClientRect().right) <= 2
  }))
  check('updates: heading and the way to the history share one row above the slab; date and text share one row inside it', await page.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect()
    const head = box('.upd-head'), title = box('#updatesTitle'), more = box('.updates .more'), slab = box('.upd-slab'), date = box('.upd-latest time'), text = box('.upd-latest span')
    return more.left > title.right && more.bottom <= slab.top + 8 && head.bottom <= slab.top && text.left > date.right && Math.abs(text.top - date.top) < 8 && slab.height <= 44
  }))
  check('updates: the slab still reaches the right edge of the screen', await page.evaluate(() => document.querySelector('.upd-slab').getBoundingClientRect().right >= innerWidth - 1))
  check('topics: one mark per banner', await page.locator('.tp-dots button').count() === slides)
  check('topics: only the banner on show can be reached', await page.evaluate(() => [...document.querySelectorAll('.tp-slide')].filter((s) => !s.inert).length === 1))
  await page.mouse.move(960, 560)
  const first = await topicIndex(page)
  await page.waitForTimeout(9200)
  const turned = await topicIndex(page)
  check('topics: turns by itself', turned !== first, `${first} -> ${turned}`)
  await page.hover('.tp-view')
  await page.waitForTimeout(9200)
  check('topics: stays put under the pointer', await topicIndex(page) === turned)
  await page.mouse.move(960, 560)
  await page.click('#tpPause')
  await page.waitForTimeout(400)
  await page.mouse.move(960, 560)
  await page.waitForTimeout(9200)
  check('topics: stays put after pause', await topicIndex(page) === turned && (await page.locator('#tpPause').getAttribute('aria-label')).includes('再開'))
  await page.click('#tpPause')
  await page.focus('.tp-slide.is-on')
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(700)
  check('topics: arrow keys turn it and focus follows', await topicIndex(page) === (turned + 1) % slides && await page.evaluate(() => document.activeElement.classList.contains('is-on')))
  await page.waitForTimeout(9200)
  check('topics: stays put while it has keyboard focus', await topicIndex(page) === (turned + 1) % slides)
  await page.click('.tp-dots li:nth-child(1) button')
  await page.waitForTimeout(700)
  check('topics: a mark jumps to its banner', await topicIndex(page) === 0 && await page.locator('.tp-dots li:nth-child(1) button').getAttribute('aria-current') === 'true')
  const target = await page.locator('.tp-slide.is-on').getAttribute('href')
  await page.click('.tp-slide.is-on')
  await page.waitForTimeout(500)
  check('topics: the whole banner leads to its topic', await hash(page) === target, target)
  await page.keyboard.press('Escape')

  // keyboard: open an area from the dock, come back with Escape
  await page.focus('#dock-games')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  check('Enter on the dock opens the area', await hash(page) === '#/games' && await page.locator('#sheet').isVisible())
  check('focus moves to the sheet heading', await active(page) === 'sheetTitle')
  check('the lobby cards are inert behind a sheet', await page.evaluate(() => document.getElementById('lobby').inert))
  check('the dock marks the current area', await page.locator('#dock-games').getAttribute('aria-current') === 'page')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check('Escape returns to the lobby', await hash(page) === '#/' && !(await page.locator('#sheet').isVisible()))
  check('focus returns to the dock entry', await active(page) === 'dock-games')

  // X and YouTube: links out of the site. A new tab, said so, marked with an arrow, and never the current page
  for (const [key, name, href] of [['x', 'X', 'https://x.com/Pirafu2411'], ['youtube', 'YouTube', 'https://www.youtube.com/@Pirafu2411']]) {
    const link = page.locator(`#dock-${key}`)
    check(`the dock's ${name} is a real link to the account, in a new tab`, await link.evaluate((a) => a.tagName === 'A' && a.target === '_blank' && a.relList.contains('noopener')) && await link.getAttribute('href') === href)
    check(`the dock's ${name} says that it opens a new tab, and shows it with an arrow`, await link.textContent() === `${name}（新しいタブで開きます）` && await link.locator('.icon').isVisible())
    await page.focus('#dock-games')
    for (let i = 0; i < 6 && await active(page) !== `dock-${key}`; i++) await page.keyboard.press('Tab')
    const [tab] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter')])
    await tab.waitForLoadState().catch(() => {})
    check(`Enter on the dock's ${name} opens the account in a new tab and leaves the lobby as it was`, tab.url() === href && await hash(page) === '#/' && await space(page) === 'ready' && !(await page.locator('#sheet').isVisible()) && await page.locator('.dock a[aria-current]').count() === 0)
    await tab.close()
  }

  // choosing areas faster than the camera travels
  for (const key of ['games', 'tools', 'games', 'profile', 'tools']) { await page.click(`#dock-${key}`); await page.waitForTimeout(120) }
  await page.waitForTimeout(1600)
  check('quick changes of area end on the last one', await hash(page) === '#/tools' && await page.locator('#sheetTitle > span').textContent() === 'ツール' && await page.locator('.work-title').isVisible())
  await page.click('.pick a:not([aria-current])')
  await page.waitForTimeout(500)
  const shown = await page.locator('.work').getAttribute('data-work')
  check('the terminal shows the work that is open', await page.evaluate((id) => window.__lobby.debug.room.terms.tool.shown.includes(id), shown), shown)
  await page.keyboard.press('Escape')

  // a work can be reached by its address alone
  await page.goto(`${url}?intro=off&t=12.5&scene=sky#/tools/poseref`)
  await settled(page)
  check('a work opens from its URL', await page.locator('.work-title').textContent() === 'PoseRef')
  const launch = page.locator('.sheet-foot .btn.primary')
  check('the main action opens the real work in a new tab', await launch.getAttribute('href') === 'https://pirafu-poseref.pages.dev' && await launch.getAttribute('target') === '_blank' && (await launch.getAttribute('rel')).includes('noopener'))
  check('the main action stands out from the side one', await page.evaluate(() => {
    const [main, side] = [document.querySelector('.sheet-foot .btn.primary'), document.querySelector('.sheet-foot .btn.quiet')]
    return main.getBoundingClientRect().width > side.getBoundingClientRect().width * 1.5 && Number(getComputedStyle(main).fontWeight) > Number(getComputedStyle(side).fontWeight)
  }))
  check('with the room on, the sheet leaves the key visual to the terminal', !(await page.locator('.work-visual').isVisible()))
  // Lab and Media left the dock for X and YouTube. Their addresses still open, as the empty lists they always were
  for (const [key, label] of [['lab', 'ラボ'], ['media', 'メディア']]) {
    await page.goto(`${url}?intro=off&t=12.5#/${key}`)
    await settled(page)
    check(`the old address #/${key} still opens its list, which says it is empty`, await page.locator('#sheetTitle > span').textContent() === label && await page.locator('.empty').count() === 1 && await page.locator('.dock a[aria-current]').count() === 0)
  }
  // the notes on the two accounts, which the terminals of the room open
  for (const [key, cap, go, href] of [['x', 'Xのアカウント', 'Xをひらく', 'https://x.com/Pirafu2411'], ['youtube', 'YouTubeのチャンネル', 'YouTubeをひらく', 'https://www.youtube.com/@Pirafu2411']]) {
    await page.goto(`${url}?intro=off&t=12.5#/${key}`)
    await settled(page)
    const out = page.locator('.sheet-foot .btn.primary')
    check(`#/${key} says whose account it is and leads out in a new tab`, await page.locator('.who-cap').textContent() === cap && await page.locator('.who-name').textContent() === '@Pirafu2411' && await out.locator('.go-label').textContent() === go
      && await out.getAttribute('href') === href && await out.getAttribute('target') === '_blank' && (await out.getAttribute('rel')).includes('noopener'))
    check(`#/${key} marks no entry of the dock as the current page`, await page.locator('.dock a[aria-current]').count() === 0)
  }
  await page.goto(`${url}?intro=off&t=12.5#/updates`)
  await settled(page)
  check('the history has every update', await page.locator('.upd-list li').count() >= 10 && await page.locator('#sheetTitle').textContent() === '更新履歴')


  // the settings are tabs: the arrow keys move between them, and only the chosen tab's controls are shown
  await page.goto(`${url}?intro=off#/settings`)
  await settled(page)
  await page.focus('#tab-look')
  await page.keyboard.press('ArrowRight')
  check('settings: arrow keys move between the tabs', await active(page) === 'tab-draw' && await page.locator('#panel-draw').isVisible() && !(await page.locator('#panel-look').isVisible()) && await page.locator('#tab-draw').getAttribute('aria-selected') === 'true')
  await page.keyboard.press('End')
  check('settings: End goes to the last tab', await active(page) === 'tab-sound' && await page.locator('#bgmVolume').isVisible() && !(await page.locator('#hideUi').isVisible()))
  check('settings: the pictures of the scenes are the view out of the window', await page.evaluate(() => [...document.querySelectorAll('img[data-scene]')].length === 3 && [...document.querySelectorAll('img[data-scene]')].every((img) => /-t\.webp$/.test(img.getAttribute('src')))))
  // settings
  await page.goto(`${url}?intro=off#/settings`)
  await settled(page)
  await choose(page, 'scene', 'cloud')
  await page.waitForTimeout(1900)
  check('the scene setting changes the window view', (await page.locator('#barSky').textContent()).includes('雲') && await page.evaluate(() => window.__lobby.debug.S.scene) === 1)
  await choose(page, 'time', 'night')
  await page.waitForTimeout(800)
  check('the time setting changes the phase', await page.evaluate(() => document.documentElement.dataset.phase) === 'night')
  await choose(page, 'opaque', 'on')
  check('the UI can be made opaque', await page.evaluate(() => 'opaque' in document.documentElement.dataset))
  await choose(page, 'quality', 'low')
  await page.waitForTimeout(600)
  check('quality: a chosen level is used as it is', await page.evaluate(() => window.__lobby.stage.level) === 'low' && await page.evaluate(() => !window.__lobby.debug.S.auto))
  await choose(page, 'quality', 'still')
  await page.waitForTimeout(1300)
  check('quality: the still-image mode stops the 3D and shows the still', await space(page) === 'still' && await page.evaluate(() => getComputedStyle(document.getElementById('gl')).opacity === '0' && document.getElementById('still').naturalWidth > 0 && !document.getElementById('backdrop').hidden))
  const drawn = await page.evaluate(async () => { const before = window.__lobby.debug.renderer.info.render.frame; await new Promise((r) => setTimeout(r, 600)); return window.__lobby.debug.renderer.info.render.frame - before })
  check('quality: nothing is drawn in the still-image mode', drawn === 0, `${drawn} frames`)
  await page.click('#dock-tools')
  await page.waitForTimeout(500)
  check('quality: works stay within reach in the still-image mode', await page.locator('.sheet-foot .btn.primary').isVisible() && await page.locator('.pick a[aria-current] .pk-thumb').isVisible())
  await page.click('#dock-settings')
  await choose(page, 'quality', 'auto')
  await page.waitForTimeout(1500)
  check('quality: back to 3D without loading it again', await space(page) === 'ready')
  // The automatic level leaves out 40 frames, then looks at 60 together, and waits for neither longer than they
  // would take at just under 30 a second (src/pace.js): tried here on frames that are made up, each given as the
  // milliseconds since the one before.
  {
    // the frames at which the level went down, counted from 1, and the milliseconds gone by then
    const downs = (frames, judge = createPace()) => { const at = []; let ms = 0; frames.forEach((took, i) => { ms += took; if (judge.frame(took)) at.push([i + 1, Math.round(ms)]) }); return at }
    const steady = (took, n) => Array.from({ length: n }, () => took)
    // the way it was judged before, by frames alone
    const byFrames = () => {
      let n = 0, slow = 0, settle = 0
      return { frame(took) {
        if (settle < 40) { settle += 1; return false }
        n += 1; if (took > 24) slow += 1
        if (n < 60) return false
        const down = slow > 36; n = 0; slow = 0; if (down) settle = 0
        return down
      } }
    }
    const quick = downs(steady(16.7, 1200)), half = downs(steady(33.4, 199))
    check('quality: the automatic level stays at a steady 60 frames a second, and at 30 a second it goes down after a hundred frames, as it always did',
      quick.length === 0 && half.length === 1 && half[0][0] === 100, JSON.stringify({ quick, half }))
    // frames of a machine between 30 and 60 a second, none longer than 35 ms but a halt now and then: on time or
    // late by turns of chance, late ones a third to two thirds of all, alone or in runs
    let seed = 20261213
    const chance = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
    const runs = []
    for (const p of [0.34, 0.4, 0.45, 0.5, 0.55, 0.6, 0.66]) for (const stay of [p, 0.85]) {
      let was = false
      const turn = p * (1 - stay) / (1 - p)
      runs.push(Array.from({ length: 3600 }, (_, i) => { was = chance() < (was ? stay : turn); return i % 900 === 899 ? 180 : was ? 31 + chance() * 3 : 15.5 + chance() * 2.4 }))
    }
    const same = runs.every((frames) => JSON.stringify(downs(frames)) === JSON.stringify(downs(frames, byFrames())))
    const stepped = runs.filter((frames) => downs(frames).length).length
    check('quality: a machine whose frames take 35 ms or less each (30 a second or more) is judged on the very frames it was before', same && stepped > 3 && stepped < runs.length, `${runs.length} runs of a minute or so, the level went down in ${stepped}`)
    // (what the bound in time costs: two seconds of slow frames are enough, where 60 frames were waited for)
    const spell = [...steady(16.7, 40), ...steady(60, 35), ...steady(16.7, 25)]
    check('quality: two seconds of slow frames among quick ones take the level down, which by frames alone they did not', JSON.stringify(downs(spell).map(([n]) => n)) === '[75]' && downs(spell, byFrames()).length === 0, JSON.stringify(downs(spell)))
    const slow = downs(steady(79, 100)), slower = downs(steady(200, 20)), crawl = downs(steady(2400, 10)), short = downs(steady(2400, 9))
    check('quality: a slower machine is found out within four seconds, whether it draws 13 frames a second or 5, where it used to take a hundred frames; a second step takes as long again',
      slow.length === 2 && slow[0][1] > 2500 && slow[0][1] < 4000 && slow[1][1] - slow[0][1] > 2500 && slow[1][1] - slow[0][1] < 4000 && slower.length === 1 && slower[0][1] > 2500 && slower[0][1] <= 4000 && downs(steady(79, 99), byFrames()).length === 0,
      JSON.stringify({ slow, slower }))
    check('quality: frames that take seconds each take the level down after ten of them, not after a hundred', crawl.length === 1 && crawl[0][0] === 10 && short.length === 0, JSON.stringify({ crawl, short }))
    const halt = downs([...steady(16.7, 100), 1500, ...steady(16.7, 200)])
    const halts = downs([...steady(16.7, 60), 450, 450, 450, ...steady(16.7, 200)])
    const mixed = downs(Array.from({ length: 600 }, (_, i) => (i % 2 ? 33.4 : 16.7)))
    const mostly = downs(Array.from({ length: 600 }, (_, i) => (i % 3 ? 33.4 : 16.7)))
    check('quality: one long halt among frames that come in time does not take the level down, nor do three in a row, nor late frames that are half of all; two late frames in three do',
      halt.length === 0 && halts.length === 0 && mixed.length === 0 && mostly.length > 0 && mostly[0][0] === 100, JSON.stringify({ halt, halts, mixed, mostly: mostly.slice(0, 2) }))
    // (what is not a time between two frames is passed over: the frames around it are judged as without it)
    const odd = downs([...steady(33.4, 70), NaN, 0, -40, ...steady(33.4, 30)])
    check('quality: a time that is none (nothing, less than nothing, not a number) is passed over', odd.length === 1 && odd[0][0] === 103, JSON.stringify(odd))

    // A display of another beat, made up: the browser calls once a beat (`at`: at other times), and passes over
    // the beats at which the page is still busy with a frame (`cost` ms each; `round`: with times rounded to 1 ms,
    // as some browsers give them). The loop is gone through as stage.js goes through it at the full rate: the beat
    // is taken from the callbacks, a callback is passed over or a frame drawn, and a frame drawn is judged. `old`:
    // as it was before, by the time since the frame before alone. `from`: the frames are counted from then on.
    const shown = (hz, { cost = 0, round = false, old = false, seconds = 10, at = null, from = 0 } = {}) => {
      const beat = 1000 / hz, beatOf = createBeat(), judge = createPace()
      let drawn = 0, late = 0, went = 0, lastDraw = -1000, busy = 0
      for (let n = 1; ; n++) {
        const real = at ? at(n) : n * beat
        if (real >= seconds * 1000) break
        if (real < busy) continue
        const now = round ? Math.floor(real) : real
        const known = old ? 0 : beatOf.at(now), since = now - lastDraw
        if (putsOff(since, 60, known)) { beatOf.rest(); continue }
        lastDraw = now; busy = real + cost
        if (real >= from) { drawn += 1; if (since > 24) late += 1 }
        if (judge.frame(since)) went += 1
      }
      return { perSecond: Math.round(drawn * 1000 / (seconds * 1000 - from)), late: Math.round(late * 100 / drawn), went }
    }
    const at75 = shown(75), was75 = shown(75, { old: true })
    check('pacing: on a display of 75 Hz every callback is drawn, none of the frames is late, and the level is kept; as it was, every other one was drawn, each of them late, and the level went down',
      at75.perSecond === 75 && at75.late === 0 && at75.went === 0 && was75.perSecond < 40 && was75.late === 100 && was75.went > 0, JSON.stringify({ at75, was75 }))
    const own = [74, 75, 80, 83, 85, 86].map((hz) => [hz, shown(hz)])
    const alike = [50, 60, 72, 88, 90, 100, 120, 144, 165, 240, 360].map((hz) => [hz, shown(hz), shown(hz, { old: true })])
    check('pacing: displays of 74 to 86 Hz are drawn at their own rate, and all others as often as they were; on none of them is a frame late',
      own.every(([hz, now]) => now.perSecond === hz && now.late === 0 && now.went === 0) && alike.every(([, now, was]) => now.perSecond === was.perSecond && now.late === 0 && now.went === 0),
      JSON.stringify({ own: own.map(([hz, now]) => [hz, now.perSecond]), same: alike.map(([hz, now, was]) => [hz, now.perSecond, was.perSecond]) }))
    // (times rounded to 1 ms: 13.3 ms is given as 13 or 14, 12.5 ms as 12 or 13. Passed over there, the frames of
    // a display of 84 to 86 Hz are 23 to 24 ms apart: drawn at either rate, none is late.)
    const rounded = [72, 75, 80, 83].map((hz) => [hz, shown(hz, { round: true })])
    const roundedNear = [84, 85, 86].map((hz) => shown(hz, { round: true }))
    const roundedAlike = [60, 90, 120, 144, 165, 240].map((hz) => [hz, shown(hz, { round: true }), shown(hz, { round: true, old: true })])
    check('pacing: with times rounded to 1 ms, displays of 72 to 83 Hz are drawn at their own rate too, no frame is late on one of 84 to 86 Hz, and faster ones are drawn as often as they were',
      rounded.every(([hz, now]) => now.perSecond === hz && now.late === 0 && now.went === 0) && roundedNear.every((now) => now.late === 0 && now.went === 0)
        && roundedAlike.every(([, now, was]) => now.perSecond === was.perSecond && now.went === 0),
      JSON.stringify({ rounded: rounded.map(([hz, now]) => [hz, now.perSecond]), near: roundedNear.map((now) => now.perSecond), same: roundedAlike.map(([hz, now, was]) => [hz, now.perSecond, was.perSecond]) }))
    // (a frame is late by the time since the frame before alone, as ever: no machine is let off that was not)
    const weak = [[75, 20], [240, 30], [165, 19], [120, 26]].map(([hz, cost]) => [shown(hz, { cost }), shown(hz, { cost, old: true })])
    check('pacing: a machine that takes too long over a frame goes down a level all the same, as soon as it did, on displays of 75, 240, 165 and 120 Hz',
      weak.every(([now, was]) => now.late === 100 && now.went > 0 && now.went === was.went), JSON.stringify(weak.map(([now]) => now)))
    // The window is moved from a display of 80 Hz to one of 90 Hz after three seconds, every callback being drawn
    // till then: the beat is found anew from the callbacks after a frame, which come sooner than it was taken for.
    const moved = shown(80, { at: (n) => (n <= 240 ? n * 12.5 : 3000 + (n - 240) * 1000 / 90), from: 4000 })
    // A display of 75 Hz whose callbacks come unevenly, 12.1 and 14.6 ms apart by turns.
    const uneven = shown(75, { at: (n) => n * 1000 / 75 - (n % 2 ? 1.233 : 0), from: 1000 })
    check('pacing: moved to a display of 90 Hz from one of 80 Hz, the room is drawn 45 times a second as on that display ever; and on a display of 75 Hz whose callbacks come unevenly every one is drawn, none late',
      moved.perSecond === 45 && moved.late === 0 && uneven.perSecond === 75 && uneven.late === 0 && uneven.went === 0, JSON.stringify({ moved, uneven }))
    // the beat of the display: [ms since the callback before, whether nothing is drawn at this one]
    const beatFrom = (steps) => { const of = createBeat(); let t = 1000, beat = 0; for (const [gone, rest] of steps) { t += gone; beat = of.at(t); if (rest) of.rest() } return Math.round(beat * 100) / 100 }
    const run = (gone, rest, n) => Array.from({ length: n }, () => [gone, rest])
    const beatsSeen = {
      first: [beatFrom(run(16.7, true, 2)), beatFrom(run(16.7, true, 3))],
      drawn: beatFrom([...run(4.17, true, 10), ...run(12.5, false, 200)]),
      lateOnce: beatFrom([...run(16.7, true, 8), [33.4, true], ...run(16.7, true, 3)]),
      rounded: beatFrom(Array.from({ length: 30 }, (_, i) => [Math.floor((i + 1) * 13.333) - Math.floor(i * 13.333), true])),
      outOfStep: [beatFrom([...run(13.33, true, 8), [8.33, true], ...run(13.33, true, 3)]), beatFrom([...run(13.33, true, 8), ...run(13.33, false, 5), [8.33, false], ...run(13.33, false, 5)])],
      slower: [beatFrom([...run(4.17, true, 20), ...run(13.33, true, 6)]), beatFrom([...run(4.17, true, 20), ...run(13.33, true, 7)])],
      faster: [beatFrom([...run(13.33, true, 20), ...run(4.17, true, 2)]), beatFrom([...run(12.5, true, 8), [11.11, false]]), beatFrom([...run(12.5, true, 8), ...run(11.11, false, 2)]), beatFrom([...run(12.5, true, 8), ...run(12.2, false, 9)])],
    }
    check('pacing: the beat of the display is taken from the callbacks at which nothing was drawn, and from those after a frame that come sooner than it: it is known after two of them, not lengthened by frames drawn or by a callback that is late for once, not shortened by one out of step, given to the ms where times are rounded, and follows the window to a slower display within eight of them and to a faster one in two',
      JSON.stringify(beatsSeen) === JSON.stringify({ first: [0, 16.7], drawn: 4.17, lateOnce: 16.7, rounded: 13, outOfStep: [13.33, 13.33], slower: [4.17, 13.33], faster: [4.17, 12.5, 11.11, 12.5] }), JSON.stringify(beatsSeen))
    check('pacing: where the beat is taken for longer than it is, no frame is drawn before its time; and a callback is passed over as ever at rest, and while the beat is not known',
      putsOff(8.33, 60, 16.67) && putsOff(12.5, 60, 16.67) && !putsOff(16.67, 60, 16.67) && !putsOff(13.33, 60, 13.33) && !putsOff(12, 60, 12) && putsOff(13.33, 60, 0) && putsOff(11.36, 60, 11.36) && putsOff(10.7, 60, 12.2) && putsOff(20, 30, 13.33) && !putsOff(0.1, 1000, 0))
  }
  await choose(page, 'motion', 'reduce')
  check('motion can be reduced', await page.evaluate(() => document.documentElement.dataset.motion) === 'reduce')
  await choose(page, 'view', 'sky')
  await page.waitForTimeout(900)
  check('the display mode can drop to the sky alone', await space(page) === 'sky')
  check('settings are remembered', await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('pirafu-lobby-prefs')); return p.scene === 'cloud' && p.motion === 'reduce' && p.view === 'sky' }))
  await page.goto(`${url}?intro=off#/`)
  await settled(page)
  const still = await topicIndex(page)
  await page.mouse.move(960, 560)
  await page.waitForTimeout(9200)
  check('topics: no turning by itself with reduced motion', await topicIndex(page) === still && !(await page.locator('#tpPause').isVisible()))
  await clearPrefs(page)

  // the music: silent, and not even downloaded, until the visitor turns it on; then it follows the settings
  const tunes = []
  // (the short sounds and the air are MP3 files as well: ui-*.mp3, boot-*.mp3, air-*.mp3; they are checked further down)
  const noises = []
  page.on('request', (r) => { if (/\/(?:ui|boot|air|step)-[^/]*\.mp3$/.test(r.url())) noises.push(r.url()); else if (/\.mp3$/.test(r.url())) tunes.push(r.url()) })
  const noisesOf = (kind) => noises.filter((u) => u.includes(`/${kind}-`)).length
  const music = () => page.evaluate(() => document.documentElement.dataset.bgm)
  const sounding = () => page.waitForFunction(() => document.documentElement.dataset.bgm === 'playing', null, { timeout: 10000 }).then(() => true, () => false)
  const lit = () => page.locator('#barBgm').getAttribute('aria-pressed')
  await page.goto(`${url}?intro=off#/`)
  await settled(page)
  check('music: off at first, and none of it is downloaded', await music() === 'off' && await lit() === 'false' && tunes.length === 0)
  await page.click('#barBgm')
  check('music: the switch of the title bar starts the first track', await sounding() && await lit() === 'true' && tunes.length > 0 && tunes.every((u) => u.includes('ocean-atelier-1')), tunes.join(' '))
  await page.click('#dock-settings')
  await openTabOf(page, '#bgmVolume')
  // (how far the list of tracks is below the switch of the music: the panel itself may have been scrolled)
  const songsBelow = () => page.evaluate(() => document.querySelector('.songs').getBoundingClientRect().top - document.querySelector('input[name="bgm"]').closest('.fld').getBoundingClientRect().top)
  const songsAt = await songsBelow()
  await choose(page, 'track', 'creative-days-2')
  await page.waitForFunction(() => document.getElementById('bgmNow').textContent.includes('Creative Days 2'), null, { timeout: 10000 }).catch(() => {})
  check('music: a track chosen in the settings is the one that plays', await music() === 'playing' && tunes.at(-1).includes('creative-days-2') && (await page.locator('#bgmNow').textContent()).includes('Creative Days 2'))
  await page.locator('#bgmVolume').fill('25')
  check('music: the level is kept', await page.evaluate(() => JSON.parse(localStorage.getItem('pirafu-lobby-prefs')).volume) === 25)
  await choose(page, 'bgm', 'off')
  check('music: turned off in the settings, the switch of the title bar goes out too', await music() === 'off' && await lit() === 'false')
  check('music: nothing in the settings moves when it starts or stops', Math.abs(await songsBelow() - songsAt) < 0.5)
  // the track that is chosen already, pressed while the music is off, starts it as any other track does
  await page.locator('input[name="track"][value="creative-days-2"]').click({ force: true })
  check('music: the chosen track, pressed while the music is off, starts it', await sounding() && await lit() === 'true')
  await choose(page, 'bgm', 'off')
  // a track is chosen while the music is off: it plays
  await choose(page, 'track', 'midnight-observatory-1')
  check('music: choosing a track turns the music on', await sounding() && await page.evaluate(() => document.getElementById('settings').elements.bgm.value) === 'on')
  // the next visit: the browser lets no page start sound by itself, so the music waits for the first press
  const asked = tunes.length
  await page.reload()
  await settled(page)
  check('music: kept for the next visit, and held back until the page is touched', await music() === 'waiting' && await lit() === 'true' && tunes.length === asked && (await page.locator('#bgmNow').textContent()).includes('押すと') && await page.locator('#bgmNow svg').count() === 1)
  await page.click('#sheetTitle')
  check('music: the first press starts it', await sounding() && tunes.at(-1).includes('midnight-observatory-1') && await page.locator('#bgmNow svg').count() === 0)
  // a track that cannot be read: the music goes off again, and the settings say why
  await openTabOf(page, '#bgmVolume')
  const heard = errors.length
  await page.route(/\.mp3$/, (route) => route.abort())
  await choose(page, 'track', 'digital-sanctuary-2')
  await page.waitForFunction(() => document.documentElement.dataset.bgm === 'failed', null, { timeout: 10000 }).catch(() => {})
  check('music: a track that cannot be read turns the music off and says so', await music() === 'failed' && await lit() === 'false' && (await page.locator('#bgmNow').textContent()).includes('読み込めません') && await page.locator('#bgmNow svg').count() === 1)
  await page.unroute(/\.mp3$/)
  // the browser's own complaint about the track that was kept from it is expected, and no error of the page
  for (let i = errors.length - 1; i >= heard; i -= 1) if (/Failed to load resource/.test(errors[i])) errors.splice(i, 1)
  await page.goto(`${url}?intro=off&bgm=off#/`)
  await settled(page)
  check('music: a checking URL can keep it silent', await music() === 'off' && await lit() === 'false')
  await clearPrefs(page)

  // The music goes round without a seam. A track is played from memory, and goes back from the end of its loop to
  // its start (bgm/tracks.json). ?bgm=seam makes it begin 8 seconds before that, so that the jump comes soon.
  const loops = JSON.parse(await readFile(path.join(here, '..', 'bgm', 'tracks.json'), 'utf8')).loops
  const probe = () => page.evaluate(() => window.__lobby.bgm.probe())
  const opening = loops['ocean-atelier-1']
  // (without the resident: her steps, which she also makes turning where she stands, keep the sound going after the
  // music is turned off)
  await page.goto(`${url}?intro=off&bgm=seam&character=off#/`)
  await settled(page)
  const fetched = tunes.length
  await page.click('#barBgm')
  await sounding()
  const begun = await probe()
  const frames = (seconds) => seconds * begun.sampleRate
  check('loop: the track is played from memory, between the two moments of its loop, each on a whole sample',
    begun.held === 'ocean-atelier-1' && begun.voice?.loop === true && Math.abs(begun.voice.loopStart - opening.start) < 1 / begun.sampleRate && Math.abs(begun.voice.loopEnd - opening.end) < 1 / begun.sampleRate
    && [begun.voice.loopStart, begun.voice.loopEnd].every((t) => Math.abs(frames(t) - Math.round(frames(t))) < 1e-6), JSON.stringify(begun))
  check('loop: the browser decodes the file to the length it was cut to (0.1 s past the end of the loop)', Math.abs(begun.voice.duration - (opening.end + 0.1)) < 0.03, `${begun.voice.duration.toFixed(4)} s, loop ends at ${opening.end}`)
  check('loop: the track is not held at a higher rate than the files have (a higher rate takes more memory)', begun.sampleRate <= 48000, `${begun.sampleRate} Hz`)
  check('loop: ?bgm=seam begins shortly before the end of the loop', begun.voice.at > opening.end - 8.1 && begun.voice.at < opening.end)
  const round = await page.waitForFunction((start) => { const at = window.__lobby.bgm.probe().voice?.at; return at >= start && at < start + 3 }, opening.start, { timeout: 12000 }).then(() => true, () => false)
  check('loop: at the end of the loop the playing goes on from its start, with nothing fetched again', round && await music() === 'playing' && tunes.length === fetched + 1, JSON.stringify((await probe()).voice))
  // a track that is silent for a while is let go of, and fetched again when the music goes on, from where it was
  const paused = (await probe()).voice.at
  await page.click('#barBgm')
  await page.waitForTimeout(21500)
  const idle = await probe()
  check('loop: 20 seconds after the music is turned off, the decoded track is let go of', idle.held === null && idle.voice === null && idle.context === 'suspended', JSON.stringify(idle))
  await page.click('#barBgm')
  const again = await sounding() && await probe()
  check('loop: turned on again, the track is fetched again and goes on from where it was', again && tunes.length === fetched + 2 && again.voice.at >= paused && again.voice.at < paused + 3, `${paused.toFixed(2)} -> ${again && again.voice.at.toFixed(2)}`)
  await page.click('#barBgm')
  // The jump itself, as this browser decodes each file: the file is played into memory from half a second before
  // the end of its loop, the way the lobby plays it, and what comes out is measured. This is done at 48 kHz, the
  // rate of the files, whatever the rate of this machine's sound is, so that the samples are those of the files.
  //   after   after the jump the samples are those at the start of the loop, as they are in the file
  //   same    how far the sound before the jump is from the sound before the start of the loop (dB against the music)
  //   step    the step from the last sample before the jump to the first after it, against the steps from one sample
  //           to the next that the music makes around it (1 = their 99th percentile)
  const seams = await page.evaluate(async ({ loops, rate }) => {
    const out = {}
    for (const [id, loop] of Object.entries(loops)) {
      const data = await (await fetch(window.__lobby.TUNES[`../bgm/${id}.mp3`])).arrayBuffer()
      const offline = new OfflineAudioContext(2, rate, rate)
      const buffer = await offline.decodeAudioData(data)
      const S = Math.round(loop.start * rate), E = Math.round(loop.end * rate), half = Math.round(rate / 2), near = Math.round(rate * 0.09)
      const source = new AudioBufferSourceNode(offline, { buffer, loop: true, loopStart: S / rate, loopEnd: E / rate })
      source.connect(offline.destination)
      source.start(0, (E - half) / rate)
      const played = await offline.startRendering()
      let after = 0, apart = 0, music = 0, step = 0
      const steps = []
      for (let c = 0; c < 2; c += 1) {
        const o = played.getChannelData(c), b = buffer.getChannelData(c)
        for (let i = 0; i < near; i += 1) after = Math.max(after, Math.abs(o[half + i] - b[S + i]))
        for (let i = 1; i <= near; i += 1) { apart += (o[half - i] - b[S - i]) ** 2; music += b[S - i] ** 2 }
        step = Math.max(step, Math.abs(o[half] - o[half - 1]))
        for (let i = half - 2400; i < half + 2400; i += 1) if (i !== half) steps.push(Math.abs(o[i] - o[i - 1]))
      }
      steps.sort((x, y) => x - y)
      out[id] = { seconds: buffer.duration, after, same: 10 * Math.log10(apart / music), step: step / steps[Math.floor(steps.length * 0.99)] }
    }
    return out
  }, { loops, rate: 48000 })
  const told = Object.entries(seams).map(([id, m]) => `${id}: same ${m.same.toFixed(1)} dB, step ${m.step.toFixed(2)}, ${m.seconds.toFixed(3)} s`).join('; ')
  check('loop: after the jump, every track plays the very samples at the start of its loop', Object.values(seams).every((m) => m.after < 1e-6), Object.entries(seams).map(([id, m]) => `${id} ${m.after.toExponential(1)}`).join(' '))
  check('loop: every file is cut for its loop (decoded, it ends 0.1 s past the end of the loop)', Object.entries(seams).every(([id, m]) => Math.abs(m.seconds - (loops[id].end + 0.1)) < 0.03))
  check('loop: before the jump every track sounds as it does before the start of its loop (20 dB under the music or less apart)', Object.values(seams).every((m) => m.same < -20), told)
  check('loop: the jump makes no step larger than the music makes from one sample to the next', Object.values(seams).every((m) => m.step <= 1))
  await clearPrefs(page)

  // The short sounds and the air (src/audio.js, sfx.js, ambient.js). What sounded is read from the lobby itself:
  // nothing here listens.
  const sounds = JSON.parse(await readFile(path.join(here, '..', 'sound', 'sounds.json'), 'utf8'))
  const sounded = () => page.evaluate(() => ({ audio: window.__lobby.audio.probe(), sfx: window.__lobby.sfx.probe(), air: window.__lobby.air.probe() }))
  const toldSince = async (count) => (await sounded()).sfx.told.slice(count).map((t) => t.name)
  const near = (a, b, by = 0.02) => Math.abs(a - b) <= by
  noises.length = 0
  await page.goto(`${url}?intro=off&t=12.5&scene=sky#/`)
  await settled(page)
  await page.waitForFunction(() => window.__lobby?.sfx.probe().ready.filter((name) => name.startsWith('ui-')).length >= 12, null, { timeout: 10000 }).catch(() => {})
  let now = await sounded()
  // (the steps of the resident are among the short sounds, and are fetched when she has come into the room)
  check('sound: the sounds of the controls are on at first and fetched once the lobby is at rest; the air is off and not fetched',
    now.sfx.on && now.sfx.ready.filter((name) => name.startsWith('ui-')).length === Object.keys(sounds.ui).length && !now.air.on && noisesOf('ui') === Object.keys(sounds.ui).length && noises.every((u) => /\/(?:ui|step)-/.test(u)), `${noises.length} files`)
  check('sound: nothing has sounded before the visitor does anything', now.sfx.told.length === 0 && now.audio.holds.length === 0)
  await page.click('#dock-games')
  await page.waitForTimeout(400)
  now = await sounded()
  check('sound: opening a sheet is heard, and the camera setting off with it', now.audio.context === 'running' && now.sfx.told.some((t) => t.name === 'ui-open') && now.sfx.told.some((t) => t.name === 'ui-camera') && now.sfx.told.filter((t) => t.kind === 'ui').every((t) => t.rate === 1), now.sfx.told.map((t) => t.name).join(' '))
  let count = now.sfx.told.length
  await page.click('#dock-tools')
  await page.waitForTimeout(300)
  check('sound: going on to another page is heard as that', (await toldSince(count)).includes('ui-nav'))
  count = (await sounded()).sfx.told.length
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check('sound: closing the sheet is heard as that', (await toldSince(count)).includes('ui-close'))
  // a key held down, a pointer run along the dock: the same sound does not pile up, and a few sounds stay a few
  count = (await sounded()).sfx.told.length
  const burst = await page.evaluate(() => { const { sfx } = window.__lobby; for (let i = 0; i < 10; i += 1) sfx.ui('tick'); for (const role of ['nav', 'open', 'close', 'item', 'confirm', 'change', 'on', 'off', 'out', 'hover']) sfx.ui(role); return sfx.probe() })
  check('sound: the same sound asked for ten times at once sounds once', burst.told.slice(count).filter((t) => t.name === 'ui-tick').length === 1)
  check('sound: no more than six of them sound at a time', burst.ui <= 6, `${burst.ui}`)
  // in the key of the music while it plays
  await page.click('#dock-settings')
  await page.waitForTimeout(700)
  await choose(page, 'track', 'creative-days-1')
  await sounding()
  count = (await sounded()).sfx.told.length
  await page.click('#tab-look')
  await page.waitForTimeout(200)
  const tuned = (await sounded()).sfx.told.slice(count).filter((t) => t.kind === 'ui')
  check('sound: while the music plays, the sounds are moved into its key', tuned.length > 0 && tuned.every((t) => near(t.rate, 2 ** (sounds.keys['creative-days-1'] / 12), 1e-6)), tuned.map((t) => `${t.name} ${t.rate.toFixed(4)}`).join(' '))
  await choose(page, 'bgm', 'off')
  // the levels and the switches of the settings
  await page.locator('#sfxVolume').fill('35')
  await page.locator('#masterVolume').fill('80')
  now = await sounded()
  check('sound: the levels follow their sliders and are kept', near(now.audio.levels.sfx, 0.35, 1e-9) && near(now.audio.levels.master, 0.8, 1e-9) && await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('pirafu-lobby-prefs')); return p.volSfx === 35 && p.volMaster === 80 }))
  await choose(page, 'mute', 'on')
  check('sound: muted, everything is silent and nothing else changes', (await sounded()).audio.levels.master === 0 && (await sounded()).sfx.on)
  await choose(page, 'mute', 'off')
  await choose(page, 'sfx', 'off')
  count = (await sounded()).sfx.told.length
  await page.click('#tab-draw')
  await page.click('#dock-games')
  await page.waitForTimeout(300)
  check('sound: turned off, the controls say nothing', (await toldSince(count)).length === 0 && !(await sounded()).sfx.on)
  // the air: fetched when it is turned on, mixed by the hour and the view, and the hum only at a terminal
  await page.click('#dock-settings')
  await page.waitForTimeout(700)
  noises.length = 0
  await choose(page, 'air', 'on')
  await page.waitForFunction(() => Object.keys(window.__lobby.air.probe().layers).length >= 2, null, { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(5000)
  now = await sounded()
  const db = (x) => 10 ** (x / 20)
  check('air: turned on, the sea and the wind are fetched and go round between the moments of their loops',
    ['sea', 'wind'].every((name) => near(now.air.layers[name]?.loopStart, sounds.air[name].loop.start, 1e-4) && near(now.air.layers[name].loopEnd, sounds.air[name].loop.end, 1e-4) && near(now.air.layers[name].duration, sounds.air[name].loop.end + sounds.air[name].loop.start, 0.03))
    && !now.air.layers.hum && noisesOf('air') === 2 && now.audio.holds.includes('air'), JSON.stringify(now.air.layers))
  check('air: by day under the open sky the wind is nearer than the sea', near(now.air.layers.sea.gain, db(-8), 0.01) && near(now.air.layers.wind.gain, db(0), 0.02) && near(now.air.layers.sea.cut, 8000, 80), JSON.stringify(now.air.layers))
  // (the next visit, at another hour and with another view: the air is on from the start, and begins with the first press)
  noises.length = 0
  await page.goto(`${url}?intro=off&t=22&scene=water#/`)
  await settled(page)
  await page.click('#dock-games')
  await page.waitForFunction(() => window.__lobby.air.probe().layers.hum, null, { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(6000)
  now = await sounded()
  check('air: over the water at night the sea is nearer, and everything quieter and duller', now.air.phase === 'night' && near(now.air.layers.sea?.gain, db(-7), 0.01) && near(now.air.layers.wind?.gain, db(-16), 0.01) && near(now.air.layers.sea?.cut, 2500, 30), JSON.stringify(now.air.layers))
  check('air: at a terminal of the room its hum is there, fetched when it is first needed', now.air.near && near(now.air.layers.hum?.gain, db(-4), 0.02) && noisesOf('air') === 3, `${JSON.stringify(now.air.layers.hum)} ${noisesOf('air')} files`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(4000)
  check('air: away from the terminal the hum is gone', !(await sounded()).air.near && (await sounded()).air.layers.hum.gain < 0.01)
  // out of sight: everything stops, and is back with the page; or goes on, if the visitor chose so
  const sight = (hidden) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }, hidden)
  await sight(true)
  await page.waitForTimeout(1200)
  now = await sounded()
  check('sound: out of sight, the sound stops', now.audio.away && now.audio.context === 'suspended', JSON.stringify(now.audio))
  await sight(false)
  await page.waitForTimeout(600)
  now = await sounded()
  check('sound: back in sight, it goes on', !now.audio.away && now.audio.context === 'running' && near(now.air.layers.sea.gain, db(-7), 0.02))
  await page.click('#dock-settings')
  await page.waitForTimeout(700)
  await choose(page, 'away', 'keep')
  await sight(true)
  await page.waitForTimeout(1200)
  now = await sounded()
  check('sound: asked to keep going out of sight, it does', !now.audio.away && now.audio.context === 'running')
  await sight(false)
  await choose(page, 'air', 'off')
  await page.waitForTimeout(1200)
  now = await sounded()
  check('air: turned off, it is let go of', !now.air.on && Object.keys(now.air.layers).length === 0 && !now.audio.holds.includes('air'))
  check('sound: the switches are kept', await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('pirafu-lobby-prefs')); return p.sfx === 'off' && p.air === 'off' && p.away === 'keep' && p.mute === 'off' }))
  await clearPrefs(page)
  noises.length = 0
  await page.goto(`${url}?intro=off&sound=off#/`)
  await settled(page)
  await page.waitForTimeout(2000)
  check('sound: a checking URL can keep every sound silent, and then none is fetched', !(await sounded()).sfx.on && noises.length === 0 && await music() === 'off')
  await clearPrefs(page)

  // The steps of the resident (src/footsteps.js). She sets off when her time at a place is up; here it is made to be
  // up, and what her feet did on that walk is set beside what sounded.
  {
    const law = (heard) => voiceOf(heard)
    const one = { side: 'left', stride: 1, far: STEP.near, aside: 0 }
    check('steps: a step is half as loud at twice the distance and no louder from nearer than its nearest, a short one is quieter, her two feet differ, and it is heard on the side she is on',
      near(law({ ...one, far: STEP.near * 2 }).gain, law(one).gain / 2, 1e-9) && near(law({ ...one, far: 1 }).gain, law(one).gain, 1e-9) && law({ ...one, stride: 0 }).gain < law(one).gain
      && law(one).rate < law({ ...one, side: 'right' }).rate && law({ ...one, aside: -1 }).pan < 0 && law({ ...one, aside: 1 }).pan > 0 && law(one).pan === 0, JSON.stringify(STEP))
    // (which of the sounds: asked of the lobby's own choosing, with a player that refuses some of them)
    const chosen = []
    let refuses = false
    const chooser = createFootsteps({ sfx: { play(name) { if (!refuses) chosen.push(name); return !refuses }, rouse() {}, warm() {} }, list: sounds.step })
    for (let i = 0; i < 600; i += 1) { refuses = i % 7 > 3; chooser.step(one) }
    check('steps: none that is heard is one of the two heard before it, whatever was refused in between, and every sound of the list comes up',
      chosen.length > 300 && chosen.every((name, i) => name !== chosen[i - 1] && name !== chosen[i - 2]) && new Set(chosen).size === Object.keys(sounds.step).length, `${chosen.length} heard, ${new Set(chosen).size} sounds`)
    noises.length = 0
    await page.goto(`${url}?intro=off&t=12.5&scene=sky&seed=11#/`)
    await settled(page)
    const there = await page.waitForFunction(() => window.__lobby?.debug.character?.shown && window.__lobby.sfx.probe().ready.filter((name) => name.startsWith('step-')).length >= 5, null, { timeout: 120000 }).then(() => true, () => false)
    check('steps: they are fetched when she has come into the room', there && noisesOf('step') === Object.keys(sounds.step).length, `${noisesOf('step')} files`)
    // one walk of hers: where each foot came down as the camera has it, and what sounded meanwhile
    const walkOf = () => page.evaluate(async () => {
      const { debug: d, sfx, audio } = window.__lobby, c = d.character
      const wait = (ms) => new Promise((done) => { setTimeout(done, ms) })
      const at = new d.THREE.Vector3(), feet = []
      const off = c.body.on((what, s) => {
        if (what !== 'step') return
        c.object.parent.localToWorld(c.body.foot(s.side, at)).applyMatrix4(d.camera.matrixWorldInverse)
        feet.push({ side: s.side, stride: s.stride, far: at.length(), aside: at.x / Math.hypot(at.x, at.z), t: performance.now() / 1000 })
      })
      const since = audio.probe().context === null ? -1 : audio.context().currentTime
      c.manner.still = true
      c.roam.state.more = true
      c.roam.state.until = c.roam.clock
      let walked = false, during = null
      for (let i = 0; i < 600; i += 1) {
        await wait(100)
        if (c.roam.state.name === 'walk') { walked = true; during = audio.probe().context }
        if (walked && c.roam.state.name === 'stay' && !c.body.moving) break
      }
      await wait(1500)
      off()
      c.manner.still = false
      return { walked, feet, during, told: sfx.probe().told.filter((t) => t.kind === 'step' && t.at >= since), to: c.roam.state.at }
    })
    const silent = await walkOf()
    check('steps: before the visitor has done anything she walks in silence, and no sound is started for her', silent.walked && silent.feet.length >= 4 && silent.told.length === 0 && (await sounded()).audio.context === null, `${silent.feet.length} footfalls to ${silent.to}, ${silent.told.length} heard`)
    // (the visitor does something: the page may sound from now on)
    await page.click('#dock-settings')
    await page.waitForTimeout(500)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)
    // standing, for longer than the sound stays up with nothing to do
    const stood = await page.evaluate(async () => {
      const { debug: d, sfx, audio } = window.__lobby, c = d.character
      let feet = 0
      const off = c.body.on((what) => { if (what === 'step') feet += 1 })
      const since = audio.context().currentTime
      c.manner.still = true
      c.roam.state.until = c.roam.clock + 1e6
      await new Promise((done) => { setTimeout(done, 14000) })
      off()
      return { feet, heard: sfx.probe().told.filter((t) => t.kind === 'step' && t.at >= since).length, context: audio.probe().context }
    })
    check('steps: standing still she makes none, and the sound comes to rest', stood.feet === 0 && stood.heard === 0 && stood.context === 'suspended', JSON.stringify(stood))
    const heard = await walkOf()
    const apart = heard.told.length === heard.feet.length ? heard.feet.map((f, i) => {
      const t = heard.told[i], v = law(f)
      // (late: from her foot coming down to the sound being begun, by the clock of the page; and the same between
      // the steps by the clock of the sound, which says when each is heard)
      return { db: Math.abs(20 * Math.log10(t.gain / v.gain)), pan: Math.abs(t.pan - v.pan), rate: Math.abs(t.rate / v.rate - 1), late: Math.max(Math.abs(t.when / 1000 - f.t), Math.abs((t.at - heard.told[0].at) - (f.t - heard.feet[0].t))) }
    }) : []
    const most = (key) => Math.max(...apart.map((a) => a[key]))
    const levels = heard.told.map((t) => 20 * Math.log10(t.gain))
    const said = `${heard.feet.length} footfalls to ${heard.to}, ${heard.told.length} heard, ${Math.min(...levels).toFixed(1)} to ${Math.max(...levels).toFixed(1)} dB, from ${Math.min(...heard.feet.map((f) => f.far)).toFixed(1)} to ${Math.max(...heard.feet.map((f) => f.far)).toFixed(1)} m; furthest from her feet: ${apart.length ? `${(most('late') * 1000).toFixed(0)} ms, ${most('db').toFixed(2)} dB` : 'not counted'}`
    check('steps: on her way every footfall is heard once, as it comes down, with the sound set going again for her first step', heard.walked && heard.feet.length >= 4 && apart.length === heard.feet.length && most('late') < 0.06 && heard.during === 'running', said)
    check('steps: each is as loud as her distance and the length of the step have it, on the side she is on, both feet in turn', apart.length > 0 && most('db') <= STEP.vary + 1e-6 && most('pan') < 1e-6 && most('rate') <= STEP.rate + 1e-6 && ['left', 'right'].every((side) => heard.feet.some((f) => f.side === side)), said)
    check('steps: none is the sound of the step before it, nor of the one before that', heard.told.length >= 4 && heard.told.every((t, i) => t.name !== heard.told[i - 1]?.name && t.name !== heard.told[i - 2]?.name), heard.told.map((t) => t.name.slice(5)).join(''))
    await page.evaluate(() => window.__lobby.sfx.set(false))
    const muted = await walkOf()
    check('steps: with the sounds of the controls off, she walks in silence', muted.walked && muted.feet.length >= 4 && muted.told.length === 0, `${muted.feet.length} footfalls, ${muted.told.length} heard`)
    await clearPrefs(page)
  }

  // hiding the UI
  await page.goto(`${url}?intro=off&t=18.2&scene=cloud#/settings`)
  await settled(page)
  await openTabOf(page, '#hideUi')
  await page.click('#hideUi')
  await page.waitForTimeout(900)
  check('the UI hides and leaves one way back', await page.evaluate(() => document.getElementById('ui').inert) && await active(page) === 'restore')
  check('with the UI hidden, the signs of the terminals cannot take the focus', !(await signsReachable(page)) && await signsNamed(page) === 0 && await active(page) === 'restore')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check('Escape brings the UI back', await page.evaluate(() => !document.getElementById('ui').inert && document.getElementById('restore').hidden))

  // the terminals of the room lead to the same places as the dock
  await page.goto(`${url}?intro=off&t=12.5&scene=sky#/`)
  await settled(page)
  await page.waitForTimeout(2000)
  await page.mouse.move(960, 400)
  await page.mouse.move(420, 690, { steps: 8 })
  await page.waitForTimeout(700)
  check('a terminal shows its label on hover', await page.locator('.tag.is-on').count() === 1)
  await page.mouse.click(420, 690)
  await page.waitForTimeout(400)
  check('clicking the terminal opens its area', await hash(page) === '#/games')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check('closing it gives the focus back to the sign of that terminal', await active(page) === 'term-games')
  // closed with the pointer, the sign has the focus but stays down, as nothing else shows a focus the pointer made;
  // the next key brings it up, and the terminal lights with it
  await page.waitForTimeout(1800)   // the camera is back at its place
  await page.mouse.click(420, 690)
  await page.waitForTimeout(400)
  await page.locator('#sheetClose').click()
  await page.waitForTimeout(400)
  const sign = () => page.evaluate(() => ({ focus: document.activeElement.id, up: document.querySelectorAll('.tag.is-on, .tag:has(:focus-visible)').length, lit: window.__lobby.debug.S.hover }))
  const quiet = await sign()
  await page.keyboard.press('Shift')
  await page.waitForTimeout(300)
  const keyed = await sign()
  const brought = quiet.focus === 'term-games' && quiet.up === 0 && quiet.lit === null && keyed.focus === 'term-games' && keyed.up === 1 && keyed.lit === 'game'
  check('closed with the pointer, the sign takes the focus without showing; a key then brings it up and lights the terminal', brought, brought ? '' : JSON.stringify({ quiet, keyed }))
  await page.evaluate(() => document.activeElement.blur())
  // the terminals of X and YouTube: found where the room draws them, not at a place written down here
  const screenOf = (key) => page.evaluate((key) => {
    const { room, camera } = window.__lobby.debug
    const v = room.terms[key].center.clone().project(camera)
    return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]
  }, key)
  for (const [term, key, name, cap] of [['experiment', 'x', 'X', 'Xのアカウント'], ['media', 'youtube', 'YouTube', 'YouTubeのチャンネル']]) {
    await page.waitForTimeout(1800)   // the camera is back at its place
    await page.mouse.move(960, 400)
    await page.mouse.move(...await screenOf(term), { steps: 8 })
    await page.waitForTimeout(700)
    const at = await screenOf(term)   // the view leans a little towards the pointer
    await page.mouse.move(...at)
    await page.waitForTimeout(300)
    const tag = page.locator('.tag.is-on .tag-area')
    const tagged = await tag.count() === 1 ? await tag.textContent() : null
    await page.mouse.click(...at)
    await page.waitForTimeout(400)
    check(`the terminal of ${name} shows its label and opens the note on the account, not the service`, tagged === name && await hash(page) === `#/${key}` && await page.locator('.who-cap').textContent() === cap, `label "${tagged}", ${await hash(page)}`)
    await page.keyboard.press('Escape')
  }
  // their screens: a standby picture drawn by the room. A dark ground with light drawing on it, not an empty canvas
  const standby = await page.evaluate(() => Object.values(window.__lobby.debug.room.terms).map((t) => {
    const d = t.canvas.getContext('2d').getImageData(0, 0, t.canvas.width, t.canvas.height).data
    let light = 0, dark = 0
    for (let i = 0; i < d.length; i += 4) { if (d[i] > 220 && d[i + 1] > 215 && d[i + 2] > 195) light++; else if (d[i] < 60 && d[i + 1] < 70 && d[i + 2] < 110) dark++ }
    return { key: t.key, standby: t.standby, light: light / (d.length / 4), dark: dark / (d.length / 4) }
  }))
  const pictured = (key, kind) => standby.some((s) => s.key === key && s.standby === kind && s.light > 0.005 && s.dark > 0.3)
  check('the terminals of X and YouTube show a standby screen of their own', pictured('experiment', 'x') && pictured('media', 'youtube') && standby.filter((s) => s.standby).length === 2, JSON.stringify(standby.filter((s) => s.standby).map((s) => [s.key, +s.light.toFixed(3), +s.dark.toFixed(2)])))

  // the same four terminals by keyboard: the sign of each is a button, in a group of its own between the cards and the dock
  await page.mouse.move(960, 400)
  await page.waitForTimeout(1800)   // the camera is back at its place
  const SIGNS = [['game', 'games', 'ゲーム', 'Games'], ['tool', 'tools', 'ツール', 'Tools'], ['experiment', 'x', 'X', 'X'], ['media', 'youtube', 'YouTube', 'YouTube']]
  const signs = page.getByRole('navigation', { name: '部屋の端末' })
  const named = await Promise.all(SIGNS.map(([, key, label]) => signs.getByRole('button', { name: new RegExp(`^${label} .+ ひらく$`) }).evaluateAll((found, id) => found.length === 1 && found[0].id === id && found[0].tagName === 'BUTTON', `term-${key}`)))
  check('every terminal has a real button whose name says which terminal it is', await signs.getByRole('button').count() === 4 && named.every(Boolean), (await signs.getByRole('button').evaluateAll((all) => all.map((b) => b.innerText.replace(/\s+/g, ' ')))).join(' / '))
  // Tab goes through them from left to right as they stand in the room, after the cards and before the dock
  const leftToRight = (await Promise.all(SIGNS.map(async ([term, key]) => [(await screenOf(term))[0], `term-${key}`]))).sort((a, b) => a[0] - b[0]).map(([, id]) => id)
  await page.focus('#dock-games')
  const backwards = []
  for (let i = 0; i < 5; i++) { await page.keyboard.press('Shift+Tab'); backwards.push(await page.evaluate(() => (document.activeElement.closest('#lobby') ? 'cards' : document.activeElement.id))) }
  check('Shift+Tab from the dock goes back through the terminals, right to left, and then into the cards', backwards.join() === [...leftToRight].reverse().concat('cards').join(), backwards.join())
  for (const id of leftToRight) {
    const [term, , , name] = SIGNS.find(([, key]) => `term-${key}` === id)
    await page.keyboard.press('Tab')
    await page.waitForTimeout(350)
    const seen = await page.evaluate((term) => {
      const b = document.activeElement, tag = b.closest('.tag'), r = b.getBoundingClientRect(), s = getComputedStyle(b)
      return {
        id: b.id, shown: !!tag && getComputedStyle(tag).opacity === '1', ring: s.outlineStyle === 'solid' && parseFloat(s.outlineWidth) >= 2,
        inside: r.left >= 6 && r.top >= 6 && r.right <= innerWidth - 6 && r.bottom <= innerHeight - 6,
        onTop: b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)),
        lit: window.__lobby.debug.S.hover === term, shownSigns: document.querySelectorAll('.tag:has(:focus-visible)').length,
      }
    }, term)
    const reached = seen.id === id && seen.shown && seen.ring && seen.inside && seen.onTop && seen.lit && seen.shownSigns === 1
    check(`Tab reaches the terminal of ${name}: its sign shows with a focus ring, whole and over everything else, and the terminal lights up`, reached, reached ? '' : JSON.stringify(seen))
  }
  await page.keyboard.press('Tab')
  check('after the last terminal, Tab goes on to the dock', await active(page) === 'dock-games')
  // Enter and Space do what a click on the terminal does; Escape closes and gives the focus back to the sign
  for (const [term, key, label, name] of SIGNS) {
    for (const press of ['Enter', 'Space']) {
      await page.focus('#dock-games')
      for (let i = 0; i < 4 && await active(page) !== `term-${key}`; i++) await page.keyboard.press('Shift+Tab')
      await page.keyboard.press(press)
      await page.waitForTimeout(450)
      const opened = { hash: await hash(page), sheet: await page.locator('#sheet.is-in').isVisible() && await page.locator('#sheetTitle > span').textContent() === label, focus: await active(page), camera: await page.evaluate(() => window.__lobby.debug.S.sel), signs: await signsReachable(page) || await signsNamed(page) > 0 }
      await page.keyboard.press('Escape')
      await page.waitForTimeout(350)
      const closed = { hash: await hash(page), sheet: await page.locator('#sheet').isVisible(), focus: await active(page), ring: await page.evaluate(() => document.activeElement.matches(':focus-visible')) }
      const both = opened.hash === `#/${key}` && opened.sheet && opened.focus === 'sheetTitle' && opened.camera === term && !opened.signs
        && closed.hash === '#/' && !closed.sheet && closed.focus === `term-${key}` && closed.ring
      check(`${press} on the sign of ${name} opens the terminal as a click on it does, and Escape gives the focus back to the sign`, both, both ? '' : JSON.stringify({ opened, closed }))
    }
  }
  // with motion reduced the camera does not travel: it is at the terminal at once, as it is for a click
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(1500)
  const cameraAt = () => page.evaluate(() => window.__lobby.debug.camera.position.toArray())
  const home = await cameraAt()
  await page.focus('#dock-games')
  for (let i = 0; i < 4 && await active(page) !== 'term-games'; i++) await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(250)
  const soon = await cameraAt()
  await page.waitForTimeout(1200)
  const later = await cameraAt()
  const jumped = await hash(page) === '#/games' && Math.hypot(...soon.map((v, i) => v - home[i])) > 1 && Math.hypot(...soon.map((v, i) => v - later[i])) < 1e-4
  check('with reduced motion, a terminal opened by keyboard has the camera there at once', jumped, jumped ? '' : JSON.stringify({ home, soon, later }))
  await page.keyboard.press('Escape')
  await page.emulateMedia({ reducedMotion: null })

  // shadows: an edge as wide on the floor at every quality level, on a map no larger than 2048
  const shadowOf = (level) => page.evaluate(async (level) => {
    window.__lobby.debug.room.setQuality(level)
    const { shadow } = window.__lobby.debug.scene.getObjectsByProperty('isDirectionalLight', true)[0]
    return { map: shadow.mapSize.x, edge: shadow.radius * (shadow.camera.right - shadow.camera.left) / shadow.mapSize.x }
  }, level)
  const edges = [await shadowOf('high'), await shadowOf('standard'), await shadowOf('low')]
  const taps = await page.evaluate(() => Number(/for \( int i = 0; i < (\d+); i \+\+ \) shadow \+= texture\( shadowMap/.exec(window.__lobby.debug.THREE.ShaderChunk.shadowmap_pars_fragment)?.[1] ?? 0))
  check('the shadow filter of three.js reads the map more often than the stock one, which reads it 5 times', taps > 5, `${taps} times`)
  check('shadows are as soft at every quality level', edges.every((e) => Math.abs(e.edge - edges[0].edge) < 1e-6 && e.edge > 0.08 && e.map <= 2048), JSON.stringify(edges))
  await page.evaluate(() => window.__lobby.debug.room.setQuality(window.__lobby.stage.level))
  // screens at night: a white picture stays under the level where the tone mapping presses light colours into one white
  await page.goto(`${url}?intro=off&t=22&scene=sky#/`)
  await settled(page)
  await page.mouse.move(960, 400)
  await page.waitForTimeout(1500)
  const white = await page.evaluate(() => { const { room, renderer } = window.__lobby.debug; return Math.max(...Object.values(room.terms).filter((t) => t.shown || t.standby).map((t) => t.mat.color.r)) * renderer.toneMappingExposure })
  check('at night a screen is not driven into white', white > 0.6 && white <= 1.0, white.toFixed(2))
  // (roam=off: she stays where she arrives, so that she can be looked at standing; her strolls are checked below)
  await page.goto(`${url}?intro=off&t=12.5&scene=sky&roam=off#/`)
  await settled(page)

  // the resident of the room: she comes after the room, stands on its floor in its light, and is quiet when asked to be
  const arrived = await page.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 }).then(() => true, () => false)
  const resident = arrived && await page.evaluate(() => {
    const { character: c, room, THREE } = window.__lobby.debug
    const v = new THREE.Vector3()
    const ankles = ['left', 'right'].map((side) => c.vrm.humanoid.getRawBoneNode(side + 'Foot').getWorldPosition(v).y - c.body.FOOT.ankle)
    const materials = new Set()
    c.object.traverse((o) => { if (o.isMesh) for (const m of [o.material].flat()) materials.add(m) })
    return { inRoom: c.object.parent === room.group, ankles, lit: [...materials].every((m) => m.uniforms.uSkyLight && m.uniforms.uDirectGain), shadow: [...materials].length > 0 && c.object.getObjectsByProperty('isMesh', true).every((o) => o.castShadow) }
  })
  check('the resident arrives once the room is drawn, and stands on its floor', !!resident && resident.inRoom && resident.ankles.every((y) => Math.abs(y) < 0.01), JSON.stringify(resident))
  check('the resident takes the light of the room and casts a shadow in it', !!resident && resident.lit && resident.shadow)
  if (arrived) {
    // how she holds herself: the turns of her trunk and head, and how far her eyelids are shut
    const held = () => page.evaluate(() => { const { vrm } = window.__lobby.debug.character; return ['hips', 'spine', 'chest', 'neck', 'head'].flatMap((n) => vrm.humanoid.getNormalizedBoneNode(n).quaternion.toArray()) })
    const apart = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])))
    const one = await held()
    await page.waitForTimeout(1600)
    const two = await held()
    check('standing, the resident is not frozen: she breathes and shifts her weight', apart(one, two) > 1e-5, apart(one, two).toExponential(1))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    // (a turn on the spot that she has begun, she finishes)
    await page.waitForFunction(() => !window.__lobby.debug.character.body.moving, null, { timeout: 8000 }).catch(() => {})
    await page.waitForTimeout(400)
    const three = await held()
    await page.waitForTimeout(1600)
    const four = await held()
    await page.evaluate(() => window.__lobby.debug.character.blink())
    const blinked = await page.waitForFunction(() => window.__lobby.debug.character.vrm.expressionManager.getValue('blink') > 0.3, null, { timeout: 2000 }).then(() => true, () => false)
    check('with reduced motion the resident stands still, and still blinks', apart(three, four) === 0 && blinked, `${apart(three, four).toExponential(1)} blink ${blinked}`)
    await page.emulateMedia({ reducedMotion: null })
    // asked not to go about she is no statue either: a minute and a half of her time, lived through at once
    const stands = await page.evaluate((home) => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character
      lobby.stage.pause(true)
      for (let i = 0; i < 90 * 60; i += 1) c.update(1 / 60, d.S, false, d.sight)
      lobby.stage.pause(false)
      return { act: c.manner.state.act, small: Object.keys(c.manner.state.counts), off: +Math.hypot(c.body.root.x - home.x, c.body.root.z - home.z).toFixed(3) }
    }, PLACES.home)
    check('asked not to go about, she stays at her place before the dais, and does the small things of one who stands there', stands.act === 'idle' && stands.small.length >= 3 && stands.off < 0.01, JSON.stringify(stands))
  }
  // where she is found when the room opens: any of her places, and the same one for the same seed (her days
  // without her body: nothing of a body is needed to say where she is and what she is doing)
  {
    const nobody = () => ({ standAt() {}, on() {}, walk: () => 0, root: { x: 0, z: 0, yaw: 0, v: 0 }, moving: false })
    const found = {}, doing = {}
    for (let seed = 1; seed <= 400; seed += 1) {
      const s = createRoam(nobody(), { seed }).state
      found[s.at] = (found[s.at] ?? 0) + 1
      doing[s.act] = (doing[s.act] ?? 0) + 1
    }
    const again = [1, 2, 3, 4].every((seed) => { const a = createRoam(nobody(), { seed }).state, b = createRoam(nobody(), { seed }).state; return a.at === b.at && a.act === b.act && a.until === b.until })
    check('when the room opens she is found at any of her places, doing any of the things she does, and the same for the same seed',
      Object.keys(found).length === Object.keys(PLACES).length && Math.max(...Object.values(found)) < 400 * 0.3 && Object.keys(doing).length === Object.keys(ACTS).length && again, `${JSON.stringify(found)} ${JSON.stringify(doing)}`)
  }
  const bare = await context.newPage()
  const bareRequests = []
  bare.on('request', (r) => bareRequests.push(r.url()))
  await bare.goto(`${url}?intro=off&character=off&t=12.5&scene=sky#/`)
  await settled(bare)
  await bare.waitForTimeout(2500)
  check('asked to stay away, the resident is not fetched, and the room is as it was', await space(bare) === 'ready' && await bare.evaluate(() => window.__lobby.debug.character === null) && !bareRequests.some((u) => /\/character|\.vrm|three-vrm/.test(u)), bareRequests.filter((u) => /\/character|\.vrm|three-vrm/.test(u)).slice(0, 2).join(' '))
  // what the room holds on the graphics card without her (compared below with what is left when she is sent away)
  const holds = () => { const { memory, programs } = window.__lobby.debug.renderer.info; return { geometries: memory.geometries, textures: memory.textures, programs: programs.length } }
  const bareHolds = await bare.evaluate(holds)
  await bare.close()

  // ---------------------------------------------------------------- the two settings of the resident
  // Her strolls turned off, without her body: she keeps to her place and does there what is done there, by turns;
  // she still steps out of the view of an opened terminal; turned on again, she strolls.
  {
    const nobody = () => ({ standAt() {}, on() {}, turn() {}, walk: () => 0, root: { x: 0, z: 0, yaw: 0, v: 0 }, moving: false })
    const days = []
    for (let seed = 1; seed <= 40; seed += 1) {
      const body = nobody(), roam = createRoam(body, { seed }), at = roam.state.at
      body.root.x = PLACES[at].x; body.root.z = PLACES[at].z
      roam.linger(true)
      for (let i = 0; i < 30 * 60 * 10; i += 1) roam.update(0.1, null)
      const kept = roam.log.every((l) => l.did !== 'walk') && roam.state.name === 'stay' && roam.state.at === at
      const acts = new Set(roam.log.map((l) => l.act)).size, could = Object.keys(PLACES[at].acts).length
      // a terminal is opened, and the camera's line to its screen runs through where she stands
      const line = { on: true, n: 1, ax: body.root.x - 3, az: body.root.z + 3, bx: body.root.x + 3, bz: body.root.z - 3 }
      const before = roam.log.length
      for (let i = 0; i < 100; i += 1) roam.update(0.1, line)
      const aside = roam.log.slice(before).some((l) => l.did === 'walk')
      // (her walk never ends without a body; another of her, at her place, is let stroll again)
      const free = createRoam(nobody(), { seed })
      free.linger(true)
      for (let i = 0; i < 600; i += 1) free.update(0.1, null)
      free.linger(false)
      for (let i = 0; i < 300 * 10; i += 1) free.update(0.1, null)
      days.push({ seed, at, kept, turns: acts >= Math.min(2, could), aside, again: free.log.some((l) => l.did === 'walk') })
    }
    const bad = days.filter((d) => !(d.kept && d.turns && d.aside && d.again))
    check('with her strolls turned off she keeps to her place and does by turns what is done there, steps out of the view of an opened terminal all the same, and strolls again once they are turned on',
      bad.length === 0, bad.length ? JSON.stringify(bad.slice(0, 3)) : `${days.length} seeds, at ${new Set(days.map((d) => d.at)).size} places`)
  }
  const host = await context.newPage()
  host.on('pageerror', (e) => errors.push(e.message))
  host.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const models = []
  host.on('request', (r) => { if (/\.vrm(\?|$)/.test(r.url())) models.push(r.url()) })
  await host.goto(`${url}?intro=off&t=12.5&scene=sky&seed=11#/`)
  await clearPrefs(host)
  await host.reload()
  await settled(host)
  const comes = () => host.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 }).then(() => true, () => false)
  const inRoom = () => host.evaluate(() => window.__lobby.debug.room.group.getObjectsByProperty('name', 'Character').length)
  // (the sheet slides in: its controls are used once it has come to rest)
  const toSettings = async () => { await host.evaluate(() => { location.hash = '#/settings' }); await host.waitForTimeout(900) }
  if (await comes()) {
    await host.waitForTimeout(600)
    const withHer = await host.evaluate(holds)
    // how often her shadow is drawn again: the whole room is drawn into the shadow map each time
    const shadows = (ms) => host.evaluate(async (ms) => {
      const d = window.__lobby.debug, map = d.renderer.shadowMap, render = map.render
      let n = 0
      map.render = function (...args) { if (map.needsUpdate) n += 1; return render.apply(this, args) }
      const frames0 = d.renderer.info.render.frame
      await new Promise((res) => setTimeout(res, ms))
      map.render = render
      return { perSecond: +(n * 1000 / ms).toFixed(1), drawn: +((d.renderer.info.render.frame - frames0) * 1000 / ms).toFixed(1), moving: d.character.body.moving }
    }, ms)
    await host.waitForFunction(() => !window.__lobby.debug.character.body.moving, null, { timeout: 20000 }).catch(() => {})
    const standing = await shadows(3000)
    check('while the resident stands, her shadow is drawn again about 10 times a second, not in every frame', !standing.moving && standing.perSecond >= 4 && standing.perSecond <= 11.5, JSON.stringify(standing))
    const off = await host.evaluate(async () => {
      const c = window.__lobby.debug.character
      c.roam.state.more = true; c.roam.state.until = c.roam.clock
      const t0 = performance.now()
      while (!c.body.moving && performance.now() - t0 < 15000) await new Promise((res) => setTimeout(res, 20))
      return c.body.moving
    })
    const walking = off ? await shadows(1500) : null
    check('while she walks, her shadow is drawn again about 30 times a second', !!walking && walking.moving && walking.perSecond >= 14 && walking.perSecond <= 33, JSON.stringify(walking))
    // the ball she is taken to fill holds every bone of hers, standing and walking (a minute of each, lived through at once)
    const fits = await host.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character, v = new d.THREE.Vector3(), mid = new d.THREE.Vector3()
      const bones = c.vrm.scene.getObjectsByProperty('isBone', true)
      lobby.stage.pause(true)
      const meshes = c.object.getObjectsByProperty('isSkinnedMesh', true)
      let far = 0, skin = 0, walked = 0, vertices = 0
      for (let i = 0; i < 240 * 60; i += 1) {
        if (i % 1800 === 0) { c.roam.state.more = true; c.roam.state.until = c.roam.clock }   // she is sent on, every half minute
        c.update(1 / 60, d.S, false, d.sight)
        if (c.body.moving) walked += 1
        if (i % 6) continue
        c.object.updateWorldMatrix(true, true)
        c.object.localToWorld(mid.set(0, c.BOUNDS.y, 0))
        for (const bone of bones) far = Math.max(far, v.setFromMatrixPosition(bone.matrixWorld).distanceTo(mid))
        // her skin, where her bones have moved it to: one vertex in forty, once a second
        if (i % 60) continue
        c.object.updateMatrixWorld(true)   // (a skinned mesh takes its place in the world from this)
        for (const m of meshes) {
          const count = m.geometry.getAttribute('position').count
          for (let k = (i / 60) % 40; k < count; k += 40) { skin = Math.max(skin, m.localToWorld(m.getVertexPosition(k, v)).distanceTo(mid)); vertices += 1 }
        }
      }
      lobby.stage.pause(false)
      return { far: +far.toFixed(2), skin: +skin.toFixed(2), vertices, r: c.BOUNDS.r, walked: Math.round(walked / 60), bones: bones.length, culled: meshes.length > 0 && meshes.every((m) => m.frustumCulled && m.boundingSphere?.radius === c.BOUNDS.r) }
    })
    check('the ball the resident is taken to fill, when it is decided whether she is in the picture, holds all of her, standing and walking',
      fits.culled && fits.walked > 20 && fits.far + 0.2 < fits.r && fits.vertices > 100000 && fits.skin > 0.5 && fits.skin + 0.1 < fits.r, JSON.stringify(fits))
    // out of sight (another tab is in front), nothing of her goes on: no frame is drawn, and none of her time passes
    const unseen = await host.evaluate(async () => {
      const d = window.__lobby.debug, c = d.character
      Object.defineProperty(document, 'hidden', { get: () => true, configurable: true })
      await new Promise((res) => setTimeout(res, 300))
      const at = [c.roam.clock, d.renderer.info.render.frame]
      await new Promise((res) => setTimeout(res, 1500))
      const hidden = [c.roam.clock - at[0], d.renderer.info.render.frame - at[1]]
      delete document.hidden
      await new Promise((res) => setTimeout(res, 1000))
      return { hidden, seen: +(c.roam.clock - at[0]).toFixed(2) }
    })
    check('while the page is out of sight, the resident is neither moved nor drawn, and she goes on when it is seen again', unseen.hidden[0] === 0 && unseen.hidden[1] === 0 && unseen.seen > 0.3, JSON.stringify(unseen))

    // what her first frame would stop for is done before she is shown: her textures are on the graphics card, and
    // the bones of her vertices are handed over as fractions (as whole numbers, her programs are built twice)
    const ahead = await host.evaluate(() => {
      const d = window.__lobby.debug, c = d.character
      const skinned = c.object.getObjectsByProperty('isSkinnedMesh', true)
      return {
        meshes: skinned.length,
        joints: skinned.map((o) => o.geometry.getAttribute('skinIndex').array.constructor.name).filter((name) => name !== 'Float32Array'),
        textures: c.textures.length,
        sent: c.textures.filter((t) => d.renderer.properties.get(t).__webglTexture).length,
      }
    })
    check('the resident is made ready before she is shown: her textures are on the graphics card, and her vertices name their bones as fractions',
      ahead.meshes > 0 && ahead.joints.length === 0 && ahead.textures >= 4 && ahead.sent === ahead.textures, JSON.stringify(ahead))

    // the setting "住人": off, she is gone and all she held is let go of; on, she comes in again
    await toSettings()
    await choose(host, 'resident', 'off')
    await host.waitForTimeout(400)
    const gone = await host.evaluate(holds)
    const sent = await host.evaluate(() => ({ character: window.__lobby.debug.character === null, saved: JSON.parse(localStorage.getItem('pirafu-lobby-prefs')).resident, strolls: document.querySelector('[data-field="roam"]').disabled }))
    check('the setting sends the resident away: she is no longer in the room, and it is remembered', sent.character && await inRoom() === 0 && sent.saved === 'off' && sent.strolls, JSON.stringify(sent))
    // (two programs stay: those three.js draws the shadow of a skinned figure with, which it keeps for itself and
    // uses again when she comes back)
    check('sent away, she leaves nothing behind on the graphics card: the room holds the shapes and the textures it holds without her',
      gone.geometries === bareHolds.geometries && gone.textures === bareHolds.textures && gone.programs <= bareHolds.programs + 2 && withHer.textures > gone.textures, `with her ${JSON.stringify(withHer)}, sent away ${JSON.stringify(gone)}, never there ${JSON.stringify(bareHolds)}`)
    const before = models.length
    await choose(host, 'resident', 'on')
    const back = await comes()
    await host.waitForTimeout(600)
    const again = await host.evaluate(holds)
    check('the setting brings her back: she is fetched again and comes into the room', back && models.length === before + 1 && await inRoom() === 1 && again.textures === withHer.textures && again.geometries === withHer.geometries, JSON.stringify(again))
    // sent away, the room is another one: the automatic level is judged anew, on frames drawn without her
    const anew = await host.evaluate(async () => {
      const { stage } = window.__lobby, began = performance.now()
      while (stage.debug.owed > 0 && performance.now() - began < 10000) await new Promise((res) => setTimeout(res, 100))
      const before = stage.debug.owed
      stage.setResident(false)
      const after = stage.debug.owed
      stage.setResident(true)
      return { before, after, auto: stage.debug.S.auto, level: stage.level }
    })
    check('quality: once she has come in the judging runs out by itself, and sent away, the room without her is judged anew',
      anew.before === 0 && anew.after === (anew.auto && anew.level !== 'low' ? 100 : 0), JSON.stringify(anew))
    await comes()
    await host.waitForTimeout(600)
    // in and out many times over, faster than she can be models: one of her at the end, and nothing piled up
    await host.evaluate(async () => {
      const stage = window.__lobby.stage
      for (const ms of [0, 30, 120, 400, 900, 0, 60, 250]) { stage.setResident(false); await new Promise((res) => setTimeout(res, ms)); stage.setResident(true); await new Promise((res) => setTimeout(res, ms)) }
    })
    const settledIn = await comes()
    await host.waitForTimeout(1500)
    const after = await host.evaluate(holds)
    check('sent away and asked back many times over, there is one of her at the end, and nothing has piled up',
      settledIn && await inRoom() === 1 && after.geometries === withHer.geometries && after.textures === withHer.textures && after.programs === withHer.programs, `${JSON.stringify(after)} against ${JSON.stringify(withHer)}`)

    // the setting "住人の散歩": off, she keeps to the place she is at
    await choose(host, 'roam', 'off')
    const lingers = await host.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character
      // (on her way somewhere when her strolls were turned off, she walks on to that place first)
      lobby.stage.pause(true)
      for (let i = 0; i < 60 * 60 && c.roam.state.name !== 'stay'; i += 1) c.update(1 / 60, d.S, false, d.sight)
      const at = c.roam.state.at, from = [c.body.root.x, c.body.root.z]
      for (let i = 0; i < 300 * 60; i += 1) c.update(1 / 60, d.S, false, d.sight)
      lobby.stage.pause(false)
      return { lingers: c.roam.lingers, at, still: c.roam.state.at, moved: +Math.hypot(c.body.root.x - from[0], c.body.root.z - from[1]).toFixed(3), saved: JSON.parse(localStorage.getItem('pirafu-lobby-prefs')).roam }
    })
    check('with the setting of her strolls off, the resident keeps to the place she is at', lingers.lingers && !!lingers.at && lingers.still === lingers.at && lingers.moved < 0.05 && lingers.saved === 'off', JSON.stringify(lingers))
    // the settings are kept: opened again, the lobby has her, keeping to her place
    await host.reload()
    await settled(host)
    const kept = await comes() && await host.evaluate(() => window.__lobby.debug.character.roam.lingers)
    await toSettings()
    await choose(host, 'roam', 'on')
    const strolls = await host.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character
      lobby.stage.pause(true)
      const n = c.roam.log.length
      for (let i = 0; i < 300 * 60 && !c.roam.log.slice(n).some((l) => l.did === 'walk'); i += 1) c.update(1 / 60, d.S, false, d.sight)
      lobby.stage.pause(false)
      return { lingers: c.roam.lingers, walked: c.roam.log.slice(n).some((l) => l.did === 'walk') }
    })
    check('the lobby opens with her strolls off as they were left, and turned on again she strolls', kept && !strolls.lingers && strolls.walked, `kept ${kept} ${JSON.stringify(strolls)}`)
    // left off, she is not models at all when the lobby is opened again
    await choose(host, 'resident', 'off')
    const asked = models.length
    await host.reload()
    await settled(host)
    await host.waitForTimeout(2500)
    const absent = await host.evaluate(() => ({ character: window.__lobby.debug.character === null, space: document.documentElement.dataset.space }))
    await toSettings()
    await openTabOf(host, 'input[name="resident"]')
    const shownOff = await host.evaluate(() => document.querySelector('input[name="resident"][value="off"]').checked && document.querySelector('[data-field="roam"]').disabled)
    check('left turned off, the resident is not fetched when the lobby is opened again, and the room is there as ever', absent.character && absent.space === 'ready' && models.length === asked && shownOff, JSON.stringify(absent))
    const why = await host.evaluate(() => document.getElementById('roamNote').textContent)
    // her strolls turned off while she is on her way in: she comes in keeping to her place
    await choose(host, 'resident', 'on')
    const told = await host.evaluate(() => document.getElementById('roamNote').textContent)
    check('the setting of her strolls says why it cannot be chosen while there is no resident, and what it does once there is', why.includes('選べません') && told.includes('過ごします') && why !== told, `"${why}" / "${told}"`)
    await choose(host, 'roam', 'off')
    const early = await host.evaluate(() => window.__lobby.debug.character === null)
    const late = await comes() && await host.evaluate(() => window.__lobby.debug.character.roam.lingers)
    check('her strolls turned off while she is on her way in, she comes in keeping to her place', early && late, JSON.stringify({ early, late }))
    await choose(host, 'roam', 'on')
    // sent away in the middle of being made ready, she is let go of, and nothing of her is left or comes in later
    await choose(host, 'resident', 'off')
    await choose(host, 'resident', 'on')
    const midway = await host.waitForFunction((bare) => window.__lobby.debug.renderer.info.memory.textures > bare && !window.__lobby.debug.character, bareHolds.textures, { timeout: 30000, polling: 'raf' }).then(() => true, () => false)
    await choose(host, 'resident', 'off')
    await host.waitForTimeout(2500)
    const dropped = { ...(await host.evaluate(holds)), character: await host.evaluate(() => window.__lobby.debug.character === null), inRoom: await inRoom() }
    check('sent away while she is being made ready, she never comes in, and nothing of her is left on the graphics card',
      midway && dropped.character && dropped.inRoom === 0 && dropped.geometries === bareHolds.geometries && dropped.textures === bareHolds.textures && dropped.programs <= bareHolds.programs + 2, JSON.stringify({ midway, ...dropped }))
    // a frame that cannot be drawn with her in it: she is let go of, the room is drawn without her, and she comes
    // back when she is asked for anew
    await choose(host, 'resident', 'on')
    if (await comes()) {
      const spoiled = await host.evaluate(async () => {
        const d = window.__lobby.debug
        const hers = new Set(d.character.textures)
        d.character.object.traverse((o) => { if (o.isMesh) o.onBeforeRender = () => { throw new Error('thrown by the check') } })
        window.__lobby.stage.wake(2000)
        await new Promise((res) => setTimeout(res, 600))
        const frame = d.renderer.info.render.frame
        await new Promise((res) => setTimeout(res, 600))
        const floor = d.room.group.getObjectByName('Floor') ?? null
        return { character: d.character === null, frames: d.renderer.info.render.frame - frame, space: document.documentElement.dataset.space, floor: floor ? floor.visible : null,
          hers: hers.size, live: [...hers].filter((t) => d.renderer.properties.get(t).__webglTexture).length }
      })
      const left = { ...(await host.evaluate(holds)), inRoom: await inRoom() }
      await choose(host, 'resident', 'off')
      await choose(host, 'resident', 'on')
      const again = await comes()
      // (after a frame that failed, three.js itself holds one texture and one program more than before, once: it
      // is left one level deep in its own book-keeping, and draws into a picture of its own from then on. None of
      // them is hers: her shapes are gone, and so is each of her textures.)
      check('when a frame cannot be drawn with the resident in it, she is let go of and the room goes on being drawn; asked for anew, she comes back',
        spoiled.character && spoiled.frames > 5 && spoiled.space === 'ready' && spoiled.floor !== false && spoiled.hers >= 4 && spoiled.live === 0
          && left.inRoom === 0 && left.geometries === bareHolds.geometries && left.textures <= bareHolds.textures + 1 && left.programs <= bareHolds.programs + 3 && again, JSON.stringify({ ...spoiled, ...left, again }))
    } else check('the resident comes back for the check of a frame that fails', false)
    await clearPrefs(host)
  } else check('the resident arrives for the checks of her settings', false)
  // opened with ?character=off the setting is left alone, and says why it cannot be changed
  await host.evaluate(() => localStorage.setItem('pirafu-lobby-prefs', JSON.stringify({ resident: 'on', roam: 'off' })))
  await host.goto(`${url}?intro=off&character=off&t=12.5&scene=sky#/settings`)
  await settled(host)
  await openTabOf(host, 'input[name="resident"]')
  await choose(host, 'opaque', 'on')      // (another setting is saved meanwhile)
  await choose(host, 'opaque', 'off')
  await openTabOf(host, 'input[name="resident"]')
  const fixed = await host.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('pirafu-lobby-prefs') ?? '{}')
    return { disabled: document.querySelector('[data-field="resident"]').disabled && document.querySelector('[data-field="roam"]').disabled, note: document.getElementById('residentNote').textContent, saved: [saved.resident ?? null, saved.roam ?? null, 'opaque' in saved] }
  })
  check('opened with ?character=off, the setting of the resident cannot be changed and is not overwritten', fixed.disabled && fixed.note.length > 0 && fixed.saved.join() === 'on,off,true', JSON.stringify(fixed))
  await clearPrefs(host)
  // where no room is drawn, the setting says that she is only ever in the room
  await host.goto(`${url}?intro=off&t=12.5&scene=sky#/settings`)
  await settled(host)
  await choose(host, 'view', 'sky')
  await host.waitForTimeout(300)
  const noRoom = await host.evaluate(() => document.getElementById('residentNote').textContent)
  await choose(host, 'view', 'auto')
  await host.waitForTimeout(300)
  const withRoom = await host.evaluate(() => document.getElementById('residentNote').textContent)
  check('where the room is not drawn, the setting says that the resident is only ever in the room', noRoom.length > 0 && withRoom === '', `"${noRoom}" / "${withRoom}"`)
  await clearPrefs(host)
  // Whatever else is changed in the settings, she stays the one she was: the still-image mode, every level of
  // quality, the sky alone and every scene neither fetch her again nor make another of her.
  await host.goto(`${url}?intro=off&t=12.5&scene=sky&seed=11#/settings`)
  await settled(host)
  if (await comes()) {
    await host.waitForTimeout(600)
    const fetched = models.length
    await host.evaluate(() => { window.__her = window.__lobby.debug.character })
    const start = await host.evaluate(holds)
    for (const level of ['still', 'low', 'standard', 'high', 'auto']) { await choose(host, 'quality', level); await host.waitForTimeout(700) }
    for (const view of ['sky', 'room', 'auto']) { await choose(host, 'view', view); await host.waitForTimeout(900) }
    for (const scene of ['cloud', 'water', 'sky']) { await choose(host, 'scene', scene); await host.waitForTimeout(600) }
    await host.waitForTimeout(1200)
    const still = await host.evaluate(() => { const d = window.__lobby.debug, c = d.character; return { same: c === window.__her, shown: !!c?.shown, inRoom: c?.object.parent === d.room.group, space: document.documentElement.dataset.space } })
    const end = await host.evaluate(holds)
    check('through the still-image mode, every level of quality, the sky alone and every scene, the resident stays the one she was, and is not fetched again',
      still.same && still.shown && still.inRoom && still.space === 'ready' && models.length === fetched && end.geometries === start.geometries, JSON.stringify({ ...still, fetched: models.length - fetched, geometries: [start.geometries, end.geometries] }))
  } else check('the resident arrives for the check of the other settings', false)
  await clearPrefs(host)
  await host.close()

  // ---------------------------------------------------------------- when she cannot be fetched
  // Whatever of hers does not arrive, the lobby is what it is without her, and the settings say that she could not
  // be shown. (The browser itself writes a refused request to the console: these pages are not listened to for it.)
  const noted = (of) => of.waitForFunction(() => document.getElementById('residentNote')?.textContent.length > 0, null, { timeout: 60000 }).then(() => true, () => false)
  const toDraw = async (of) => { await of.evaluate(() => { location.hash = '#/settings' }); await of.waitForTimeout(900); await openTabOf(of, 'input[name="resident"]') }
  {
    const lone = await context.newPage()
    const thrown = []
    lone.on('pageerror', (e) => thrown.push(e.message))
    await lone.route(/hiyori\.vrm/, (route) => route.abort())
    await lone.goto(`${url}?intro=off&t=12.5&scene=sky&seed=11#/`)
    await settled(lone)
    await toDraw(lone)
    const said = await noted(lone)
    const without = { ...(await lone.evaluate(holds)), character: await lone.evaluate(() => window.__lobby.debug.character === null), space: await space(lone), note: await lone.locator('#residentNote').textContent() }
    await lone.evaluate(() => { location.hash = '#/' })
    await lone.waitForTimeout(600)
    await lone.click('#dock-games')
    const used = await lone.waitForSelector('#sheet.is-in .work-title', { timeout: 5000 }).then(() => true, () => false) && await lone.locator('.sheet-foot .btn.primary').isVisible()
    await lone.keyboard.press('Escape')
    check('when her model cannot be fetched, the room is as it is without her, the works are within reach, and the settings say that she could not be shown',
      said && without.character && without.space === 'ready' && without.geometries === bareHolds.geometries && without.textures === bareHolds.textures && used && thrown.length === 0, JSON.stringify({ ...without, bare: bareHolds, used, thrown: thrown.slice(0, 2) }))
    // the line mended, and the setting turned off and on: she is asked for anew
    await lone.unroute(/hiyori\.vrm/)
    await toDraw(lone)
    await choose(lone, 'resident', 'off')
    await choose(lone, 'resident', 'on')
    const came = await lone.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 }).then(() => true, () => false)
    check('asked for anew once she can be fetched, she comes into the room, and the settings no longer say that she could not be shown', came && await lone.locator('#residentNote').textContent() === '', `came ${came}`)
    await clearPrefs(lone)
    await lone.close()

    // one of her pictures missing: she is not shown without it, and nothing of her is left behind
    const torn = await context.newPage()
    await torn.route(/hiyori-head\.webp/, (route) => route.abort())
    await torn.goto(`${url}?intro=off&t=12.5&scene=sky&seed=11#/`)
    await settled(torn)
    await toDraw(torn)
    const tornSaid = await noted(torn)
    await torn.waitForTimeout(600)
    const tornLeft = { ...(await torn.evaluate(holds)), character: await torn.evaluate(() => window.__lobby.debug.character === null), inRoom: await torn.evaluate(() => { let n = 0; window.__lobby.debug.scene.traverse((o) => { if (o.name === 'Character') n += 1 }); return n }) }
    check('when one of her textures cannot be read, she is not shown without it: the room holds nothing of her, and the settings say that she could not be shown',
      tornSaid && tornLeft.character && tornLeft.inRoom === 0 && tornLeft.geometries === bareHolds.geometries && tornLeft.textures === bareHolds.textures && tornLeft.programs <= bareHolds.programs, JSON.stringify({ ...tornLeft, bare: bareHolds }))
    await torn.close()

    // her model on its way for a long time: the lobby is used meanwhile, and she comes in when it is there
    const slow = await context.newPage()
    await slow.route(/hiyori\.vrm/, async (route) => { await new Promise((next) => setTimeout(next, 5000)); await route.continue().catch(() => {}) })
    await slow.goto(`${url}?intro=off&t=12.5&scene=sky&seed=11#/`)
    await settled(slow)
    const yet = await slow.evaluate(() => window.__lobby.debug.character === null)
    await slow.click('#dock-games')
    const meanwhile = await slow.waitForSelector('#sheet.is-in .work-title', { timeout: 5000 }).then(() => true, () => false) && await slow.locator('.sheet-foot .btn.primary').isVisible()
    await slow.keyboard.press('Escape')
    const arrives = await slow.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 }).then(() => true, () => false)
    check('while her model is slow to arrive, the room is drawn and a work is opened without her; she comes in when it is there', yet && meanwhile && arrives, JSON.stringify({ yet, meanwhile, arrives }))
    await slow.close()
  }

  // she goes about the room by herself: the same strolls every time (seed), lived through at many times her pace
  const walker = await context.newPage()
  walker.on('pageerror', (e) => errors.push(e.message))
  walker.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await walker.goto(`${url}?intro=off&t=12.5&scene=sky&seed=11#/`)
  await settled(walker)
  const roams = await walker.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 }).then(() => walker.evaluate(() => !!window.__lobby.debug.character.roam), () => false)
  check('the resident is one who goes about the room by herself', roams)
  if (roams) {
    // From here on her time passes only as the checks let it: each lives through its stretch at once, and nothing
    // of her day goes by in between. So the same seed gives the same days, whatever the pace of this machine.
    await walker.evaluate(() => {
      const stage = window.__lobby.stage, pause = stage.pause
      pause.call(stage, true)
      stage.pause = () => {}
      stage.resume = () => { stage.pause = pause; pause.call(stage, false) }
    })
    const floor = await measureFloor(walker)
    const wrong = misfits(floor, await sights(walker))
    check('the room is as she knows it: what stands in it is inside her shapes, and where she stands she hides no screen', wrong.length === 0, wrong.slice(0, 3).join(' | '))
    // with motion reduced she sets off on no walk, however long she stands
    const kept = await walker.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character
      lobby.stage.pause(true)
      const at = [c.body.root.x, c.body.root.z]
      for (let i = 0; i < 120 * 60; i += 1) c.update(1 / 60, d.S, true, d.sight)
      lobby.stage.pause(false)
      return { moved: Math.hypot(c.body.root.x - at[0], c.body.root.z - at[1]), moving: c.body.moving, state: c.roam.state.name }
    })
    check('with reduced motion the resident does not set off on a stroll', kept.moved === 0 && !kept.moving && kept.state === 'stay', JSON.stringify(kept))
    // standing in the camera's line to the screen of a terminal that is opened, she steps out of it, and walks
    const aside = await walker.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character, b = c.body
      lobby.stage.pause(true)
      const from = { x: b.root.x, z: b.root.z }
      const line = { on: true, n: 1e6, ax: from.x - 2.5, az: from.z + 2.5, bx: from.x + 2.5, bz: from.z - 2.5 }
      const off = () => Math.abs((b.root.x - line.ax) * (line.bz - line.az) - (b.root.z - line.az) * (line.bx - line.ax)) / Math.hypot(line.bx - line.ax, line.bz - line.az)
      let left = -1, jump = 0, last = { ...from }
      for (let i = 0; i < 40 * 60; i += 1) {
        c.update(1 / 60, d.S, false, line)
        jump = Math.max(jump, Math.hypot(b.root.x - last.x, b.root.z - last.z))
        last = { x: b.root.x, z: b.root.z }
        if (left < 0 && b.moving) left = i / 60
        if (left >= 0 && !b.moving && c.roam.state.name === 'stay') break
      }
      lobby.stage.pause(false)
      return { left, jump: +jump.toFixed(4), off: +off().toFixed(2), state: c.roam.state.name, at: c.roam.state.at }
    })
    check('standing in the way of an opened terminal, the resident walks out of it within moments, and jumps nowhere', aside.left >= 0 && aside.left < 2 && aside.off > 0.85 && aside.jump < 0.03 && aside.state === 'stay', JSON.stringify(aside))
    // a terminal is opened while her way crosses the camera's line to its screen: she turns off it
    const turned = await walker.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character, b = c.body
      lobby.stage.pause(true)
      lobby.stage.focus('media', true)
      const line = { ...d.sight }
      lobby.stage.focus(null, true)
      const off = (p) => {
        const dx = line.bx - line.ax, dz = line.bz - line.az
        const k = Math.min(1, Math.max(0, ((p.x - line.ax) * dx + (p.z - line.az) * dz) / (dx * dx + dz * dz)))
        return Math.hypot(p.x - line.ax - dx * k, p.z - line.az - dz * k)
      }
      // whether what is left of her way comes into the line
      const crossing = (s) => {
        let from = { x: b.root.x, z: b.root.z }
        for (const p of s.points.slice(s.next)) {
          for (let i = 1; i <= 20; i += 1) if (off({ x: from.x + (p.x - from.x) * i / 20, z: from.z + (p.z - from.z) * i / 20 }) < 0.4) return true
          from = p
        }
        return false
      }
      let opened = -1, near = Infinity, jump = 0, last = { x: b.root.x, z: b.root.z }
      for (let i = 0; i < 60 * 3600; i += 1) {
        c.update(1 / 60, d.S, false, d.sight)
        jump = Math.max(jump, Math.hypot(b.root.x - last.x, b.root.z - last.z))
        last = { x: b.root.x, z: b.root.z }
        if (opened < 0) {
          const s = c.roam.state
          if (s.name === 'walk' && b.root.v > 0.6 && off(b.root) > 1.8 && crossing(s)) { lobby.stage.focus('media', true); opened = i }
        } else {
          near = Math.min(near, off(b.root))
          if (i - opened > 90 * 60) break
        }
      }
      const log = c.roam.log.slice(-8).map((e) => e.did)
      lobby.stage.focus(null, true)
      lobby.stage.pause(false)
      return { opened: opened >= 0, near: +near.toFixed(2), jump: +jump.toFixed(4), log }
    })
    check('a terminal opened while her way crosses its view: she turns off, keeps out of the view, and goes on strolling', turned.opened && turned.near > 0.6 && turned.jump < 0.03 && turned.log.includes('turn') && turned.log.lastIndexOf('stay') > turned.log.indexOf('turn'), JSON.stringify(turned))
    // what she does at a place is there to be seen. She is put at a place for it (for the check only: by herself
    // she walks there), and forty seconds of it are lived through.
    const seen = await walker.evaluate((spots) => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character, b = c.body, r = b.root
      lobby.stage.pause(true)
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
      const camera = d.camera.position, T = d.THREE
      const head = c.vrm.humanoid.getNormalizedBoneNode('head'), q = new T.Quaternion(), from = new T.Vector3(), ahead = new T.Vector3(), to = new T.Vector3()
      const out = {}
      for (const { place, act, key, face } of spots) {
        c.roam.put(place, act)
        c.roam.state.until = c.roam.clock + 1e6
        c.roam.state.more = true
        const before = { ...c.manner.state.counts }
        const at = key ? d.room.terms[key].center : null
        let all = 0, on = 0, lean = 0, turned = 0, toCamera = Infinity, stand = 0, hands = 0, near = Infinity, far = -Infinity
        for (let i = 0; i < 40 * 60; i += 1) {
          c.update(1 / 60, d.S, false, d.sight)
          if (i < 3 * 60) continue
          all += 1
          // the way her head faces and where it is, from the bone itself
          c.object.updateMatrixWorld(true)
          ahead.set(0, 0, 1).applyQuaternion(head.getWorldQuaternion(q))
          head.getWorldPosition(from)
          if (at && ahead.angleTo(to.copy(at).sub(from)) < 0.3) on += 1
          // how far before her feet her head is: leaning to something, it comes forward
          const fore = (from.x - r.x) * Math.sin(r.yaw) + (from.z - r.z) * Math.cos(r.yaw)
          near = Math.min(near, fore); far = Math.max(far, fore)
          const p = b.poise
          lean = Math.max(lean, p.lean)
          stand = Math.max(stand, Math.abs(p.stand)); hands = Math.max(hands, p.hands)
          turned = Math.max(turned, Math.abs(wrap(r.yaw - face)))
          toCamera = Math.min(toCamera, Math.abs(wrap(Math.atan2(ahead.x, ahead.z) - Math.atan2(camera.x - r.x, camera.z - r.z))))
        }
        const small = Object.keys(c.manner.state.counts).filter((name) => c.manner.state.counts[name] > (before[name] ?? 0))
        out[place] = { on: +(on / all).toFixed(2), lean: +lean.toFixed(2), forward: +(far - near).toFixed(3), turned: +turned.toFixed(2), toCamera: +toCamera.toFixed(2), eased: +Math.max(stand, hands).toFixed(2), small }
      }
      // looking about her at a terminal's place she turned from it; the next thing she does there is to look at the
      // terminal: she turns back to it
      c.roam.put('dais', 'idle')
      c.manner.still = true
      const face = r.yaw
      b.turn(face + 2)
      for (let i = 0; i < 6 * 60; i += 1) c.update(1 / 60, d.S, false, d.sight)
      const away = Math.abs(wrap(r.yaw - face))
      c.manner.still = false
      c.roam.more('terminal')
      c.roam.state.until = c.roam.clock + 1e6
      let all = 0, on = 0
      for (let i = 0; i < 30 * 60; i += 1) {
        c.update(1 / 60, d.S, false, d.sight)
        if (i < 8 * 60) continue
        all += 1
        c.object.updateMatrixWorld(true)
        ahead.set(0, 0, 1).applyQuaternion(head.getWorldQuaternion(q))
        if (ahead.angleTo(to.copy(d.room.terms.tool.center).sub(head.getWorldPosition(from))) < 0.3) on += 1
      }
      out.back = { away: +away.toFixed(2), turned: +Math.abs(wrap(r.yaw - face)).toFixed(2), on: +(on / all).toFixed(2), act: c.roam.state.act }
      lobby.stage.pause(false)
      return out
    }, [['dais', 'terminal', 'tool'], ['media', 'terminal', 'media'], ['seaLeft', 'sea', null], ['home', 'rest', null]].map(([place, act, key]) => ({ place, act, key, face: PLACES[place].face * Math.PI / 180 })))
    check('at a terminal her head is turned to its screen most of the time, and now and then she leans to it',
      seen.dais.on > 0.45 && seen.media.on > 0.45 && seen.dais.lean > 0.1 && seen.media.lean > 0.1 && seen.dais.forward > 0.03 && seen.media.forward > 0.03 && seen.dais.turned < 0.01 && seen.media.turned < 0.01, JSON.stringify({ dais: seen.dais, media: seen.media }))
    check('turned away from a terminal while she looked about her, she turns back to it when she looks at it next', seen.back.away > 1.5 && seen.back.act === 'terminal' && seen.back.turned < 0.05 && seen.back.on > 0.45, JSON.stringify(seen.back))
    check('looking out at the sea she stays turned to it, never looks round at the lobby\'s camera, and does small things meanwhile',
      seen.seaLeft.turned < 0.01 && seen.seaLeft.toCamera > 0.7 && seen.seaLeft.lean === 0 && seen.seaLeft.small.length >= 2 && !seen.seaLeft.small.some((name) => ['peer', 'turn', 'around'].includes(name)), JSON.stringify(seen.seaLeft))
    check('resting she stands at ease: her weight on one leg or her hands joined, and she turns nowhere', seen.home.eased > 0.5 && seen.home.turned < 0.01 && seen.home.small.length >= 2, JSON.stringify(seen.home))
    // motion is reduced while her eyes are shut over a breath: she keeps the pose she has, and opens her eyes
    const eyes = await walker.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character
      lobby.stage.pause(true)
      c.roam.put('home', 'rest')
      c.roam.state.until = c.roam.clock + 1e6
      c.roam.state.more = true
      const lid = () => c.vrm.expressionManager.getValue('blink')
      // (until they have been shut for half a second: a blink is over sooner)
      let shut = 0
      for (let i = 0; i < 600 * 60 && shut < 0.5; i += 1) { c.update(1 / 60, d.S, false, d.sight); shut = lid() > 0.9 ? shut + 1 / 60 : 0 }
      let open = Infinity
      for (let i = 0; i < 3 * 60; i += 1) { c.update(1 / 60, d.S, true, d.sight); if (i > 60) open = Math.min(open, lid()) }
      for (let i = 0; i < 60; i += 1) c.update(1 / 60, d.S, false, d.sight)
      lobby.stage.pause(false)
      return { shut: +shut.toFixed(2), open: +open.toFixed(2) }
    })
    check('with motion reduced while her eyes are shut over a breath, she opens them: she is not left standing blind', eyes.shut >= 0.5 && eyes.open < 0.05, JSON.stringify(eyes))
    // her time there is up: she looks the way she will go and sets off within moments, whatever small thing she is
    // in the middle of; and on her way she holds nothing of how she stood
    const left = await walker.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character, b = c.body
      lobby.stage.pause(true)
      const T = d.THREE, bone = (name) => c.vrm.humanoid.getNormalizedBoneNode(name)
      const head = bone('head'), hands = [bone('leftHand'), bone('rightHand')], q = new T.Quaternion(), v = new T.Vector3(), w = new T.Vector3()
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
      // how far apart her wrists are, and the way her head faces: from the bones themselves
      const apart = () => { c.object.updateMatrixWorld(true); return hands[0].getWorldPosition(v).distanceTo(hands[1].getWorldPosition(w)) }
      const facing = () => { c.object.updateMatrixWorld(true); v.set(0, 0, 1).applyQuaternion(head.getWorldQuaternion(q)); return Math.atan2(v.x, v.z) }
      c.roam.put('seaLeft', 'sea')
      c.roam.state.until = c.roam.clock + 1e6
      c.roam.state.more = true
      // (until she is in the middle of a small thing, with her hands joined)
      for (let i = 0; i < 600 * 60 && !(c.manner.state.small && b.poise.hands > 0.95); i += 1) c.update(1 / 60, d.S, false, d.sight)
      const small = c.manner.state.small, joined = apart()
      c.roam.state.until = c.roam.clock
      let seconds = 0, way = null, off = null, turned = null
      while (!b.moving && seconds < 20) {
        c.update(1 / 60, d.S, false, d.sight)
        seconds += 1 / 60
        const going = c.roam.doing.going
        if (going && way === null) { way = Math.atan2(going.x - b.root.x, going.z - b.root.z); off = Math.abs(wrap(facing() - way)) }
        if (going && !b.moving) turned = Math.abs(wrap(facing() - way))
      }
      let walking = 0
      for (let i = 0; i < 20 * 60 && walking < 2; i += 1) { c.update(1 / 60, d.S, false, d.sight); walking = c.roam.state.name === 'walk' && b.root.v > 0.6 ? walking + 1 / 60 : 0 }
      const p = b.poise
      lobby.stage.pause(false)
      return { small, joined: +joined.toFixed(3), seconds: +seconds.toFixed(2), off: off === null ? null : +off.toFixed(2), turned: turned === null ? null : +turned.toFixed(2), walking: +walking.toFixed(1), apart: +apart().toFixed(3), poise: Object.fromEntries(Object.entries(p).map(([k, x]) => [k, +x.toFixed(3)])) }
    })
    check('her time at a place up, she turns her head the way she will go and sets off within moments, in the middle of a small thing or not',
      !!left.small && left.joined < 0.2 && left.seconds < 2.2 && left.turned !== null && (left.turned < 0.3 || left.turned < left.off - 0.3), JSON.stringify(left))
    check('on her way she holds nothing of how she stood: her hands are at her sides and she is upright', left.walking >= 2 && left.apart > 0.3 && Object.values(left.poise).every((x) => Math.abs(x) < 0.05), JSON.stringify({ apart: left.apart, ...left.poise }))
    // a long stroll, against the floor as it was measured
    const walk = await stroll(walker, 45)
    const judged = judgeStroll(floor, walk, 45)
    check('on a long stroll she keeps clear of everything, is never stuck, and stands more than she walks', judged.problems.length === 0, judged.problems.join(' | ') || judged.told[0].replace(/^stroll /, ''))
    check('she goes everywhere she has a place', judged.places === Object.keys(PLACES).length, `${judged.places} of ${Object.keys(PLACES).length}`)
    check('on that stroll she looks out at the sea, looks at terminals, rests and simply stands, each for its time, and does most of her small things',
      Object.keys(ACTS).every((act) => judged.acts[act]?.times >= 3) && judged.untimely === 0 && Object.keys(judged.small).length >= 7, `${judged.told[2].trim()}; ${judged.told[3].trim()}; not lasting their time: ${judged.untimely}`)
    // the dais: she goes up its two steps, and stands on its top
    const up = await walker.evaluate((height) => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character, T = d.THREE
      lobby.stage.pause(true)
      let reached = false
      for (let i = 0; i < 60 * 3600 && !reached; i += 1) {
        c.update(1 / 60, d.S, false, d.sight)
        reached = c.roam.state.name === 'stay' && c.roam.state.at === 'dais' && !c.body.moving
      }
      c.object.updateMatrixWorld(true)
      const v = new T.Vector3()
      const ankles = ['left', 'right'].map((side) => +(c.vrm.humanoid.getRawBoneNode(side + 'Foot').getWorldPosition(v).y - c.body.FOOT.ankle - height).toFixed(4))
      lobby.stage.pause(false)
      return { reached, ankles }
    }, DAIS.top[1])
    check('she goes up the steps of the dais and stands on its top', up.reached && up.ankles.every((y) => Math.abs(y) < 0.01), JSON.stringify(up))
    // her feet go up and down as feet do, on the floor and on the steps: none is thrown up or dropped within a frame
    const feet = await walker.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character, T = d.THREE
      lobby.stage.pause(true)
      const v = new T.Vector3(), last = {}
      let jolt = 0, steps = 0
      for (let i = 0; i < 15 * 3600; i += 1) {
        c.update(1 / 60, d.S, false, d.sight)
        for (const side of ['left', 'right']) {
          const y = c.body.foot(side, v).y
          if (last[side] !== undefined) jolt = Math.max(jolt, Math.abs(y - last[side]))
          if (last[side] !== undefined && Math.abs(y - last[side]) > 0.002 && Math.hypot(c.body.root.x - 1.1, c.body.root.z + 0.8) < 3.3) steps += 1
          last[side] = y
        }
      }
      lobby.stage.pause(false)
      return { jolt: +jolt.toFixed(4), steps }
    })
    check('her feet are never thrown up or dropped within a frame, on the steps of the dais either', feet.jolt < 0.045 && feet.steps > 200, JSON.stringify(feet))
    // motion is reduced while she is on her way: she stops within a step or two, and stays there
    const stopped = await walker.evaluate(() => {
      const lobby = window.__lobby, d = lobby.debug, c = d.character, b = c.body
      lobby.stage.pause(true)
      for (let i = 0; i < 60 * 3600 && !(c.roam.state.name === 'walk' && b.root.v > 0.7); i += 1) c.update(1 / 60, d.S, false, d.sight)
      const from = { x: b.root.x, z: b.root.z }
      let seconds = 0
      while (b.moving && seconds < 20) { c.update(1 / 60, d.S, true, d.sight); seconds += 1 / 60 }
      const went = Math.hypot(b.root.x - from.x, b.root.z - from.z), at = { x: b.root.x, z: b.root.z }
      for (let i = 0; i < 60 * 60; i += 1) c.update(1 / 60, d.S, true, d.sight)
      const after = Math.hypot(b.root.x - at.x, b.root.z - at.z)
      // and with motion as before, she goes on
      let again = false
      for (let i = 0; i < 30 * 60 && !again; i += 1) { c.update(1 / 60, d.S, false, d.sight); again = c.roam.state.name === 'walk' }
      lobby.stage.pause(false)
      return { seconds: +seconds.toFixed(2), went: +went.toFixed(2), after, again }
    })
    check('with motion reduced while she is on her way, she stops within a step or two, stays, and later goes on', stopped.seconds < 3 && stopped.went < 1 && stopped.after === 0 && stopped.again, JSON.stringify(stopped))
    // terminals opened and shut at odd moments of her walks: she keeps clear of everything, and never goes over a
    // line of sight
    const odd = judgeStroll(floor, await stroll(walker, 20, 'odd'), 20)
    check('with terminals opened at odd moments of her walks she keeps clear of everything and goes over no line of sight', odd.problems.length === 0 && odd.opened >= 5, odd.problems.join(' | ') || odd.told[0].replace(/^stroll /, ''))
    // something goes wrong in her part of a frame: she is taken out of the room, and the lobby goes on
    await walker.evaluate(() => { window.__lobby.stage.resume(); window.__lobby.debug.character.update = () => { throw new Error('thrown by the check') } })
    await walker.mouse.move(700, 400)
    await walker.waitForTimeout(700)
    const before = await walker.evaluate(() => window.__lobby.debug.renderer.info.render.frame)
    await walker.mouse.move(900, 500)
    await walker.waitForTimeout(700)
    const gone = await walker.evaluate(() => ({ shown: !!window.__lobby.debug.character, frame: window.__lobby.debug.renderer.info.render.frame }))
    await walker.locator('#dock-games').click()
    const opens = await walker.waitForFunction(() => location.hash === '#/games', null, { timeout: 4000 }).then(() => true, () => false)
    check('when her part of a frame fails she is taken out of the room, and the lobby is drawn and used as before', !gone.shown && gone.frame > before && opens, JSON.stringify({ ...gone, before, opens }))
  }
  await walker.close()

  // at rest the lobby draws less often
  await page.mouse.move(960, 560)
  await page.waitForTimeout(4500)
  const rest = await page.evaluate(() => window.__lobby.debug.drawnPerSecond)
  check('at rest the room is drawn about 30 times a second', rest >= 24 && rest <= 36, `${rest}/s`)

  // losing the graphics context is said, with a way to resume
  await page.evaluate(() => window.__lobby.debug.renderer.getContext().getExtension('WEBGL_lose_context').loseContext())
  await page.waitForTimeout(600)
  check('a lost graphics context is reported with a way to resume', await space(page) === 'lost' && await page.locator('#spaceAction').isVisible() && await page.evaluate(() => !document.getElementById('backdrop').hidden))
  check('no errors in the console', errors.filter((e) => !/context lost|CONTEXT_LOST/i.test(e)).length === 0, errors.join(' | '))
  check('nothing is fetched from another site', foreign.length === 0, foreign.slice(0, 3).join(' '))
  check('the links out lead to the two accounts and nowhere else', stray.length === 0, stray.slice(0, 3).join(' '))
  await context.close()

  // without WebGL: the still, and everything still works
  const plain = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const noGl = await plain.newPage()
  await noGl.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : get.call(this, type, ...rest) } })
  await noGl.goto(`${url}?intro=off&t=12.5&scene=sky#/games`)
  await settled(noGl)
  check('without WebGL: the still is shown and works can be opened', await space(noGl) === 'none' && await noGl.locator('.sheet-foot .btn.primary').isVisible() && await noGl.evaluate(() => document.getElementById('still').naturalWidth > 0))
  await noGl.keyboard.press('Escape')
  await noGl.waitForTimeout(400)
  check('without WebGL: there is no room, and no sign of a terminal can take the focus', !(await signsReachable(noGl)) && await signsNamed(noGl) === 0)
  await plain.close()

  // On a machine that cannot keep up, the automatic level goes down by itself, and soon: the page's scripts are
  // made twenty times slower (which this machine's graphics card is not: a frame takes half a second or so), and
  // the automatic level is begun anew from the best. Nothing is moved after that: the frames a judging takes are
  // drawn whether anything moves or not, and a step down asks for the next level to be judged at once.
  const weak = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const slowed = await weak.newPage()
  await slowed.goto(`${url}?intro=off&sound=off&character=off&t=12.5&scene=sky#/`)
  await slowed.waitForFunction(() => document.documentElement.dataset.space === 'ready', null, { timeout: 120000 })
  await slowed.waitForTimeout(5000)
  const levelBefore = await slowed.evaluate(() => window.__lobby.stage.level)
  check('quality: left as it is, this machine keeps the best level through the judging at the start', levelBefore === 'high', levelBefore)
  // What is owed to the judging is drawn in the room: over the sky alone it is kept (and the sky is not drawn at
  // the full rate for it), and it is drawn once the room is back.
  const kept = await slowed.evaluate(async () => {
    const { stage } = window.__lobby, wait = (ms) => new Promise((next) => setTimeout(next, ms))
    const start = stage.debug.owed
    stage.setRoom(false)
    stage.setQuality('auto')
    await wait(4500)
    const sky = { owed: stage.debug.owed, perSecond: stage.debug.drawnPerSecond }
    stage.setRoom(true)
    const began = performance.now()
    while (stage.debug.owed > 0 && performance.now() - began < 8000) await wait(100)
    return { start, sky, room: { owed: stage.debug.owed, level: stage.level, ms: Math.round(performance.now() - began) } }
  })
  check('quality: the frames owed to the judging are kept over the sky alone, which is not drawn at the full rate for them, and are drawn once the room is back',
    kept.start === 0 && kept.sky.owed === 100 && kept.sky.perSecond <= 36 && kept.room.owed === 0 && kept.room.level === 'high', JSON.stringify(kept))
  const throttle = await weak.newCDPSession(slowed)
  await throttle.send('Emulation.setCPUThrottlingRate', { rate: 20 })
  // (the time is taken in the page: asking from outside takes long itself while the page is this slow)
  const fell = await slowed.evaluate(async () => {
    const { stage } = window.__lobby, began = performance.now(), steps = []
    stage.setQuality('auto')
    let level = stage.level
    while (stage.level !== 'low' && performance.now() - began < 50000) {
      await new Promise((next) => setTimeout(next, 100))
      if (stage.level !== level) { level = stage.level; steps.push([level, Math.round(performance.now() - began)]) }
    }
    return { from: steps.length ? 'high' : level, level: stage.level, steps, ms: Math.round(performance.now() - began), perSecond: stage.debug.drawnPerSecond }
  })
  await throttle.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  check('quality: on a machine made slow, the automatic level goes all the way down to the lightest in half a minute, with nothing moved meanwhile', fell.level === 'low' && fell.ms < 30000, JSON.stringify(fell))
  await slowed.waitForTimeout(800)
  check('quality: at the lightest level the room is still drawn, and the level is remembered for this visit', await space(slowed) === 'ready' && await slowed.evaluate(() => sessionStorage.getItem('pirafu-lobby-level')) === 'low')
  await weak.close()

  // A display of 75 Hz, made up: the page's requestAnimationFrame is replaced by one that calls back on the beat of
  // such a display, and passes a beat over while the page is busy, as a browser does. What is drawn is drawn for
  // real. (Before, the lobby drew every other callback here, 26.7 ms apart, took every frame for late, and went
  // down to the lightest level within six seconds.)
  const paced = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  await paced.addInitScript((hz) => {
    const beat = 1000 / hz, origin = performance.now(), channel = new MessageChannel()
    let waiting = [], id = 0, due = origin + beat
    channel.port1.onmessage = () => {
      const now = performance.now()
      if (now >= due) {
        const at = origin + Math.floor((now - origin) / beat) * beat
        due = at + beat
        const calls = waiting
        waiting = []
        for (const [, call] of calls) call(at)
      }
      channel.port2.postMessage(0)
    }
    channel.port2.postMessage(0)
    window.requestAnimationFrame = (call) => { waiting.push([++id, call]); return id }
    window.cancelAnimationFrame = (n) => { waiting = waiting.filter(([m]) => m !== n) }
  }, 75)
  const pacedPage = await paced.newPage()
  await pacedPage.goto(`${url}?intro=off&sound=off&character=off&t=12.5&scene=sky#/`)
  await pacedPage.waitForFunction(() => document.documentElement.dataset.space === 'ready', null, { timeout: 120000 })
  const on75 = await pacedPage.evaluate(async () => {
    const { stage } = window.__lobby, wait = (ms) => new Promise((next) => setTimeout(next, ms))
    await wait(1500)
    stage.setQuality('auto')
    // something moves all the while, as when the camera is turned
    const began = performance.now()
    while (performance.now() - began < 6500) { stage.wake(300); await wait(100) }
    return { perSecond: stage.debug.drawnPerSecond, level: stage.level }
  })
  check('pacing: on a display of 75 Hz (its callbacks made up) the room is drawn 75 times a second while something moves, and the automatic level stays at the best',
    on75.perSecond >= 70 && on75.perSecond <= 78 && on75.level === 'high', JSON.stringify(on75))
  await paced.close()
}

// ------------------------------------------------------------------ tablet
if (!only || only === 'tablet') {
  const page = await browser.newPage({ viewport: { width: 768, height: 1024 }, hasTouch: true })
  await page.goto(`${url}?intro=off&t=12.5&scene=sky#/`)
  await settled(page)
  await page.waitForTimeout(1500)
  check('tablet: the dock entries fit', !(await page.evaluate(() => [...document.querySelectorAll('.dock a')].some((a) => a.scrollWidth > a.clientWidth + 1))))
  check('tablet: nothing scrolls sideways', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  // the room is on at this width, and the terminals at the sides stand close to the edges of the screen; closer
  // still on a narrower, taller tablet. Every sign shows whole, with room for its focus ring, and its stem under it
  const signsWhole = async () => {
    await page.focus('#dock-games')
    const reached = []
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+Tab')
      await page.waitForTimeout(350)
      reached.push(await page.evaluate(() => {
        const b = document.activeElement, tag = b.closest('.tag'), r = b.getBoundingClientRect(), stem = tag?.querySelector('.tag-stem').getBoundingClientRect()
        return { id: b.id, shown: !!tag && getComputedStyle(tag).opacity === '1', inside: r.left >= 6 && r.top >= 6 && r.right <= innerWidth - 6 && r.bottom <= innerHeight - 6, stem: !!stem && stem.left >= r.left + 12 && stem.right <= r.right - 12 }
      }))
    }
    return { reached, whole: new Set(reached.map((s) => s.id)).size === 4 && reached.every((s) => s.id.startsWith('term-') && s.shown && s.inside && s.stem) }
  }
  const tablet = await signsWhole()
  check('tablet: Tab reaches the four terminals, and every sign shows whole inside the screen', tablet.whole, tablet.whole ? '' : JSON.stringify(tablet.reached))
  await page.setViewportSize({ width: 744, height: 1133 })
  await page.waitForTimeout(1200)
  const narrow = await signsWhole()
  check('narrow tablet: the signs at the sides move in, whole inside the screen, each with its stem under it', narrow.whole, narrow.whole ? '' : JSON.stringify(narrow.reached))
  await page.close()
}

// ------------------------------------------------------------------ the graphics context is lost, and comes back
// (as after sleep, or when the driver is renewed): the room comes back as bright as it was, at every level of quality
if (!only || only === 'context') {
  const sharp = require('sharp')
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  // the middle of the room, clear of the topics, which turn by themselves
  const light = async (page) => { const { channels } = await sharp(await page.screenshot({ clip: { x: 0, y: 300, width: 1280, height: 380 } })).removeAlpha().stats(); return channels.map((c) => Math.round(c.mean)) }
  for (const level of ['high', 'standard', 'low', 'sky']) {
    const page = await context.newPage()
    if (level === 'sky') await page.addInitScript(() => localStorage.setItem('pirafu-lobby-prefs', JSON.stringify({ view: 'sky' })))
    await page.goto(`${url}?intro=off&t=12.5&scene=sky&debug&seed=7&roam=off${level === 'sky' ? '' : `&quality=${level}`}#/`)
    await settled(page)
    // (not the still picture, which stands in for a room that failed and looks the same before and after)
    const live = () => page.evaluate((space) => document.documentElement.dataset.space === space, level === 'sky' ? 'sky' : 'ready')
    const drawn = await live()
    await page.waitForTimeout(3000)
    const was = await light(page)
    await page.evaluate(() => { window.__lose = document.getElementById('gl').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__lose.loseContext() })
    await page.waitForFunction(() => document.documentElement.dataset.space === 'lost')
    await page.waitForTimeout(300)
    await page.evaluate(() => window.__lose.restoreContext())
    await settled(page)
    await page.waitForTimeout(1800)
    const now = await light(page)
    check(`context (${level}): lost and back, the lobby is drawn again, as bright as before`, drawn && await live() && was.every((v, i) => Math.abs(v - now[i]) <= 4), `${was} -> ${now}`)
    await page.close()
  }
  await context.close()
}

// ------------------------------------------------------------------ phone
if (!only || only === 'phone') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  const requests = []
  page.on('request', (r) => requests.push(r.url()))
  await page.goto(`${url}?intro=off&t=12.5&scene=sky#/`)
  await settled(page)
  await page.waitForTimeout(1500)
  check('phone: the 3D room and its resident are not downloaded', !requests.some((u) => /space\.glb|ao_.*\.webp|room\.js|\.vrm|\/character/.test(u)))
  // (of the sound, only the short sounds of the controls are fetched by themselves)
  check('phone: no music and no air is downloaded before it is turned on', requests.filter((u) => /\.mp3$/.test(u)).every((u) => /\/ui-[^/]*\.mp3$/.test(u)))
  await page.focus('#dock-games')
  await page.keyboard.press('Shift+Tab')
  check('phone: with no room there are no terminals to stop at: before the dock, Tab is on the cards', await page.evaluate(() => !!document.activeElement.closest('#lobby')) && !(await signsReachable(page)) && await signsNamed(page) === 0)
  const sizes = await page.evaluate(() => [...document.querySelectorAll('.dock a, .tp-slide.is-on, .tp-bar button, .more, #barBgm')].map((a) => { const r = a.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] }))
  check('phone: every target is at least 30 px wide and 40 px tall', sizes.every(([w, h]) => w >= 30 && h >= 40), JSON.stringify(sizes))
  check('phone: nothing scrolls sideways', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const before = await topicIndex(page)
  const box = await page.locator('.tp-view').boundingBox()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(700)
  check('phone: a swipe turns the banner without opening it', await topicIndex(page) === (before + 1) % await page.locator('.tp-slide').count() && await hash(page) === '#/')
  await page.tap('#dock-tools')
  await page.waitForTimeout(700)
  const foot = await page.locator('.sheet-foot .btn.primary').boundingBox()
  check('phone: the main action is on screen without scrolling', foot && foot.y + foot.height <= 844 && foot.height >= 44, JSON.stringify(foot))
  await page.tap('#dock-settings')
  await page.waitForTimeout(700)
  await openTabOf(page, '#hideUi')
  await page.tap('#hideUi')
  await page.waitForTimeout(900)
  check('phone: the hidden UI can be brought back by touch', await page.locator('#restore').isVisible())
  await page.tap('#restore')
  check('phone: the UI is back', await page.evaluate(() => !document.getElementById('ui').inert))
  // A visitor with a phone may choose the 3D room in the settings: it is fetched and drawn then, the resident comes
  // in, and the lobby is used by touch as before.
  await page.evaluate(() => { location.hash = '#/settings' })
  await page.waitForTimeout(700)
  await choose(page, 'view', 'room')
  const roomOnPhone = await page.waitForFunction(() => document.documentElement.dataset.space === 'ready', null, { timeout: 180000 }).then(() => true, () => false)
  const herOnPhone = roomOnPhone && await page.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 }).then(() => true, () => false)
  await page.evaluate(() => { location.hash = '#/' })
  await page.waitForTimeout(700)
  await page.tap('#dock-games')
  await page.waitForTimeout(900)
  const footInRoom = await page.locator('.sheet-foot .btn.primary').boundingBox()
  check('phone: with the 3D room chosen in the settings, the room is drawn, the resident comes in, and a work is opened by touch as before',
    roomOnPhone && herOnPhone && !!footInRoom && footInRoom.y + footInRoom.height <= 844 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify({ roomOnPhone, herOnPhone, footInRoom }))
  await clearPrefs(page)
  await context.close()

  // the still-image mode loads no 3D code at all
  const light = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  const lightPage = await light.newPage()
  const lightRequests = []
  lightPage.on('request', (r) => lightRequests.push(r.url()))
  await lightPage.goto(`${url}?intro=off&t=18.2&scene=water&quality=still#/`)
  await settled(lightPage)
  await lightPage.waitForTimeout(800)
  check('still-image mode: three.js and the 3D assets are not requested', !lightRequests.some((u) => /three|stage\.js|space\/|\.glb|\.vrm|\/character/.test(u)), lightRequests.filter((u) => /three|stage|glb|vrm|character/.test(u)).slice(0, 2).join(' '))
  check('still-image mode: the still is on screen', await lightPage.evaluate(() => document.getElementById('still').naturalWidth > 0 && document.getElementById('still').classList.contains('is-in')))
  check('still-image mode: no sign of a terminal can take the focus', !(await signsReachable(lightPage)) && await signsNamed(lightPage) === 0)
  await light.close()
}

// ------------------------------------------------------------------ the way in
// Every check above opens the lobby with ?intro=off. Here the intro plays as a visitor meets it.
if (!only || only === 'intro') {
  const size = { viewport: { width: 1366, height: 768 } }
  const open = async (context, tail = '?t=12.5&scene=sky#/') => { const page = await context.newPage(); await page.goto(url + tail, { waitUntil: 'commit' }); await page.waitForSelector('.dock a'); return page }
  const intro = (page) => page.evaluate(() => { const el = document.getElementById('intro'); return el ? ('short' in el.dataset ? 'short' : 'full') : null })
  const over = (page, timeout) => page.waitForFunction(() => !document.getElementById('intro') && 'ready' in document.documentElement.dataset && !('intro' in document.documentElement.dataset), null, { timeout }).then(() => true, () => false)

  const context = await browser.newContext(size)
  const first = await open(context)
  check('intro: the first visit gets the whole of it', await intro(first) === 'full')
  check('intro: it ends by itself and the UI is there', await over(first, 8000) && await first.locator('#dock-games').isVisible())
  await first.reload({ waitUntil: 'commit' }); await first.waitForSelector('.dock a')
  check('intro: not again on a reload', await intro(first) === null && await over(first, 1500))
  const again = await open(context)
  check('intro: a later visit in a new tab gets the brief version', await intro(again) === 'short' && await over(again, 5000))
  await context.close()

  const linked = await browser.newContext(size)
  const work = await open(linked, '?t=12.5&scene=sky#/games')
  check('intro: a link to a page opens the page at once', await intro(work) === null && await work.locator('#sheet.is-in').isVisible())
  await linked.close()

  const keys = await browser.newContext(size)
  const byKey = await open(keys, '?intro=full&t=12.5&scene=sky#/')
  await byKey.keyboard.press('Escape')
  check('intro: a key cuts it short', await over(byKey, 900))
  const byTab = await open(keys, '?intro=full&t=12.5&scene=sky#/')
  await byTab.keyboard.press('Tab')
  check('intro: Tab goes into the lobby and cuts it short', await over(byTab, 900) && await byTab.evaluate(() => !!document.activeElement?.closest('#ui, .skip, a, button')))
  const byClick = await open(keys, '?intro=full&t=12.5&scene=sky#/')
  await byClick.mouse.click(683, 384)
  check('intro: a click cuts it short', await over(byClick, 900))
  // The room late (&slow): while it is waited for, the lids of the porthole are shut and the lobby is not shown.
  // After the 1.5 s the gate allows it opens anyway and ends about 4 s in; the 4 s given here from the moment the
  // wait was seen (about 1.1 s in) end before the watchdog would step in (6.5 s in), so a gate that never opens fails.
  const late = await open(keys, '?intro=full&slow=4000&t=12.5&scene=sky#/')
  const held = await late.waitForFunction(() => {
    if (!document.querySelector('#intro .in-fig.is-waiting')) return false
    const shut = [...document.querySelectorAll('#intro .in-lid b')].every((b) => ['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(getComputedStyle(b).transform))
    return { shut, shown: 'ready' in document.documentElement.dataset }
  }, null, { timeout: 4000 }).then((handle) => handle.jsonValue(), () => null)
  check('intro: while the room is late the porthole stays shut', !!held && held.shut && !held.shown)
  check('intro: it opens by itself when the room stays away', await over(late, 4000))
  // a key pressed while the page is still starting (before the intro is handed the lobby): the lobby is shown all the same
  const hasty = await keys.newPage()
  await hasty.addInitScript(() => {
    new MutationObserver((_, o) => { if (document.getElementById('intro')) { o.disconnect(); dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) } }).observe(document, { childList: true, subtree: true })
  })
  await hasty.goto(url + '?intro=full&t=12.5&scene=sky#/', { waitUntil: 'commit' })
  check('intro: cut short before the page has started, the lobby is shown all the same', await over(hasty, 3000) && await hasty.locator('#dock-games').isVisible())
  await keys.close()

  // storage that cannot even be reached (a browser set to block it): the lobby opens all the same
  const sealed = await browser.newContext(size)
  await sealed.addInitScript(() => { for (const area of ['localStorage', 'sessionStorage']) Object.defineProperty(window, area, { get() { throw new DOMException('The operation is insecure.', 'SecurityError') } }) })
  const bare = await open(sealed).catch(() => null)
  check('intro: with storage blocked the lobby opens all the same', !!bare && await intro(bare) === 'full' && await over(bare, 8000) && await bare.locator('#dock-games').isVisible())
  await sealed.close()

  const calm = await browser.newContext({ ...size, reducedMotion: 'reduce' })
  const still = await open(calm)
  check('intro: with reduced motion the veil only fades', await over(still, 900))
  await calm.close()

  // The notes of the way in (src/sfx.js). A page that is opened by its address may not sound: the way in is silent
  // then, and nothing complains. A page that is reached by a link of the same site may: so the lobby is opened
  // here from a link, pressed, on a page of its own. (Looking into a page from here counts, for the browser, as the
  // visitor's doing, and lets the page sound: the page that is opened by its address is left alone until its way in
  // is over.)
  const sounds = JSON.parse(await readFile(path.join(here, '..', 'sound', 'sounds.json'), 'utf8'))
  const probe = (page) => page.waitForFunction(() => window.__lobby, null, { timeout: 60000 }).then(() => page.evaluate(() => ({ audio: window.__lobby.audio.probe(), sfx: window.__lobby.sfx.probe(), bgm: document.documentElement.dataset.bgm })))
  const quiet = await browser.newContext(size)
  const quietErrors = []
  const direct = await quiet.newPage()
  direct.on('pageerror', (e) => quietErrors.push(e.message))
  direct.on('console', (m) => { if (m.type() === 'error') quietErrors.push(m.text()) })
  await direct.goto(url + '?t=12.5&scene=sky#/', { waitUntil: 'commit' })
  await direct.waitForTimeout(7000)
  const silentWay = await direct.evaluate(() => ({ audio: window.__lobby?.audio.probe(), sfx: window.__lobby?.sfx.probe(), over: !document.getElementById('intro') && 'ready' in document.documentElement.dataset }))
  check('boot: opened by its address, the way in is silent and nothing complains', silentWay.over && silentWay.audio?.context === 'suspended' && silentWay.sfx.told.length === 0 && quietErrors.length === 0, `${silentWay.audio?.context} ${quietErrors.join(' / ')}`)
  await direct.click('#dock-games')
  await direct.waitForTimeout(400)
  const woken = await probe(direct)
  // Her steps on such a page: the way in has made the sound, the browser has not let it run, and she does not ask.
  // (Nothing may be asked of the page while it waits: a question from here counts as the visitor doing something.
  // What happens is noted by the page itself, and read once at the end.)
  const paced = await quiet.newPage()
  await paced.addInitScript(() => {
    window.__paced = { feet: 0, asked: 0, since: null }
    const resume = AudioContext.prototype.resume
    AudioContext.prototype.resume = function (...rest) { window.__paced.asked += 1; return resume.apply(this, rest) }
    const look = setInterval(() => {
      const c = window.__lobby?.debug.character
      if (!c?.shown || !('ready' in document.documentElement.dataset) || document.getElementById('intro')) return
      clearInterval(look)
      c.body.on((what) => { if (what === 'step') window.__paced.feet += 1 })
      setTimeout(() => { window.__paced.since = window.__paced.asked; c.manner.still = true; c.roam.state.more = true; c.roam.state.until = c.roam.clock }, 2000)
    }, 200)
  })
  await paced.goto(url + '?t=12.5&scene=sky&seed=11#/', { waitUntil: 'commit' })
  await paced.waitForTimeout(60000)
  const unasked = await paced.evaluate(() => ({ ...window.__paced, context: window.__lobby?.audio.probe().context, heard: window.__lobby?.sfx.probe().told.filter((t) => t.kind === 'step').length }))
  check('steps: where the sound is there but has not been let run, she walks in silence and the browser is not asked for it', unasked.feet >= 4 && unasked.heard === 0 && unasked.context === 'suspended' && unasked.asked === unasked.since, JSON.stringify(unasked))
  await paced.close()
  check('boot: the first press then sets the sound going', woken.audio.context === 'running' && woken.sfx.told.some((t) => t.name === 'ui-open'), woken.sfx.told.map((t) => t.name).join(' '))
  await quiet.close()

  const loud = await browser.newContext(size)
  const from = async (tail, prefs = null) => {
    const page = await loud.newPage()
    await page.goto(url + '?intro=off&sound=off#/profile')
    await page.waitForSelector('.dock a')
    await page.evaluate(({ href, prefs }) => {
      if (prefs) localStorage.setItem('pirafu-lobby-prefs', JSON.stringify(prefs))
      const a = document.createElement('a'); a.id = 'way'; a.href = href; a.textContent = 'lobby'; a.className = 'skip'
      document.body.prepend(a)
    }, { href: url + tail, prefs })
    await page.focus('#way')
    await Promise.all([page.waitForNavigation({ waitUntil: 'commit' }), page.keyboard.press('Enter')])
    await page.waitForSelector('.dock a')
    return page
  }
  const steps = (kind) => Object.values(sounds.boot[kind]).flat()
  const whole = await from('?intro=full&t=12.5&scene=sky#/')
  await over(whole, 8000)
  const full = await probe(whole)
  const at = (told, name) => told.find((t) => t.name === `boot-${name}`)?.at
  const gaps = (told, kind) => Object.values(sounds.boot[kind]).every((list) => list.every(([name, after]) => Math.abs(at(told, name) - at(told, list[0][0]) - (after - list[0][1])) < 0.002))
  check('boot: reached from a link of the site, the whole way in plays its notes, each once', full.audio.context === 'running' && full.sfx.told.filter((t) => t.kind === 'boot').map((t) => t.name).sort().join() === steps('full').map(([name]) => `boot-${name}`).sort().join(), full.sfx.told.map((t) => t.name).join(' '))
  check('boot: the notes are set on the clock of the sound, at the distances the list gives', gaps(full.sfx.told, 'full'), JSON.stringify(full.sfx.told.map((t) => [t.name, +t.at.toFixed(3)])))
  await whole.close()
  const brief = await from('?intro=short&t=12.5&scene=sky#/')
  await over(brief, 6000)
  const short = await probe(brief)
  check('boot: the brief way in plays its own notes', short.sfx.told.filter((t) => t.kind === 'boot').map((t) => t.name).sort().join() === steps('short').map(([name]) => `boot-${name}`).sort().join() && gaps(short.sfx.told, 'short'), short.sfx.told.map((t) => t.name).join(' '))
  await brief.close()
  // cut short: the notes fall silent, and those that had not begun never do
  const cut = await from('?intro=full&t=12.5&scene=sky#/')
  await cut.waitForFunction(() => 'on' in (document.getElementById('intro')?.dataset ?? {}), null, { timeout: 6000, polling: 50 }).catch(() => {})
  await cut.waitForTimeout(500)
  await cut.keyboard.press('Escape')
  await cut.waitForTimeout(500)
  const afterCut = await probe(cut)
  check('boot: cut short, the notes fall silent, and those of the porthole never begin', afterCut.sfx.boot === 0 && afterCut.sfx.told.some((t) => t.kind === 'boot') && !afterCut.sfx.told.some((t) => /open|land/.test(t.name)), `${afterCut.sfx.boot} still sounding; ${afterCut.sfx.told.map((t) => t.name).join(' ')}`)
  await cut.close()
  // the music is held back until the way in has landed, and is moved into by its notes
  const tune = await from('?intro=full&t=12.5&scene=sky#/', { bgm: 'on', track: 'creative-days-1' })
  const during = await tune.evaluate(() => document.documentElement.dataset.bgm)
  await over(tune, 8000)
  const played = await tune.waitForFunction(() => document.documentElement.dataset.bgm === 'playing', null, { timeout: 15000 }).then(() => true, () => false)
  const then = await probe(tune)
  check('boot: with the music on, it waits for the way in and then begins by itself', during === 'off' && played, `${during} -> ${then.bgm}`)
  check('boot: the notes are in the key of the music that follows', then.sfx.told.filter((t) => t.kind === 'boot').length > 0 && then.sfx.told.filter((t) => t.kind === 'boot').every((t) => Math.abs(t.rate - 2 ** (sounds.keys['creative-days-1'] / 12)) < 1e-6))
  await tune.close()
  await loud.close()

  // opened in a tab behind (from a link of the site, so the browser would let it sound): silent until it is looked at
  const behind = await browser.newContext(size)
  await behind.addInitScript(() => Object.defineProperty(Document.prototype, 'hidden', { get: () => true, configurable: true }))
  const back = await behind.newPage()
  await back.goto(url + '?intro=off&sound=off#/profile')
  await back.waitForSelector('.dock a')
  await back.evaluate((href) => {
    localStorage.setItem('pirafu-lobby-prefs', JSON.stringify({ bgm: 'on', air: 'on' }))
    const a = document.createElement('a'); a.id = 'way'; a.href = href; a.textContent = 'lobby'; a.className = 'skip'
    document.body.prepend(a)
  }, url + '?intro=off&t=12.5&scene=sky#/')
  await back.focus('#way')
  await Promise.all([back.waitForNavigation({ waitUntil: 'commit' }), back.keyboard.press('Enter')])
  await back.waitForSelector('.dock a')
  await back.waitForTimeout(2500)
  const unseen = await probe(back)
  check('sound: opened in a tab behind, nothing sounds', unseen.audio.away && unseen.audio.context !== 'running' && unseen.bgm !== 'playing', `${unseen.audio.context} ${unseen.bgm}`)
  await back.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  const seen = await back.waitForFunction(() => document.documentElement.dataset.bgm === 'playing' && Object.values(window.__lobby.air.probe().layers).some((l) => l.gain > 0.01), null, { timeout: 15000 }).then(() => true, () => false)
  check('sound: looked at, the music and the air begin', seen && (await probe(back)).audio.context === 'running', JSON.stringify((await probe(back)).audio))
  await behind.close()
}

await browser.close()
if (failed) { console.error(`${failed} check(s) failed`); process.exitCode = 1 } else console.log('all checks passed')
