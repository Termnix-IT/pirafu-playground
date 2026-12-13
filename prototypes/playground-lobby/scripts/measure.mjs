// Measures how the lobby loads and how much it costs to draw, so that changes can be compared with numbers.
// Serve the production build first (npm run build && npm run preview), then:
//   node scripts/measure.mjs [--url http://127.0.0.1:5176/] [--runs 3] [--label name] [--only cold|warm|render|live]
// Writes verification/measure-<label>.json and prints a summary.
//
//   cold    a new browser profile for every run: nothing cached, every shader compiled from scratch (a first visit)
//   warm    one profile reused: HTTP cache and the browser's shader cache are filled (a return visit)
//   render  frame cost at rest, while the camera moves and while the resident walks, with the browser's frame limit lifted
//   live    as a visitor has it, frame limits in place: the quality level the lobby settles on, and how evenly the
//           frames come at rest, while the camera moves and while the resident walks (only when asked for with --only)
//
// Add what is to be compared to the query: --query "t=12.5&scene=sky&quality=low", or "...&character=off" for the
// room without its resident.
//
// A weaker device or line can be stood in for (none of these is the real thing; they say how the lobby holds up
// when the same work takes longer):
//   --cpu 4            the page's scripts run 4 times slower
//   --device phone     a phone's screen (390x844 at 3x, touch, a phone's browser name), with the 3D room chosen in the
//                      settings as a visitor with a phone may choose it (by itself the lobby shows a phone the sky alone)
//   --gpu software     no graphics card: the browser draws with the processor
//   --net slow4g       1.6 Mbit/s down, 150 ms to answer;  --net fast4g  9 Mbit/s down, 60 ms
//                      (the room and the resident are then asked for uncompressed, as the public site sends them)
//
// Times are milliseconds from the start of navigation. What cannot be read is left null, never guessed.
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(here, '..', '..', '..', 'package.json'))
const { chromium } = require('@playwright/test')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = arg('--url', 'http://127.0.0.1:5176/')
const runs = Number(arg('--runs', '3'))
const label = arg('--label', 'run')
const only = arg('--only', null)
const [width, height] = arg('--size', '1920x1080').split('x').map(Number)
const query = arg('--query', 't=12.5&scene=sky')
const withResident = !/(^|&)character=off(&|$)/.test(query) && !/(^|&)quality=still(&|$)/.test(query)
const cpu = Number(arg('--cpu', '1'))
const device = arg('--device', null)
const software = arg('--gpu', null) === 'software'
const LINES = { slow4g: { down: 1.6e6, up: 750e3, latency: 150 }, fast4g: { down: 9e6, up: 1.5e6, latency: 60 } }
const line = arg('--net', null)
if (line && !LINES[line]) throw new Error(`--net: one of ${Object.keys(LINES).join(', ')}`)
if (device && device !== 'phone') throw new Error('--device: phone')
const out = path.resolve(here, '..', 'verification')
await mkdir(out, { recursive: true })

const GPU = software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl']
const UNLIMITED = ['--disable-frame-rate-limit', '--disable-gpu-vsync']
const channel = 'chrome'
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' }
const screen = device === 'phone' ? PHONE : { viewport: { width, height } }

// What stands in for a weaker device or line is put on a page before it is opened.
async function weaken(context, page) {
  if (device === 'phone') await page.addInitScript(() => { if (!localStorage.getItem('pirafu-lobby-prefs')) localStorage.setItem('pirafu-lobby-prefs', JSON.stringify({ view: 'room' })) })
  if (cpu === 1 && !line) return
  const session = await context.newCDPSession(page)
  if (cpu !== 1) await session.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  if (line) {
    const { down, up, latency } = LINES[line]
    await session.send('Network.enable')
    await session.send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: down / 8, uploadThroughput: up / 8, latency })
    // (the server of the build compresses these two; the public site does not)
    await page.route(/\.(?:vrm|glb)(?:\?|$)/, (route) => route.continue({ headers: { ...route.request().headers(), 'accept-encoding': 'identity' } }))
  }
}

