// Temporary: how often a browser calls back, with every callback drawn and with every other one passed over.
import { createRequire } from 'node:module'
import { LAUNCH } from './launch.mjs'
const { chromium } = createRequire(import.meta.url)('@playwright/test')
for (const [mode, options] of [['headless shell', {}], ['new headless', { channel: 'chromium' }], ['headed', { headless: false }]]) {
  const browser = await chromium.launch({ args: LAUNCH, ...options }).catch((e) => { console.log(mode, 'not started', e.message.split('\n')[0]); return null })
  if (!browser) continue
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await page.goto('about:blank')
  const rates = await page.evaluate(async () => {
    const canvas = document.body.appendChild(document.createElement('canvas'))
    canvas.width = 1366; canvas.height = 768
    const gl = canvas.getContext('webgl2'), out = {}
    const run = (every) => new Promise((done) => {
      const began = performance.now(), gaps = []
      let n = 0, drawn = 0, last = began
      const tick = (now) => {
        gaps.push(now - last); last = now
        if (every && n++ % every === 0) { gl.clearColor(Math.random(), 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); drawn += 1 }
        if (now - began < 4000) requestAnimationFrame(tick)
        else { gaps.sort((a, b) => a - b); done(`${(gaps.length / 4).toFixed(0)} calls/s, ${(drawn / 4).toFixed(0)} drawn/s, median ${gaps[gaps.length >> 1].toFixed(1)} ms, longest tenth from ${gaps[Math.floor(gaps.length * 0.9)].toFixed(1)} ms`) }
      }
      requestAnimationFrame(tick)
    })
    out['nothing drawn'] = await run(0); out['every callback drawn'] = await run(1); out['every other one drawn'] = await run(2)
    return out
  })
  console.log(mode, JSON.stringify(rates))
  const lobby = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await lobby.goto('http://127.0.0.1:5175/?greet=off&sound=off&character=off&t=12.5&scene=sky#/')
  await lobby.waitForFunction(() => document.documentElement.dataset.space === 'ready', null, { timeout: 120000 })
  await lobby.waitForTimeout(8000)
  console.log(mode, 'lobby at rest', await lobby.evaluate(() => `${window.__lobby.debug.drawnPerSecond}/s, ${window.__lobby.stage.level}`))
  await browser.close()
}
