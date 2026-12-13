// Leaves the lobby open for a long time, as a visitor who keeps the tab in front does, and reports whether anything
// piles up or goes wrong meanwhile: memory, what is held on the graphics card, the pace of the frames, errors, and
// where the resident went. Then it uses the lobby hard for a while (every page, every setting, over and over) and
// looks at the same things again.
// Serve the production build first (npm run build && npm run preview), then:
//   node scripts/soak.mjs [--url http://127.0.0.1:5176/] [--minutes 30] [--busy 8] [--label soak] [--query "seed=11"]
//                         [--sound on|off] [--size 1920x1080]
//   --minutes  how long the lobby is left alone
//   --busy     how many rounds of hard use follow (0 for none)
//   --query    what is added to the address: "seed=11&character=off" for the room without its resident, to compare
// Writes verification/soak-<label>.json, prints a line every half minute, and exits with 1 if anything is found.
//
// The load of the processor and of the graphics card, and the memory of the graphics card, are read from the
// system: the first from the browser itself, the other two from Windows (elsewhere they are left null).
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { measureFloor, judgeStroll } from './floor.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(here, '..', '..', '..', 'package.json'))
const { chromium } = require('@playwright/test')
const args = process.argv.slice(2)
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const url = arg('--url', 'http://127.0.0.1:5176/')
const minutes = Number(arg('--minutes', '30'))
const rounds = Number(arg('--busy', '8'))
const label = arg('--label', 'soak')
const query = arg('--query', 'seed=11')
const sound = arg('--sound', 'on') === 'on'
const [width, height] = arg('--size', '1920x1080').split('x').map(Number)
const withResident = !/(^|&)character=off(&|$)/.test(query)
const out = path.resolve(here, '..', 'verification')
await mkdir(out, { recursive: true })

const EVERY = 30   // seconds between two looks at the page
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const median = (values) => { const v = values.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null }
const MB = (bytes) => +(bytes / 1048576).toFixed(1)

