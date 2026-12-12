// What the tools here that look at the resident share: a Chromium with the GPU on, and the lobby opened in it
// with the room drawn and the resident arrived. The lobby's dev server must be running
// (npm run dev in prototypes/playground-lobby, port 5175). Do not edit sources while a tool runs.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const here = path.dirname(fileURLToPath(import.meta.url))
/** Where the tools put what they make. Not kept in the repository. */
export const verification = path.resolve(here, '..', 'verification')

/** The value that follows `flag` among the arguments, or `fallback`. */
export const option = (args, flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback)
/** "x,y,z;x,y,z": where the camera stands and what it looks at. */
export const viewOf = (text) => (text ? text.split(';').map((p) => p.split(',').map(Number)) : null)

// the Chromium installed for the e2e tests, or a browser already on this machine
async function launch() {
  const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl']
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try { return await chromium.launch({ args, ...(channel ? { channel } : {}) }) } catch { continue }
  }
  throw new Error('No Chromium-based browser found. Run "npm run browser:install" at the repository root.')
}

/**
 * Opens the lobby and waits for the room and its resident. Without `ui=` in the query the web UI is hidden, and
 * without `roam=` she stays where she arrives (roam=off) and does nothing by herself, so that a tool can move her
 * as it likes.
 * Every tool takes --url: with the production build served (npm run preview, port 5176), the build is looked at
 * under the site's content security policy. `debug` is always in the query, which is what makes the build hand
 * out the handle the tools work with.
 * @returns {Promise<{ browser: import('@playwright/test').Browser, page: import('@playwright/test').Page, errors: string[] }>}
 */
export async function openLobby({ query = 't=12.5&scene=sky', width = 1280, height = 720, url = option(process.argv, '--url', 'http://127.0.0.1:5175/') } = {}) {
  const browser = await launch()
  const page = await browser.newPage({ viewport: { width, height } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
  await page.goto(`${url}?debug&intro=off&sound=off&${query.includes('ui=') ? '' : 'ui=hidden&'}${query.includes('roam=') ? '' : 'roam=off&'}${query}#/`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForFunction(() => document.documentElement.dataset.space === 'ready', null, { timeout: 180000 })
  await page.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 })
  // where she does not go about, she also does none of the small things of one who stands (manner.js), and keeps
  // her eyes ahead; a tool that wants them sets d.character.manner.still = false
  if (!query.includes('roam=') || query.includes('roam=off')) await page.evaluate(() => { const c = window.__lobby.debug.character; c.manner.still = true; c.body.hold({ stand: 0, lean: 0, tilt: 0, lift: 0, hands: 0, reach: 0 }); c.body.look(0, 0) })
  return { browser, page, errors }
}

/**
 * Runs `setup` in the page: the text of a function body that gets d (the stage's debug handle), c (the
 * resident) and b (her body), and starts what is to be looked at, for example
 *   "b.walk([{ x: 2, z: 5 }])"
 * It may leave a timeline of later doings: d.timeline = [{ at: seconds, run() {} }, ...].
 */
export function runSetup(page, setup) {
  return page.evaluate((text) => {
    const d = window.__lobby.debug
    d.timeline = []
    if (text) new Function('d', 'c', 'b', text)(d, d.character, d.character.body)
    d.timeline.sort((a, b) => a.at - b.at)
  }, setup)
}