// Runs in the page before anything else: records when each stage of the lobby is reached.
function recorder() {
  const m = { longTasks: [] }
  window.__m = m
  new PerformanceObserver((list) => { for (const e of list.getEntries()) m.longTasks.push([Math.round(e.startTime), Math.round(e.duration)]) }).observe({ entryTypes: ['longtask'] })
  const mark = (key) => { if (m[key] === undefined) m[key] = Math.round(performance.now()) }
  const poll = () => {
    const root = document.documentElement
    if (!root) { setTimeout(poll, 4); return }   // the script runs before the document has an element
    if (document.querySelector('.dock a')) mark('ui')
    const still = document.querySelector('.backdrop img, #still')
    if (still && still.complete && still.naturalWidth > 0) mark('still')
    if (document.getElementById('gl')?.classList.contains('is-live') || root.dataset.sky === 'live') mark('sky')
    if (root.dataset.space === 'ready') mark('room')
    if (root.dataset.space === 'failed' || root.dataset.space === 'none') mark('failed')
    // (the resident is seen through the lobby's debugging handle: the pages are opened with ?debug)
    if (window.__lobby?.debug?.character?.shown) mark('character')
    if ((m.room === undefined && m.failed === undefined) || (m.room !== undefined && m.character === undefined && performance.now() < m.room + 30000)) setTimeout(poll, 16)
  }
  poll()
}

// (a weaker device or line is given more time before a run is given up)
const slow = line || software ? 6 : Math.max(1, cpu / 2)
async function visit(context, wait = 240000 * slow) {
  const page = await context.newPage()
  await page.addInitScript(recorder)
  await weaken(context, page)
  await page.goto(`${url}?${query}&debug#/`, { waitUntil: 'domcontentloaded', timeout: 60000 * slow })
  await page.waitForFunction(() => window.__m.room !== undefined || window.__m.failed !== undefined, null, { timeout: wait })
  // the resident comes after the room: she is waited for, where she is expected, so that what she brings is counted
  if (withResident) await page.waitForFunction(() => window.__m.character !== undefined || window.__m.failed !== undefined, null, { timeout: 30000 * slow }).catch(() => {})
  await page.waitForTimeout(1500)
  const result = await page.evaluate(() => {
    const m = window.__m
    const paint = Object.fromEntries(performance.getEntriesByType('paint').map((e) => [e.name, Math.round(e.startTime)]))
    const resources = performance.getEntriesByType('resource').map((e) => ({ name: e.name.split('/').pop().split('?')[0], type: e.initiatorType, bytes: e.encodedBodySize, end: Math.round(e.responseEnd) }))
    // the UI is usable once it is on screen and no long task that began before then is still running
    const blocking = m.longTasks.filter(([start]) => start <= (m.ui ?? 0) + 50)
    const interactive = Math.max(m.ui ?? 0, ...blocking.map(([start, duration]) => start + duration))
    return {
      firstPaint: paint['first-contentful-paint'] ?? null, ui: m.ui ?? null, interactive, still: m.still ?? null, sky: m.sky ?? null, room: m.room ?? null, character: m.character ?? null, failed: m.failed ?? null,
      longestTask: Math.max(0, ...m.longTasks.map(([, duration]) => duration)), blockedTotal: m.longTasks.reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0),
      // what holds the page up once the room is on screen (the resident is fetched and built then): [start, length] of each long task
      lateTasks: m.room === undefined ? [] : m.longTasks.filter(([start]) => start > m.room),
      heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null, resources,
    }
  })
  await page.close()
  return result
}

const withoutResources = (run) => Object.fromEntries(Object.entries(run).filter(([key]) => key !== 'resources'))
const median = (values) => { const v = values.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null }
const spread = (values) => { const v = values.filter((x) => x !== null && x !== undefined); return v.length ? [Math.min(...v), Math.max(...v)] : null }
function summarise(list) {
  const keys = ['firstPaint', 'ui', 'interactive', 'still', 'sky', 'room', 'character', 'longestTask', 'blockedTotal', 'heapMB']
  return Object.fromEntries(keys.map((k) => [k, { median: median(list.map((r) => r[k])), range: spread(list.map((r) => r[k])) }]))
}
function transfer(resources) {
  const group = (r) => (/\.glb$/.test(r.name) ? 'space model' : /ao_.*\.webp$/.test(r.name) ? 'space textures' : /\.vrm$|^hiyori-.*\.webp$/.test(r.name) ? 'resident' : /\.(js|mjs)$/.test(r.name) ? 'script' : /\.css$/.test(r.name) ? 'style' : /\.woff2?$/.test(r.name) ? 'font' : /\.(png|webp|jpg|avif|svg)$/.test(r.name) ? 'image' : 'other')
  const totals = {}
  for (const r of resources) { const g = group(r); totals[g] = (totals[g] ?? 0) + r.bytes }
  totals.total = resources.reduce((sum, r) => sum + r.bytes, 0)
  totals.requests = resources.length
  return totals
}

const report = { label, url, query, viewport: `${screen.viewport.width}x${screen.viewport.height}`, runs, at: new Date().toISOString(), cpu, device, gpu: software ? 'software' : 'card', net: line }

