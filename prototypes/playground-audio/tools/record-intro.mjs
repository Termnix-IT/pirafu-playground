// Films the lobby's way in and notes when each of its moments came, so that a candidate sound can be laid under
// the film afterwards (tools/mix-intro.py), exactly where the lobby would have played it.
//
//   node tools/record-intro.mjs <folder> [full|short] [slow ms]
//
// The lobby's dev server has to be running (http://127.0.0.1:5175/, or --url). The folder gets the frames as
// pictures, frames.txt (which ffmpeg reads) and cues.json (seconds from the first frame).
// A headless browser keeps no compiled shaders, so the room arrives later here than it does for a visitor who
// has been before: the porthole may wait for it, as it would on a slow connection.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(here, '..', '..', '..', 'package.json'))
const { chromium } = require('@playwright/test')
const args = process.argv.slice(2)
const url = args.includes('--url') ? args.splice(args.indexOf('--url'), 2)[1] : 'http://127.0.0.1:5175/'
const [out, kind = 'full', slow = '0'] = args
if (!out) throw new Error('usage: node tools/record-intro.mjs <folder> [full|short] [slow ms]')

let browser = null
for (const channel of [undefined, 'chrome', 'msedge']) {
  try { browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl'], ...(channel ? { channel } : {}) }); break } catch { continue }
}
if (!browser) throw new Error('No Chromium-based browser found. Run "npm run browser:install" at the repository root.')
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
// the lobby's own list of listeners is joined before the lobby starts (the same module, by the same address)
await page.addInitScript(() => {
  window.cuesHeard = []
  import('/src/cues.js').then((m) => m.onCue((name) => { if (name.startsWith('boot-')) window.cuesHeard.push([name.slice(5), Date.now() / 1000]) }))
})
const frames = []
const client = await page.context().newCDPSession(page)
client.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  frames.push({ at: metadata.timestamp, data })
  client.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
})
await client.send('Page.startScreencast', { format: 'jpeg', quality: 88, everyNthFrame: 1 })
await page.goto(`${url}?intro=${kind}&t=12.5&scene=sky&bgm=off${+slow ? `&slow=${+slow}` : ''}`, { waitUntil: 'commit' })
await page.waitForFunction(() => window.cuesHeard?.some(([name]) => name === 'land' || name === 'skip'), null, { timeout: 60000 })
await page.waitForTimeout(3200)
await client.send('Page.stopScreencast')
const cues = await page.evaluate(() => window.cuesHeard)
await browser.close()

// from a little before the first moment, so that the film opens on the dark veil
const first = Math.max(frames[0].at, cues[0][1] - 0.6)
const kept = frames.filter((f, i) => f.at >= first || (frames[i + 1] && frames[i + 1].at > first))
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(path.join(out, 'frames'), { recursive: true })
const lines = ['ffconcat version 1.0']
kept.forEach((f, i) => {
  const name = `frames/${String(i).padStart(5, '0')}.jpg`
  fs.writeFileSync(path.join(out, name), Buffer.from(f.data, 'base64'))
  const until = kept[i + 1]?.at ?? f.at + 0.04
  lines.push(`file '${name}'`, `duration ${Math.max(0.001, until - Math.max(f.at, first)).toFixed(4)}`)
})
lines.push(`file 'frames/${String(kept.length - 1).padStart(5, '0')}.jpg'`)
fs.writeFileSync(path.join(out, 'frames.txt'), lines.join('\n') + '\n')
const told = { kind, slow: +slow, seconds: +(kept.at(-1).at - first).toFixed(3), frames: kept.length, cues: cues.map(([name, at]) => [name, +(at - first).toFixed(3)]) }
fs.writeFileSync(path.join(out, 'cues.json'), JSON.stringify(told, null, 1))
console.log(JSON.stringify(told))
