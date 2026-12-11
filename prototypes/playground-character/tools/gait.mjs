// Walks the resident through a move step by step (the stage paused, 60 steps of motion a second) and reports
// what her feet did: how far a planted foot drifted, how low a foot came over the floor under it (the dais has
// steps), the steps she took, the rise and fall of her hips and how fast feet and hips went up or down. With
// --frames it also draws every nth step and joins the pictures into strips.
//   node tools/gait.mjs <name> "<setup>" [--frames n] [--view "x,y,z;x,y,z"] [--follow] [--seconds s] [--query q] [--cols n]
//   node tools/gait.mjs straight "b.standAt(-2, 6, Math.PI / 2); b.walk([{ x: 3, z: 6 }])" --frames 4 --view "0.5,1,9.5;0.5,0.9,6" --follow
//   node tools/gait.mjs ramp-up "b.standAt(-3.2, 2.0, 2.15); b.walk([{ x: -2.04, z: 1.25 }, { x: -1.62, z: 0.97 }, { x: -0.28, z: 0.1 }])" --frames 5 --view "-3.6,1.0,-2.6;-1.3,0.55,0.75"
// <setup> is described in lobby.mjs. The numbers go to the console and to verification/<name>.json, the strips to
// verification/<name>-<n>.jpg. Without --seconds the move is followed until she has stood still for a moment.
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { openLobby, option, runSetup, verification, viewOf } from './lobby.mjs'
import { groundAt } from '../../playground-lobby/src/space/places.js'

const [name, setup, ...rest] = process.argv.slice(2)
if (!name || !setup) throw new Error('usage: node tools/gait.mjs <name> "<setup>" [--frames n] [--view "x,y,z;x,y,z"] [--follow] [--seconds s]')
const every = Number(option(rest, '--frames', '0'))
const seconds = Number(option(rest, '--seconds', '0'))
const view = viewOf(option(rest, '--view', null))
const follow = rest.includes('--follow')

const { browser, page, errors } = await openLobby({ query: option(rest, '--query', 't=12.5&scene=sky') })
await page.evaluate(() => window.__lobby.stage.pause(true))
await page.waitForTimeout(300)

// ---- the numbers: the whole move, without drawing
await runSetup(page, setup)
const data = await page.evaluate((seconds) => {
  const d = window.__lobby.debug, c = d.character, b = c.body, THREE = d.THREE
  const raw = (n) => c.vrm.humanoid.getRawBoneNode(n)
  const events = []
  const off = b.on((type, e) => events.push({ type, ...e }))
  const v = new THREE.Vector3()
  const rows = []
  const dt = 1 / 60
  let t = 0, still = 0
  while (t < 240) {
    c.update(dt, d.S)
    c.object.updateMatrixWorld(true)
    t += dt
    const row = { t, x: b.root.x, z: b.root.z, yaw: b.root.yaw, v: b.root.v, hips: raw('hips').getWorldPosition(v).y }
    for (const side of ['left', 'right']) {
      const f = b.debug.feet[side]
      row[side] = { air: !!f.swing, pitch: f.pitch, ankle: raw(side + 'Foot').getWorldPosition(v).toArray(), toes: raw(side + 'Toes').getWorldPosition(v).toArray(), want: f.pose.pos.toArray() }
    }
    rows.push(row)
    still = b.moving ? 0 : still + dt
    if (seconds ? t >= seconds : still > 0.75) break
  }
  off()
  return { rows, events, ankle: b.FOOT.ankle }
}, seconds)