if (!only || only === 'cold') {
  const list = []
  for (let i = 0; i < runs; i++) {
    const browser = await chromium.launch({ channel, args: GPU })
    const context = await browser.newContext(screen)
    const r = await visit(context)
    list.push(r)
    console.log('cold', i + 1, JSON.stringify({ ui: r.ui, interactive: r.interactive, still: r.still, sky: r.sky, room: r.room, character: r.character, longestTask: r.longestTask, lateTasks: r.lateTasks }))
    await browser.close()
  }
  report.cold = { summary: summarise(list), transfer: transfer(list[0].resources), runs: list.map(withoutResources) }
}

if (!only || only === 'warm') {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'lobby-measure-'))
  const list = []
  for (let i = 0; i <= runs; i++) {
    // the browser is closed between runs so that its caches are written to disk and read back, as on a return visit
    const context = await chromium.launchPersistentContext(profile, { channel, args: GPU, ...screen })
    const r = await visit(context)
    if (i > 0) { list.push(r); console.log('warm', i, JSON.stringify({ ui: r.ui, interactive: r.interactive, still: r.still, sky: r.sky, room: r.room, character: r.character, longestTask: r.longestTask, lateTasks: r.lateTasks })) }
    await context.close()
  }
  report.warm = { summary: summarise(list), transfer: transfer(list[0].resources), runs: list.map(withoutResources) }
  await rm(profile, { recursive: true, force: true }).catch(() => {})
}

if (!only || only === 'render') {
  // What a frame costs: the lobby's own frame limit is lifted (?bench) and so is the browser's, so every
  // animation frame is a drawn frame and its length is the cost of drawing it.
  const browser = await chromium.launch({ channel, args: [...GPU, ...UNLIMITED] })
  const context = await browser.newContext(screen)
  const open = async (extra) => {
    const opened = await context.newPage()
    await opened.addInitScript(recorder)
    await weaken(context, opened)
    await opened.goto(`${url}?${query}&debug${extra}#/`, { waitUntil: 'domcontentloaded' })
    await opened.waitForFunction(() => window.__m.room !== undefined || window.__m.failed !== undefined, null, { timeout: 240000 * slow })
    if (withResident) await opened.waitForFunction(() => window.__m.character !== undefined || window.__m.failed !== undefined, null, { timeout: 30000 * slow }).catch(() => {})
    await opened.waitForTimeout(4000)
    return opened
  }
  const page = await open('&bench')
  const sample = (ms) => page.evaluate(async (ms) => {
    const times = []
    let prev = performance.now()
    const t0 = prev
    await new Promise((res) => { const f = (now) => { times.push(now - prev); prev = now; if (now - t0 < ms) requestAnimationFrame(f); else res() }; requestAnimationFrame(f) })
    times.sort((a, b) => a - b)
    const at = (p) => +times[Math.min(times.length - 1, Math.floor(times.length * p))].toFixed(2)
    return { frames: times.length, fps: +(times.length / (ms / 1000)).toFixed(1), p50: at(0.5), p95: at(0.95), p99: at(0.99), max: +times[times.length - 1].toFixed(1) }
  }, ms)
  const info = (of = page) => of.evaluate(() => {
    const d = window.__lobby?.debug ?? window.__lobby?.stage?.debug
    if (!d) return null
    const { render, memory, programs } = d.renderer.info
    return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, programs: programs?.length ?? null, pixelRatio: +d.renderer.getPixelRatio().toFixed(2), drawnPerSecond: d.drawnPerSecond ?? null }
  })
  report.render = { rest: await sample(5000), info: await info() }
  await page.evaluate(() => { location.hash = '#/games' })
  report.render.moving = await sample(1200)
  await page.waitForTimeout(1500)
  report.render.terminal = { ...(await sample(3000)), info: await info() }
  // The resident on her way: she is sent off on her next walk at once, and the frames are taken while she walks.
  // (null where she is not in the room, or does not set off in time)
  report.render.walking = null
  if (withResident) {
    await page.evaluate(() => { location.hash = '#/' })
    await page.waitForTimeout(1500)
    const off = await page.evaluate(async () => {
      const c = window.__lobby?.debug?.character
      if (!c?.roam) return false
      c.roam.state.more = true; c.roam.state.until = c.roam.clock
      const t0 = performance.now()
      // (on her way, not turning where she stands before she sets off)
      const walks = () => c.roam.state.name === 'walk' && c.body.moving
      while (!walks() && performance.now() - t0 < 15000) await new Promise((res) => setTimeout(res, 20))
      return walks()
    })
    if (off) {
      await page.waitForTimeout(400)
      const taken = { ...(await sample(2000)), info: await info() }
      // (arrived before the frames were all taken, they are not those of a walk: nothing is reported)
      if (await page.evaluate(() => window.__lobby.debug.character?.roam.state.name === 'walk')) report.render.walking = taken
    }
  }
  report.render.heapMB = await page.evaluate(() => (performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null))
  await page.close()
  // How often the lobby really draws when left alone, with its own frame limit in place.
  const normal = await open('')
  await normal.waitForTimeout(3000)
  report.render.drawnAtRest = (await info(normal))?.drawnPerSecond ?? null
  console.log('render', JSON.stringify(report.render))
  await browser.close()
}

