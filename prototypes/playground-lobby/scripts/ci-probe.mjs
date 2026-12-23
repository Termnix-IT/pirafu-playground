// Temporary: what a CI machine draws with, and how fast.
import { createRequire } from 'node:module'
import os from 'node:os'
import { LAUNCH } from './launch.mjs'
const { chromium } = createRequire(import.meta.url)('@playwright/test')
console.log(process.platform, os.cpus().length, os.cpus()[0]?.model, Math.round(os.totalmem() / 2 ** 30) + ' GB', LAUNCH.join(' '))
const browser = await chromium.launch({ args: LAUNCH })
for (const quality of ['high', 'low']) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  const began = Date.now()
  await page.goto(`http://127.0.0.1:5175/?greet=off&sound=off&t=12.5&scene=sky&quality=${quality}#/`)
  await page.waitForFunction(() => document.documentElement.dataset.space === 'ready', null, { timeout: 300000 })
  const ready = Date.now() - began
  await page.waitForFunction(() => window.__lobby.debug.character?.shown, null, { timeout: 120000 }).catch(() => {})
  const seen = await page.evaluate(async () => {
    const { stage } = window.__lobby, r = stage.debug.renderer, gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info')
    const f0 = r.info.render.frame, t0 = performance.now()
    while (performance.now() - t0 < 10000) { stage.wake(300); await new Promise((n) => setTimeout(n, 100)) }
    return { renderer: gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER), fps: +((r.info.render.frame - f0) * 1000 / (performance.now() - t0)).toFixed(2), resident: !!stage.debug.character }
  })
  console.log(quality, 'ready', ready, 'ms', JSON.stringify(seen))
  await page.close()
}
await browser.close()