const { rows, events } = data
const r3 = (v) => Math.round(v * 1000) / 1000
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
// A planted foot, flat on the floor, must not move at all: `drift` is the furthest its ankle went from where it
// came down. `miss` is how far an ankle was from where the stepping wanted it (what the leg could not reach).
// `low` and `lowToe` are heights over the floor under the joint. `fall` is the fastest a foot went up or down
// between two steps of the motion, `lift` the same of the hips: a sudden one shows as a jolt.
let drift = 0, miss = 0, low = Infinity, lowToe = Infinity, fall = 0, lift = 0
for (let i = 1; i < rows.length; i += 1) lift = Math.max(lift, Math.abs(rows[i].hips - rows[i - 1].hips) * 60)
for (const side of ['left', 'right']) {
  let anchor = null, since = 0, before = null
  for (const row of rows) {
    const f = row[side]
    low = Math.min(low, f.ankle[1] - groundAt(f.ankle[0], f.ankle[2])); lowToe = Math.min(lowToe, f.toes[1] - groundAt(f.toes[0], f.toes[2]))
    if (before) fall = Math.max(fall, Math.abs(f.ankle[1] - before) * 60)
    before = f.ankle[1]
    miss = Math.max(miss, far(f.ankle, f.want))
    if (f.air) { anchor = null; since = 0; continue }
    since += 1 / 60
    if (since < 0.14 || Math.abs(f.pitch) > 0.002) { anchor = null; continue }   // still rolling on, or already rolling off
    if (!anchor) anchor = f.ankle
    drift = Math.max(drift, far(f.ankle, anchor))
  }
}
const steps = events.filter((e) => e.type === 'step')
const gaps = steps.slice(1).map((s, i) => r3(s.at - steps[i].at))
const lengths = steps.slice(1).map((s, i) => r3(Math.hypot(s.x - steps[i].x, s.z - steps[i].z)))
const hips = rows.map((r) => r.hips)
const top = Math.max(...rows.map((r) => r.v))
const walking = rows.filter((r) => r.v > 0.6 * top).map((r) => r.hips)
const end = rows[rows.length - 1]
console.log(`${name}: ${r3(end.t)} s, ${steps.length} steps, top speed ${r3(top)} m/s, ends at (${r3(end.x)}, ${r3(end.z)}) facing ${r3(end.yaw * 180 / Math.PI)} deg`)
console.log(`  planted foot drift (ankle of a flat foot): ${r3(drift * 1000)} mm   ankle off its target: ${r3(miss * 1000)} mm`)
console.log(`  lowest ankle ${r3(low)} m (standing: ${r3(data.ankle)}), lowest toe joint ${r3(lowToe)} m`)
console.log(`  hips: ${r3(Math.min(...hips))} .. ${r3(Math.max(...hips))} m; while walking ${walking.length ? `${r3(Math.min(...walking))} .. ${r3(Math.max(...walking))}` : '-'}`)
console.log(`  fastest up or down: a foot ${r3(fall)} m/s, the hips ${r3(lift)} m/s`)
console.log(`  step times ${gaps.join(' ')}`)
console.log(`  step lengths ${lengths.join(' ')}`)
await mkdir(verification, { recursive: true })
await writeFile(path.join(verification, `${name}.json`), JSON.stringify({ rows, events }))

// ---- the pictures: the same move again, drawn every nth step
if (every) {
  const shots = []
  await runSetup(page, setup)
  await page.evaluate((view) => { const d = window.__lobby.debug; if (view) d.view(view[0], view[1]); d.draw(0) }, view)
  for (let i = 0; i < rows.length; i += 1) {
    const shoot = i % every === 0
    await page.evaluate(({ shoot, follow, view }) => {
      const d = window.__lobby.debug, b = d.character.body
      if (!shoot) { d.character.update(1 / 60, d.S); return }
      if (follow && view) { const dx = b.root.x - view[1][0], dz = b.root.z - view[1][2]; d.view([view[0][0] + dx, view[0][1], view[0][2] + dz], [view[1][0] + dx, view[1][1], view[1][2] + dz]) }
      d.draw(1 / 60)
    }, { shoot, follow, view })
    if (shoot) shots.push(await page.screenshot({ type: 'png' }))
  }
  // each picture is cut to its middle; two rows of them make a strip
  const cols = Number(option(rest, '--cols', '8')), cw = Math.round(2400 / cols), ch = Math.round(cw * 1.4)
  const tiles = await Promise.all(shots.map((s) => sharp(s).extract({ left: 640 - 243, top: 20, width: 486, height: 680 }).resize(cw, ch, { fit: 'cover' }).toBuffer()))
  let strips = 0
  for (; strips * cols * 2 < tiles.length; strips += 1) {
    const part = tiles.slice(strips * cols * 2, (strips + 1) * cols * 2)
    await sharp({ create: { width: cw * cols, height: ch * Math.ceil(part.length / cols), channels: 3, background: '#223' } })
      .composite(part.map((input, i) => ({ input, left: (i % cols) * cw, top: Math.floor(i / cols) * ch })))
      .jpeg({ quality: 86 }).toFile(path.join(verification, `${name}-${strips}.jpg`))
  }
  console.log(`  ${shots.length} pictures in ${strips} strips`)
}
await browser.close()
if (errors.length) { console.log('ERRORS', errors.join(' | ')); process.exitCode = 1 }