if (only === 'live') {
  // As a visitor has it: nothing lifted, the quality as the query has it (the lobby's own choice unless a level is
  // named). What is counted is the frames the lobby draws, not the browser's: a frame is drawn where the renderer
  // says it has drawn one more.
  const browser = await chromium.launch({ channel, args: GPU })
  const context = await browser.newContext(screen)
  const page = await context.newPage()
  await page.addInitScript(recorder)
  await weaken(context, page)
  await page.goto(`${url}?${query}&debug#/`, { waitUntil: 'domcontentloaded', timeout: 60000 * slow })
  await page.waitForFunction(() => window.__m.room !== undefined || window.__m.failed !== undefined, null, { timeout: 240000 * slow })
  if (withResident) await page.waitForFunction(() => window.__m.character !== undefined || window.__m.failed !== undefined, null, { timeout: 30000 * slow }).catch(() => {})
  const reached = await page.evaluate(() => ({ room: window.__m.room ?? null, character: window.__m.character ?? null, failed: window.__m.failed ?? null }))
  report.live = { reached }
  if (reached.room !== null) {
    const pace = (ms) => page.evaluate(async (ms) => {
      const info = window.__lobby.debug.renderer.info.render
      const drawn = [], seen = []
      let frame = info.frame, last = null, prev = performance.now()
      const t0 = prev
      await new Promise((res) => {
        const f = (now) => {
          seen.push(now - prev); prev = now
          if (info.frame !== frame) { frame = info.frame; if (last !== null) drawn.push(now - last); last = now }
          if (now - t0 < ms) requestAnimationFrame(f); else res()
        }
        requestAnimationFrame(f)
      })
      const stats = (list) => { const v = list.slice().sort((a, b) => a - b); const at = (p) => (v.length ? +v[Math.min(v.length - 1, Math.floor(v.length * p))].toFixed(1) : null); return { perSecond: +(v.length / (ms / 1000)).toFixed(1), p50: at(0.5), p95: at(0.95), max: at(1) } }
      return { drawn: stats(drawn), browser: stats(seen) }
    }, ms)
    const level = () => page.evaluate(() => window.__lobby.stage.level)
    await page.waitForTimeout(2000)
    report.live.levelAtFirst = await level()
    // the camera is sent to a terminal and back a few times: the lobby looks at how this device draws only while
    // it asks for every frame, and steps the quality down if it cannot keep up
    report.live.moving = []
    for (const to of ['#/games', '#/', '#/tools', '#/', '#/games', '#/']) {
      await page.evaluate((h) => { location.hash = h }, to)
      report.live.moving.push(await pace(1500))
      await page.waitForTimeout(1000)
    }
    report.live.level = await level()
    report.live.rest = await pace(6000)
    report.live.walking = null
    if (withResident && reached.character !== null) {
      const off = await page.evaluate(async () => {
        const c = window.__lobby?.debug?.character
        if (!c?.roam) return false
        c.roam.state.more = true; c.roam.state.until = c.roam.clock
        const t0 = performance.now()
        const walks = () => c.roam.state.name === 'walk' && c.body.moving
        while (!walks() && performance.now() - t0 < 20000) await new Promise((res) => setTimeout(res, 20))
        return walks()
      })
      if (off) {
        const taken = await pace(2500)
        if (await page.evaluate(() => window.__lobby.debug.character?.roam.state.name === 'walk')) report.live.walking = taken
      }
    }
    report.live.levelAtEnd = await level()
    Object.assign(report.live, await page.evaluate(() => {
      const m = window.__m, d = window.__lobby.debug
      const late = m.longTasks.filter(([start]) => start > (m.character ?? m.room))
      return { heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null, pixelRatio: +d.renderer.getPixelRatio().toFixed(2), canvas: [d.renderer.domElement.width, d.renderer.domElement.height],
        longTasksOnceThere: late.length, longestOnceThere: Math.max(0, ...late.map(([, length]) => length)), shown: !!d.character?.shown }
    }))
  }
  console.log('live', JSON.stringify(report.live))
  await browser.close()
}

await writeFile(path.join(out, `measure-${label}.json`), JSON.stringify(report, null, 2) + '\n')
if (report.cold) console.log('cold summary', JSON.stringify(report.cold.summary), JSON.stringify(report.cold.transfer))
if (report.warm) console.log('warm summary', JSON.stringify(report.warm.summary))