// Runs in the page before anything else. It keeps what the looks from outside would miss: the tasks that held the
// page up, the gaps between the browser's frames, and where the resident is ten times a second.
// (Where she is goes into room made for it beforehand: kept in a list that grows, it would itself be memory that
// piles up, a megabyte or so in half an hour, and be taken for the lobby's.)
function recorder(points) {
  const m = { longTasks: [], gaps: [], trail: new Float32Array(points * 3), trailed: 0, stalled: 0, began: null, counts: null, lost: 0 }
  window.__soak = m
  new PerformanceObserver((list) => { for (const e of list.getEntries()) m.longTasks.push([Math.round(e.startTime), Math.round(e.duration)]) }).observe({ entryTypes: ['longtask'] })
  let prev = performance.now()
  const frame = (now) => { m.gaps.push(now - prev); prev = now; requestAnimationFrame(frame) }
  requestAnimationFrame(frame)
  let stuck = 0, last = null, watched = false
  setInterval(() => {
    const d = window.__lobby?.debug, c = d?.character
    if (d && !watched) { watched = true; d.renderer.domElement.addEventListener('webglcontextlost', () => { m.lost += 1 }) }
    if (!m.tracking || !c?.shown || !c.roam) { last = null; stuck = 0; return }
    const b = c.body
    if (m.began === null) { m.began = c.roam.clock; m.counts = { ...c.manner.state.counts } }
    if (m.trailed < points) { m.trail.set([b.root.x, b.root.z, c.roam.state.name === 'walk' ? 1 : 0], m.trailed * 3); m.trailed += 1 }
    // on her way, she gets somewhere or turns: time with neither is time lost (as scripts/floor.mjs counts it)
    const moved = !last || Math.hypot(b.root.x - last.x, b.root.z - last.z) > 0.004 || Math.abs(b.root.yaw - last.yaw) > 0.004
    stuck = b.moving && !moved ? stuck + 0.1 : 0
    m.stalled = Math.max(m.stalled, stuck)
    last = { x: b.root.x, z: b.root.z, yaw: b.root.yaw }
  }, 100)
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=document-user-activation-required'] })
const context = await browser.newContext({ viewport: { width, height } })
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`${new Date().toISOString()} ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error') errors.push(`${new Date().toISOString()} ${m.text()}`) })
const warnings = []
page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text().slice(0, 200)) })
// (the two links out are never followed here; anything that asks for another site is refused)
await context.route((to) => /^https?:$/.test(to.protocol) && to.origin !== new URL(url).origin, (route) => route.abort())
await page.addInitScript(recorder, Math.ceil((minutes + 5) * 600))
// The sounds: the music and the air are turned on as a visitor would have left them, so that everything that can
// sound over a long stay does. They begin at the first press, as in any browser.
if (sound) await page.addInitScript(() => { if (!localStorage.getItem('pirafu-lobby-prefs')) localStorage.setItem('pirafu-lobby-prefs', JSON.stringify({ bgm: 'on', air: 'on' })) })
const cdp = await context.newCDPSession(page)
const system = await browser.newBrowserCDPSession()
await cdp.send('Performance.enable')

// ---------------------------------------------------------------- what is read from the system
// The processes of the browser, with the seconds of processor time each has used so far.
async function processes() {
  const { processInfo } = await system.send('SystemInfo.getProcessInfo').catch(() => ({ processInfo: [] }))
  const of = (type) => processInfo.filter((p) => p.type === type)
  return { renderer: of('renderer').reduce((sum, p) => sum + p.cpuTime, 0), gpu: of('GPU').reduce((sum, p) => sum + p.cpuTime, 0), gpuPid: of('GPU')[0]?.id ?? null }
}
// What Windows counts for the browser's graphics process: how busy the graphics card is with it (percent of its
// 3D engine) and how much of the card's memory it holds (bytes, the card's own and what it shares with the PC).
function card(pid) {
  if (process.platform !== 'win32' || pid === null) return Promise.resolve(null)
  const script = `$e = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name like 'pid[_]${pid}[_]%engtype[_]3D'" | Measure-Object -Property UtilizationPercentage -Sum; `
    + `$m = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -Filter "Name like 'pid[_]${pid}[_]%'"; `
    + `@{ busy = [double]$e.Sum; own = [double](($m | Measure-Object -Property DedicatedUsage -Sum).Sum); shared = [double](($m | Measure-Object -Property SharedUsage -Sum).Sum); seen = @($m).Count } | ConvertTo-Json -Compress`
  return new Promise((done) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 20000, windowsHide: true }, (err, stdout) => {
      try { const got = JSON.parse(stdout); done(got.seen ? { busy: +got.busy.toFixed(1), ownMB: MB(got.own), sharedMB: MB(got.shared) } : null) } catch { done(null) }
    })
  })
}

// ---------------------------------------------------------------- one look at the page
let before = null
async function look(note) {
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {})
  const [{ usedSize }, { metrics }, now, inPage] = await Promise.all([
    cdp.send('Runtime.getHeapUsage'),
    cdp.send('Performance.getMetrics'),
    processes(),
    page.evaluate(() => {
      const m = window.__soak, d = window.__lobby?.debug, c = d?.character
      const gaps = m.gaps.splice(0).sort((a, b) => a - b)
      const at = (p) => (gaps.length ? +gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * p))].toFixed(1) : null)
      const tasks = m.longTasks.splice(0)
      const memory = d?.renderer.info.memory
      return {
        space: document.documentElement.dataset.space ?? '', level: window.__lobby?.stage.level ?? null,
        geometries: memory?.geometries ?? null, textures: memory?.textures ?? null, programs: d?.renderer.info.programs?.length ?? null,
        drawn: d?.drawnPerSecond ?? null, frames: gaps.length, gap50: at(0.5), gap95: at(0.95), gap99: at(0.99), gapMax: at(1),
        longTasks: tasks.length, longest: Math.max(0, ...tasks.map(([, length]) => length)),
        resident: c ? { shown: !!c.shown, state: c.roam?.state.name ?? null, at: c.roam?.state.at ?? c.roam?.state.to ?? null, act: c.roam?.state.act ?? null } : null,
        sound: window.__lobby?.audio?.probe?.().context ?? null, lost: m.lost,
      }
    }),
  ])
  const seen = await card(now.gpuPid)
  const metric = (name) => metrics.find((x) => x.name === name)?.value ?? null
  const t = Date.now()
  const load = before ? { renderer: +((now.renderer - before.cpu.renderer) / ((t - before.t) / 1000) * 100).toFixed(1), gpu: +((now.gpu - before.cpu.gpu) / ((t - before.t) / 1000) * 100).toFixed(1) } : null
  before = { t, cpu: now }
  return { note, heapMB: MB(usedSize), nodes: metric('Nodes'), listeners: metric('JSEventListeners'), cpu: load, card: seen, ...inPage }
}
const told = (s) => `${s.note.padEnd(9)} heap ${String(s.heapMB).padStart(5)} MB  nodes ${s.nodes}  held ${s.geometries}/${s.textures}/${s.programs}  drawn ${s.drawn ?? '-'}/s  gap ${s.gap50}/${s.gap95}/${s.gapMax} ms  long ${s.longTasks} (${s.longest} ms)`
  + `  cpu ${s.cpu ? `${s.cpu.renderer}%+${s.cpu.gpu}%` : '-'}  card ${s.card ? `${s.card.busy}% ${s.card.ownMB}+${s.card.sharedMB} MB` : '-'}  ${s.resident ? `${s.resident.shown ? '' : '(not shown) '}${s.resident.state} ${s.resident.at ?? ''} ${s.resident.act ?? ''}` : 'nobody'}  ${s.level}`

