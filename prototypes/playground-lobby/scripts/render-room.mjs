// Photographs the room with its resident in it, for the places that show the lobby to somebody who is not there yet:
//   og-image.jpg                        the picture of the lobby's page where its address is shared (1200x630)
//   topics/studio/room.webp             the room in the banner of the topic "lobby" (then run render-banners.mjs)
//   ../../src/assets/lobby-<day|night>  the way to the lobby on the portal's home page, for its two themes
// Start the dev server first (npm run dev), then:  node scripts/render-room.mjs [--url http://127.0.0.1:5175/] [--only og-image]
// Run it again whenever the room, its light or its resident changes in a way that shows here, and commit what it wrote.
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const lobby = path.resolve(here, '..'), portal = path.resolve(lobby, '..', '..')
const require = createRequire(path.join(portal, 'package.json'))
const { chromium } = require('@playwright/test')
const sharp = require('sharp')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = arg('--url', 'http://127.0.0.1:5175/'), only = arg('--only', null)

// from where, and at what: the terminals to both sides of her; and her from near, to the right of the words of the banner
const VIEW = { front: [[1.2, 1.55, 7.4], [-0.2, 1.7, -5]], aside: [[1.2, 1.42, 4.3], [-11.2, 1.3, -5]] }
const DOOR = path.join(portal, 'src', 'assets')
const PICTURES = [
  { name: 'og-image', hour: 12.5, view: 'front', size: [1200, 630], write: (png) => sharp(png).jpeg({ quality: 86, mozjpeg: true }).toFile(path.join(lobby, 'og-image.jpg')) },
  { name: 'topic', hour: 18.2, view: 'aside', size: [1260, 540], write: (png) => sharp(png).webp({ quality: 90 }).toFile(path.join(lobby, 'topics', 'studio', 'room.webp')) },
  ...[['day', 12.5], ['night', 22]].map(([key, hour]) => ({
    name: `door-${key}`, hour, view: 'front', size: [1280, 548],
    write: async (png) => {
      await sharp(png).resize(640).webp({ quality: 80 }).toFile(path.join(DOOR, `lobby-${key}-640.webp`))
      return sharp(png).webp({ quality: 80 }).toFile(path.join(DOOR, `lobby-${key}-1280.webp`))
    },
  })),
]

const launchArgs = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl']
let browser = null
for (const channel of [undefined, 'chrome', 'msedge']) {
  try { browser = await chromium.launch({ args: launchArgs, ...(channel ? { channel } : {}) }); break } catch { continue }
}
if (!browser) throw new Error('No Chromium-based browser found. Run "npm run browser:install" at the repository root.')
for (const { name, hour, view, size: [width, height], write } of PICTURES) {
  if (only && name !== only) continue
  // drawn at twice the size and brought down: finer edges than the lobby itself has
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 })
  page.on('pageerror', (e) => console.error('page error:', e.message))
  await page.goto(`${url}?debug&intro=off&ui=hidden&roam=off&t=${hour}&scene=water#/`)
  await page.waitForFunction(() => window.__lobby?.debug.character?.shown, null, { timeout: 180000 })
  await page.evaluate(([pos, look]) => {
    document.querySelector('.restore').style.display = 'none'
    window.__lobby.stage.setQuality('high')
    window.__lobby.debug.view(pos, look)
  }, VIEW[view])
  // she looks towards the camera, which a moment of standing may have turned her away from
  for (let i = 0; i < 12; i++) { await page.evaluate(() => window.__lobby.debug.character.body.look(0.1, 0)); await page.waitForTimeout(200) }
  const info = await write(await sharp(await page.screenshot({ type: 'png' })).resize(width, height).png().toBuffer())
  console.log(`${name} ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)} KB`)
  await page.close()
}
await browser.close()
