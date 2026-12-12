// Pictures of the lobby's own view at moments of the resident's stroll: by turns two and a half seconds into a
// walk, and three seconds after she has reached a place (what she does there is said with each). Her time is run
// at many times its pace in between, so a quarter of an hour of her day takes a minute.
//   node tools/stroll.mjs <name> [--seed n] [--shots n] [--query q] [--size 1280x720] [--open terminal] [--each]
//   node tools/stroll.mjs stroll --seed 7 --shots 12
// The pictures are joined into verification/<name>.jpg, four to a row; with --each every picture is also written
// by itself, in full size, as verification/<name>-<n>.jpg. --open keeps a terminal opened (game, tool, experiment
// or media), which shows what the camera sees of her then.
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { openLobby, option, verification } from './lobby.mjs'

const [name, ...rest] = process.argv.slice(2)
if (!name) throw new Error('usage: node tools/stroll.mjs <name> [--seed n] [--shots n] [--query q] [--size 1280x720] [--open terminal] [--each]')
const seed = option(rest, '--seed', '7'), shots = Number(option(rest, '--shots', '12')), open = option(rest, '--open', null)
const [width, height] = option(rest, '--size', '1280x720').split('x').map(Number)
const { browser, page, errors } = await openLobby({ query: `${option(rest, '--query', 't=12.5&scene=sky&ui=shown')}&roam=on&seed=${seed}`, width, height })
if (open) {
  // the camera goes to the terminal at its own pace before her time is stopped
  await page.evaluate((key) => window.__lobby.stage.focus(key, true), open)
  await page.waitForTimeout(600)
}
await page.evaluate(() => window.__lobby.stage.pause(true))
const pictures = []
for (let n = 0; n < shots; n += 1) {
  const said = await page.evaluate((n) => {
    const d = window.__lobby.debug, c = d.character
    const want = n % 2 === 0 ? 'walk' : 'stay'
    for (let i = 0; c.roam.state.name !== want && i < 3600 * 3; i += 1) c.update(1 / 60, d.S, false, d.sight)
    for (let i = 0; i < (want === 'walk' ? 150 : 180); i += 1) c.update(1 / 60, d.S, false, d.sight)
    d.draw(0); d.draw(0)
    const s = c.roam.state
    return `${s.name} ${s.to ?? s.at}${s.act ? ': ' + s.act + (c.manner.state.small ? ', ' + c.manner.state.small : '') : ''} at (${c.body.root.x.toFixed(1)}, ${c.body.root.z.toFixed(1)})`
  }, n)
  console.log(`${n}: ${said}`)
  pictures.push(await page.screenshot({ type: 'jpeg', quality: 90 }))
}
await browser.close()
await mkdir(verification, { recursive: true })
if (rest.includes('--each')) await Promise.all(pictures.map((picture, i) => writeFile(path.join(verification, `${name}-${i}.jpg`), picture)))
const w = 640, h = Math.round(640 * height / width), rows = Math.ceil(pictures.length / 4)
const parts = await Promise.all(pictures.map(async (picture, i) => ({ input: await sharp(picture).resize(w, h).toBuffer(), left: (i % 4) * w, top: Math.floor(i / 4) * h })))
await sharp({ create: { width: w * 4, height: h * rows, channels: 3, background: '#000' } }).composite(parts).jpeg({ quality: 86 }).toFile(path.join(verification, `${name}.jpg`))
if (errors.length) { console.log('errors: ' + errors.join(' | ')); process.exitCode = 1 }
