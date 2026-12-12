// Pictures of the resident doing one of the things she does at a place, a few seconds apart, in one strip; and
// what she did in that time, in words.
//   node tools/acts.mjs <name> --place seaLeft --act sea [--seconds 32] [--shots 8] [--seed n] [--lobby] [--query q]
//   node tools/acts.mjs sea --place seaLeft --act sea
//   node tools/acts.mjs dais-lobby --place dais --act terminal --lobby
// The pictures are taken from before her, a little to one side; with --lobby, from the lobby's own camera, as a
// visitor sees her. The strip goes to verification/<name>.jpg.
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { openLobby, option, verification } from './lobby.mjs'

const [name, ...rest] = process.argv.slice(2)
if (!name) throw new Error('usage: node tools/acts.mjs <name> --place <place> --act <act> [--seconds s] [--shots n] [--seed n] [--lobby]')
const place = option(rest, '--place', 'seaLeft'), act = option(rest, '--act', 'sea'), lobby = rest.includes('--lobby')
const seconds = Number(option(rest, '--seconds', '32')), shots = Number(option(rest, '--shots', '8'))
const { browser, page, errors } = await openLobby({ query: `${option(rest, '--query', 't=12.5&scene=sky')}&roam=on&seed=${option(rest, '--seed', '7')}` })
await page.evaluate(({ place, act, seconds }) => {
  const d = window.__lobby.debug, c = d.character
  window.__lobby.stage.pause(true)
  c.roam.put(place, act)
  c.roam.state.until = 1e9          // she stays for as long as she is looked at
  c.roam.state.more = true
  d.acts = { told: 0, left: seconds }
}, { place, act, seconds })

const pictures = [], said = []
for (let n = 0; n < shots; n += 1) {
  const line = await page.evaluate(({ steps, lobby }) => {
    const d = window.__lobby.debug, c = d.character, r = c.body.root
    for (let i = 0; i < steps; i += 1) c.update(1 / 60, d.S, false, d.sight)
    if (!lobby) {
      const a = r.yaw + 32 * Math.PI / 180
      d.view([r.x + Math.sin(a) * 2.7, 1.25, r.z + Math.cos(a) * 2.7], [r.x, 0.98, r.z])
    }
    d.draw(0); d.draw(0)
    const told = c.manner.state.told.slice(d.acts.told)
    d.acts.told = c.manner.state.told.length
    const p = c.body.poise, deg = (v) => Math.round(v * 180 / Math.PI)
    return `${told.join(', ') || '-'}  (stand ${p.stand.toFixed(1)}, hands ${p.hands.toFixed(1)}, lean ${deg(p.lean)}, head ${deg(c.body.gaze.yaw)}/${deg(c.body.gaze.pitch)})`
  }, { steps: Math.round(seconds / shots * 60), lobby })
  said.push(`${String(Math.round((n + 1) * seconds / shots)).padStart(3)} s: ${line}`)
  pictures.push(await page.screenshot({ type: 'png' }))
}
await browser.close()
await mkdir(verification, { recursive: true })
const w = lobby ? 640 : 330, h = lobby ? 360 : 560, per = lobby ? 4 : shots, rows = Math.ceil(shots / per)
const parts = await Promise.all(pictures.map(async (picture, i) => ({
  input: await (lobby ? sharp(picture).resize(w, h) : sharp(picture).extract({ left: 640 - 212, top: 0, width: 424, height: 720 }).resize(w, h)).toBuffer(),
  left: (i % per) * w, top: Math.floor(i / per) * h,
})))
await sharp({ create: { width: w * per, height: h * rows, channels: 3, background: '#000' } }).composite(parts).jpeg({ quality: 88 }).toFile(path.join(verification, `${name}.jpg`))
console.log(`${name}.jpg: ${act} at ${place}, ${seconds} s`)
console.log(said.join('\n'))
if (errors.length) { console.log('errors: ' + errors.join(' | ')); process.exitCode = 1 }