// ---------------------------------------------------------------- left alone
const report = { label, url, query, viewport: `${width}x${height}`, minutes, rounds, sound, at: new Date().toISOString(), problems: [] }
const problem = (text) => { report.problems.push(text); console.log('PROBLEM ' + text) }
await page.goto(`${url}?${query}&debug#/`, { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => ['ready', 'failed', 'none'].includes(document.documentElement.dataset.space), null, { timeout: 240000 })
if (await page.evaluate(() => document.documentElement.dataset.space) !== 'ready') { problem('the room was not drawn'); await browser.close(); process.exit(1) }
if (withResident) await page.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 }).catch(() => problem('the resident did not come into the room within a minute'))
// the first press: from here on the lobby may sound
await page.mouse.click(Math.round(width / 2), Math.round(height * 0.45))
await page.keyboard.press('Escape')
await page.evaluate(() => { location.hash = '#/' })
await wait(5000)
await page.evaluate(() => { window.__soak.tracking = true; window.__soak.longTasks.length = 0; window.__soak.gaps.length = 0 })

const idle = []
const started = Date.now()
idle.push(await look('0:00'))
console.log(told(idle[0]))
while (Date.now() - started < minutes * 60000) {
  await wait(Math.max(0, EVERY * 1000 * idle.length - (Date.now() - started)))
  const s = Math.round((Date.now() - started) / 1000)
  const one = await look(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
  idle.push(one)
  console.log(told(one))
}
report.idle = { samples: idle }

// What the time alone came to: the first minutes against the last ones. (The very first looks are left out: the
// lobby is still fetching what it fetches late, the sounds among it.)
{
  const early = idle.slice(2, Math.max(6, Math.ceil(idle.length * 0.2))), late = idle.slice(-Math.max(4, Math.ceil(idle.length * 0.2)))
  const from = (list, key) => median(list.map(key))
  const growth = (key) => [from(early, key), from(late, key)]
  const heap = growth((s) => s.heapMB), nodes = growth((s) => s.nodes), listeners = growth((s) => s.listeners)
  const held = ['geometries', 'textures', 'programs'].map((k) => [k, ...growth((s) => s[k])])
  const own = growth((s) => s.card?.ownMB), shared = growth((s) => s.card?.sharedMB)
  const steady = idle.slice(2)
  report.idle.summary = {
    heapMB: heap, nodes, listeners, held: Object.fromEntries(held.map(([k, a, b]) => [k, [a, b]])), cardOwnMB: own, cardSharedMB: shared,
    cpuRenderer: median(steady.map((s) => s.cpu?.renderer)), cpuGpuProcess: median(steady.map((s) => s.cpu?.gpu)), cardBusy: median(steady.map((s) => s.card?.busy)),
    drawnPerSecond: median(steady.map((s) => s.drawn)), gap95: [from(early, (s) => s.gap95), from(late, (s) => s.gap95)], gapMax: Math.max(...steady.map((s) => s.gapMax ?? 0)),
    longTasks: steady.reduce((sum, s) => sum + s.longTasks, 0), longestTask: Math.max(0, ...steady.map((s) => s.longest)),
    levels: [...new Set(idle.map((s) => s.level))],
  }
  if (heap[1] - heap[0] > Math.max(5, heap[0] * 0.2)) problem(`left alone, the script memory grew from ${heap[0]} to ${heap[1]} MB`)
  if (nodes[1] - nodes[0] > Math.max(20, nodes[0] * 0.05)) problem(`left alone, the page grew from ${nodes[0]} to ${nodes[1]} elements`)
  if (listeners[1] - listeners[0] > Math.max(20, listeners[0] * 0.1)) problem(`left alone, the listeners grew from ${listeners[0]} to ${listeners[1]}`)
  for (const [k, a, b] of held) if (b > a + (k === 'programs' ? 2 : 0)) problem(`left alone, the ${k} held on the graphics card grew from ${a} to ${b}`)
  if (own[0] !== null && own[1] - own[0] > Math.max(32, own[0] * 0.2)) problem(`left alone, the memory of the graphics card held by the browser grew from ${own[0]} to ${own[1]} MB`)
  if (report.idle.summary.longestTask > 500) problem(`left alone, a task held the page up for ${report.idle.summary.longestTask} ms`)
  if (idle.some((s) => s.lost)) problem('the graphics context was lost')
  if (idle.at(-1).space !== 'ready') problem(`left alone, the room is no longer drawn ("${idle.at(-1).space}")`)
  if (withResident && !idle.at(-1).resident?.shown) problem('left alone, the resident is no longer in the room')
}

// Where she went in that time, judged as the long strolls of scripts/check.mjs are: clear of everything, never
// stuck, at every kind of thing she does, and not to and fro between two places.
if (withResident) {
  const floor = await measureFloor(page)
  const walk = await page.evaluate(() => {
    const m = window.__soak, c = window.__lobby.debug.character
    m.tracking = false
    const small = {}
    for (const [name, n] of Object.entries(c.manner.state.counts)) if (n > (m.counts?.[name] ?? 0)) small[name] = n - (m.counts?.[name] ?? 0)
    const trail = Array.from({ length: m.trailed }, (_, i) => [+m.trail[i * 3].toFixed(3), +m.trail[i * 3 + 1].toFixed(3), m.trail[i * 3 + 2]])
    return { trail, log: c.roam.log.slice(), began: m.began ?? 0, seconds: c.roam.clock - (m.began ?? 0), small, stalled: m.stalled, sight: null, seed: c.roam.seed, opened: 0, over: 0 }
  })
  const lived = +(walk.seconds / 60).toFixed(1)
  const judged = judgeStroll(floor, walk, lived)
  for (const line of judged.told) console.log(line)
  report.stroll = { minutes: lived, told: judged.told, problems: judged.problems, places: judged.places ?? null, log: walk.log.filter((e) => e.t >= walk.began) }
  // (a short stay cannot show every thing she does: only what went wrong on the way is counted then)
  for (const text of judged.problems) if (lived >= 20 || /came within|stuck|went wrong/.test(text)) problem(`her stroll: ${text}`)
  if (Math.abs(lived - minutes) > minutes * 0.05 + 0.5) problem(`her time ran ${lived} minutes while ${minutes} passed`)
}

// ---------------------------------------------------------------- used hard
// One round is what a restless visitor does: through every page at speed, a work opened and shut, every setting to
// every value and back, the resident sent away and asked back, the UI hidden, the tab left and come back to.
const openTabOf = (selector) => page.evaluate((sel) => { const panel = document.querySelector(sel)?.closest('[role="tabpanel"]'); if (panel?.hidden) document.getElementById(panel.getAttribute('aria-labelledby')).click() }, selector)
const choose = async (name, value, pause = 350) => { const sel = `input[name="${name}"][value="${value}"]`; await openTabOf(sel); await page.locator(sel).check({ force: true }); await wait(pause) }
const go = async (to, pause = 150) => { await page.evaluate((h) => { location.hash = h }, to); await wait(pause) }
const comes = () => page.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 60000 }).then(() => true, () => false)
async function round(n) {
  for (let twice = 0; twice < 2; twice += 1) for (const to of ['#/games', '#/tools', '#/x', '#/youtube', '#/profile', '#/updates', '#/settings', '#/']) await go(to)
  await go('#/games/dopasweeper', 1800)
  await go('#/tools', 1200)
  await go('#/', 600)
  await go('#/settings', 500)
  for (const scene of ['cloud', 'water', 'sky']) await choose('scene', scene, 600)
  for (const time of ['morning', 'evening', 'night', 'auto']) await choose('time', time, 600)
  for (const quality of ['low', 'standard', 'still', 'high', 'auto']) await choose('quality', quality, 900)
  for (const view of ['sky', 'room', 'auto']) await choose('view', view, 1200)
  if (withResident) {
    await choose('resident', 'off', 900)
    await choose('resident', 'on')
    if (!(await comes())) problem(`round ${n}: asked back, the resident did not come into the room within a minute`)
    await choose('roam', 'off', 600)
    await choose('roam', 'on', 300)
  }
  await choose('motion', 'reduce', 500)
  await choose('motion', 'system', 300)
  await choose('opaque', 'on', 300)
  await choose('opaque', 'off', 300)
  await openTabOf('#hideUi')
  await page.click('#hideUi')
  await wait(600)
  await page.keyboard.press('Escape')
  await wait(300)
  // the tab is left for a moment, and come back to
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  await wait(1500)
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')) })
  await go('#/', 4000)
}
if (rounds > 0) {
  const busy = []
  for (let n = 1; n <= rounds; n += 1) {
    await round(n)
    const one = await look(`round ${n}`)
    busy.push(one)
    console.log(told(one))
  }
  await wait(15000)
  busy.push(await look('rested'))
  console.log(told(busy.at(-1)))
  report.busy = { samples: busy }
  // The first round is what the lobby holds once everything has been used once (every level of quality, every
  // scene and time of day has its own programs and pictures): from then on nothing more is to pile up.
  const first = busy[0], last = busy.at(-1)
  if (last.heapMB - first.heapMB > Math.max(5, first.heapMB * 0.2)) problem(`used hard, the script memory grew from ${first.heapMB} to ${last.heapMB} MB`)
  if (last.nodes - first.nodes > Math.max(20, first.nodes * 0.05)) problem(`used hard, the page grew from ${first.nodes} to ${last.nodes} elements`)
  if (last.listeners - first.listeners > Math.max(20, first.listeners * 0.1)) problem(`used hard, the listeners grew from ${first.listeners} to ${last.listeners}`)
  for (const k of ['geometries', 'textures', 'programs']) if (last[k] > first[k] + (k === 'programs' ? 2 : 0)) problem(`used hard, the ${k} held on the graphics card grew from ${first[k]} to ${last[k]}`)
  if (first.card && last.card && last.card.ownMB - first.card.ownMB > Math.max(32, first.card.ownMB * 0.2)) problem(`used hard, the memory of the graphics card held by the browser grew from ${first.card.ownMB} to ${last.card.ownMB} MB`)
  if (busy.some((s) => s.lost)) problem('the graphics context was lost')
  if (last.space !== 'ready') problem(`used hard, the room is no longer drawn ("${last.space}")`)
  if (withResident && !last.resident?.shown) problem('used hard, the resident is no longer in the room')
}

if (errors.length) problem(`${errors.length} errors in the console, the first: ${errors[0]}`)
report.errors = errors
report.warnings = [...new Set(warnings)]
await writeFile(path.join(out, `soak-${label}.json`), JSON.stringify(report, null, 2) + '\n')
if (report.idle.summary) console.log('left alone', JSON.stringify(report.idle.summary))
console.log(report.problems.length ? `${report.problems.length} problems` : 'nothing found')
await browser.close()
process.exit(report.problems.length ? 1 : 0)
