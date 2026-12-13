// Opens the lobby in the two engines that scripts/check.mjs does not use, Firefox and WebKit (the engine of Safari),
// and in WebKit with the screen of an iPhone, and reports whether the room is drawn, the resident comes in and
// walks, and the lobby is used as ever. A short look, not the whole of check.mjs.
// The two browsers are not installed by `npm run browser:install`; once, at the repository root:
//   npx playwright install firefox webkit
// Serve the production build first (npm run build && npm run preview), then:
//   node scripts/browsers.mjs [--url http://127.0.0.1:5176/] [--only firefox|webkit|iphone] [--shots <directory>]
// Exits with 1 if anything fails.
//
// These are the builds Playwright ships, on this machine: WebKit here is not Safari on a Mac or an iPhone. On
// Windows it has no Web Audio at all, so nothing of the sound is checked in it (the lobby is to run without).
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(here, '..', '..', '..', 'package.json'))
const { firefox, webkit, devices } = require('@playwright/test')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = arg('--url', 'http://127.0.0.1:5176/')
const only = arg('--only', null)
const shots = arg('--shots', null)
if (shots) await mkdir(shots, { recursive: true })

let failed = 0
function check(name, ok, detail = '') { if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? '  ' + detail : ''}`) }

const RUNS = [
  { name: 'firefox', type: firefox, context: { viewport: { width: 1280, height: 800 } } },
  { name: 'webkit', type: webkit, context: { viewport: { width: 1280, height: 800 } } },
  // (by itself the lobby shows a phone the sky alone: the 3D room is chosen in the settings, as a visitor may)
  { name: 'iphone', type: webkit, context: { ...devices['iPhone 14'] }, room: true },
]
for (const run of RUNS) {
  if (only && only !== run.name) continue
  let browser
  try { browser = await run.type.launch() } catch (err) { check(`${run.name}: the browser starts`, false, String(err.message).split('\n')[0]); continue }
  const context = await browser.newContext(run.context)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  if (run.room) await page.addInitScript(() => { if (!localStorage.getItem('pirafu-lobby-prefs')) localStorage.setItem('pirafu-lobby-prefs', JSON.stringify({ view: 'room' })) })
  // (taking a picture, Playwright puts a style of its own into the page, which the build's policy refuses and
  // WebKit says so in the console: pictures are taken only when asked for, and that line is not counted)
  const shot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${run.name}-${name}.png`) }) }
  try {
    await page.goto(`${url}?intro=off&t=12.5&scene=sky&seed=11&debug#/`, { timeout: 120000 })
    const gl = await page.evaluate(() => {
      const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2')
      return { webgl2: !!gl, renderer: gl ? gl.getParameter(gl.RENDERER) : null, sound: typeof AudioContext !== 'undefined', browser: navigator.userAgent.replace(/^.*?(Firefox\/[\d.]+|Version\/[\d.]+).*$/, '$1') }
    })
    console.log(`     ${run.name}: ${JSON.stringify(gl)}`)
    await page.waitForFunction(() => ['ready', 'sky', 'still', 'failed', 'none', 'lost'].includes(document.documentElement.dataset.space), null, { timeout: 600000 })
    const space = await page.evaluate(() => document.documentElement.dataset.space)
    check(`${run.name}: the room is drawn`, space === 'ready', `"${space}"`)
    if (space === 'ready') {
      const came = await page.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 240000 }).then(() => true, () => false)
      check(`${run.name}: the resident comes into the room`, came)
      await page.waitForTimeout(2000)
      await shot('room')
      if (came) {
        const walk = await page.evaluate(async () => {
          const d = window.__lobby.debug, c = d.character, from = [c.body.root.x, c.body.root.z]
          c.roam.state.more = true; c.roam.state.until = c.roam.clock
          const t0 = performance.now()
          while (!(c.roam.state.name === 'walk' && c.body.moving) && performance.now() - t0 < 20000) await new Promise((next) => setTimeout(next, 50))
          const clock = c.roam.clock
          await new Promise((next) => setTimeout(next, 4000))
          return { moved: +Math.hypot(c.body.root.x - from[0], c.body.root.z - from[1]).toFixed(2), herSeconds: +(c.roam.clock - clock).toFixed(1), perSecond: d.drawnPerSecond, level: window.__lobby.stage.level }
        })
        // (her time runs with the frames: where they come slowly, less of it passes)
        check(`${run.name}: sent on her way she walks, and her time passes as the clock does`, walk.moved > 0.5 && walk.herSeconds > 3, JSON.stringify(walk))
        await shot('walk')
      }
      await page.click('#dock-games')
      check(`${run.name}: a work is opened from the dock`, await page.waitForSelector('#sheet.is-in .work-title', { timeout: 8000 }).then(() => true, () => false) && await page.locator('.sheet-foot .btn.primary').isVisible())
      await page.keyboard.press('Escape')
      await page.evaluate(() => { location.hash = '#/settings' })
      await page.waitForTimeout(800)
      await page.click('#tab-draw')
      await page.locator('input[name="resident"][value="off"]').check({ force: true })
      await page.waitForTimeout(1000)
      const gone = await page.evaluate(() => window.__lobby.debug.character === null)
      await page.locator('input[name="resident"][value="on"]').check({ force: true })
      const back = await page.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 240000 }).then(() => true, () => false)
      check(`${run.name}: the setting sends the resident away and brings her back`, gone && back, `away ${gone}, back ${back}`)
      await shot('settings')
      const held = await page.evaluate(() => { const info = window.__lobby.debug.renderer.info; return { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs.length } })
      console.log(`     ${run.name}: held on the graphics card ${JSON.stringify(held)}; sound ${JSON.stringify(await page.evaluate(() => window.__lobby.audio.probe().context))}`)
    }
  } catch (err) { check(`${run.name}: the look is carried through`, false, String(err.message).split('\n')[0]) }
  const own = errors.filter((e) => !(shots && /Refused to apply a stylesheet/.test(e)))
  check(`${run.name}: no errors in the console`, own.length === 0, own.slice(0, 3).join(' | '))
  await browser.close()
}
console.log(failed ? `${failed} FAILED` : 'all checks passed')
process.exit(failed ? 1 : 0)
