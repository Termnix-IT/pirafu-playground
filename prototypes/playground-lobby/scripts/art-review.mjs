// Photographs the room for art review, without the web UI: the lobby view at four times of day, each terminal as
// the lobby frames it, and close views of the furniture. Also writes inventory.json: what the model holds and how
// much of the screen each part takes. Used to compare assets before and after they are replaced.
// Start the dev server first (npm run dev), then:  node scripts/art-review.mjs
// Images go to verification/art-review/. Do not edit sources while it runs.
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(here, '..', 'verification', 'art-review')
const require = createRequire(path.join(here, '..', '..', '..', 'package.json'))
const { chromium } = require('@playwright/test')
await mkdir(out, { recursive: true })
const url = 'http://127.0.0.1:5175/'
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl']
let browser = null
for (const channel of [undefined, 'chrome', 'msedge']) {
  try { browser = await chromium.launch({ args, ...(channel ? { channel } : {}) }); break } catch { continue }
}

async function open(query) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message))
  await page.goto(`${url}?debug&ui=hidden&quality=high&${query}#/`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForFunction(() => document.documentElement.dataset.space === 'ready', null, { timeout: 180000 })
  await page.waitForTimeout(2500)
  await page.addStyleTag({ content: '#restore,.ui{display:none!important}' })
  return page
}
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 92 })

// 1. wide, four times of day
const TIMES = [['morning', 't=7.6&scene=cloud'], ['noon', 't=12.5&scene=sky'], ['evening', 't=18.2&scene=water'], ['night', 't=22&scene=sky']]
for (const [name, q] of TIMES) {
  const page = await open(q)
  await shot(page, 'wide-' + name)
  if (name === 'noon') {
    // inventory and screen coverage from the lobby view
    const info = await page.evaluate(() => {
      const { THREE, camera, room, renderer } = window.__lobby.debug
      const rows = []
      const gl = room.group.children[0]
      const v = new THREE.Vector3()
      for (const top of gl.children) {
        let tris = 0, meshes = 0
        const mats = new Set()
        const box = new THREE.Box3()
        top.traverse((o) => {
          if (!o.isMesh) return
          meshes++
          const g = o.geometry
          tris += (g.index ? g.index.count : g.attributes.position.count) / 3
          mats.add(o.material.name || o.material.type)
          o.geometry.computeBoundingBox()
          box.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld))
        })
        if (!meshes) { rows.push({ name: top.name, empty: true }); continue }
        let x0 = 1, x1 = -1, y0 = 1, y1 = -1
        for (let i = 0; i < 8; i++) {
          v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera)
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y)
        }
        const cl = (a) => Math.max(-1, Math.min(1, a))
        const cover = (cl(x1) - cl(x0)) * (cl(y1) - cl(y0)) / 4
        rows.push({ name: top.name, tris: Math.round(tris), meshes, mats: [...mats], size: box.getSize(new THREE.Vector3()).toArray().map((n) => +n.toFixed(2)), center: box.getCenter(new THREE.Vector3()).toArray().map((n) => +n.toFixed(2)), dist: +box.getCenter(new THREE.Vector3()).distanceTo(camera.position).toFixed(1), boxCover: +(cover * 100).toFixed(1) })
      }
      const terms = {}
      for (const [k, t] of Object.entries(room.terms)) terms[k] = { sw: +t.sw.toFixed(3), sh: +t.sh.toFixed(3), center: t.center.toArray().map((n) => +n.toFixed(2)), normal: t.normal.toArray().map((n) => +n.toFixed(2)) }
      const i = renderer.info
      return { rows, terms, render: { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs.length }, camera: { pos: camera.position.toArray(), fov: camera.fov } }
    })
    await writeFile(path.join(out, 'inventory.json'), JSON.stringify(info, null, 1))
  }
  await page.close()
}

// 2. each terminal as the lobby frames it, noon; game also at night
for (const [tname, q] of [['noon', 't=12.5&scene=sky'], ['night', 't=22&scene=sky']]) {
  const page = await open(q)
  for (const key of tname === 'noon' ? ['game', 'tool', 'experiment', 'media'] : ['game', 'tool']) {
    await page.evaluate((k) => window.__lobby.stage.focus(k, true), key)
    await page.waitForTimeout(1500)
    await shot(page, `term-${key}-${tname}`)
  }
  await page.evaluate(() => window.__lobby.stage.focus(null, true))
  await page.close()
}

// 3. free camera on the furniture
const VIEWS = [
  ['game-desk', [-0.2, 1.35, 5.7], [-2.0, 0.8, 3.0]],
  ['game-back', [-3.4, 1.5, 1.0], [-2.1, 1.05, 3.0]],
  ['daybed', [1.0, 1.6, 7.9], [2.7, 0.4, 5.0]],
  ['tree-lamp-media', [-2.4, 1.6, 1.6], [-5.2, 1.2, -3.6]],
  ['dais-orbs', [5.0, 1.5, 0.4], [4.35, 0.9, -3.9]],
  ['wall-bench', [-1.0, 1.7, -3.2], [-4.6, 1.7, -9.2]],
  ['experiment-lamp', [1.9, 1.45, 5.6], [4.2, 1.0, 2.9]],
  ['tool-desk', [0.5, 1.55, 2.5], [1.1, 1.05, -0.8]],
  ['door-terrace', [0.5, 1.7, -8], [0, 1.6, -16]],
  ['ring-vines', [2.5, 1.2, 6], [-1.5, 5.0, -3]],
]
for (const [tname, q, names] of [['noon', 't=12.5&scene=sky', null], ['evening', 't=18.2&scene=water', ['daybed', 'dais-orbs', 'tree-lamp-media']], ['night', 't=22&scene=sky', ['daybed', 'dais-orbs', 'game-desk']]]) {
  const page = await open(q)
  for (const [name, pos, look] of VIEWS) {
    if (names && !names.includes(name)) continue
    await page.evaluate(([pos, look]) => {
      const { THREE, camera, room } = window.__lobby.debug
      const p = new THREE.Vector3(...pos), l = new THREE.Vector3(...look)
      camera.lookAt = function () { this.position.copy(p); THREE.Object3D.prototype.lookAt.call(this, l) }
      if (!room.__rr) room.__rr = room.renderReflection
      room.renderReflection = () => room.__rr(l)
      window.__lobby.stage.wake(3000)
    }, [pos, look])
    await page.waitForTimeout(1200)
    await shot(page, `view-${name}-${tname}`)
  }
  await page.close()
}
await browser.close()
console.log('done')
