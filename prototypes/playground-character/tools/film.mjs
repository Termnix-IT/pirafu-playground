// Films the resident step by step (the stage paused; 60 steps of motion and 30 pictures a second), so the film
// runs at true speed however slowly this machine draws. Needs FFmpeg.
//   node tools/film.mjs <name> "<setup>" --seconds s [--view "x,y,z;x,y,z"] [--follow] [--query q] [--size 1280x720]
//   node tools/film.mjs walk-side "b.standAt(-2, 6, Math.PI / 2); b.walk([{ x: 3, z: 6 }])" --seconds 10 --view "0.5,1,9.5;0.5,0.9,6" --follow
// <setup> is described in lobby.mjs; what it leaves in d.timeline is done at its moment of the film.
// The film goes to verification/<name>.mp4.
import path from 'node:path'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { openLobby, option, runSetup, verification, viewOf } from './lobby.mjs'

const [name, setup, ...rest] = process.argv.slice(2)
if (!name || setup === undefined) throw new Error('usage: node tools/film.mjs <name> "<setup>" --seconds s [--view "x,y,z;x,y,z"] [--follow]')
const seconds = Number(option(rest, '--seconds', '8'))
const view = viewOf(option(rest, '--view', null))
const follow = rest.includes('--follow')
const [width, height] = option(rest, '--size', '1280x720').split('x').map(Number)

const { browser, page, errors } = await openLobby({ query: option(rest, '--query', 't=12.5&scene=sky'), width, height })
await page.addStyleTag({ content: 'button { visibility: hidden !important }' })   // the button that brings the UI back
await page.evaluate(() => window.__lobby.stage.pause(true))
await runSetup(page, setup)
await page.evaluate((view) => { const d = window.__lobby.debug; d.filmed = 0; if (view) d.view(view[0], view[1]); d.draw(0) }, view)

const out = path.join(verification, `${name}.mp4`)
const frames = path.join(verification, `${name}-frames`)
await rm(frames, { recursive: true, force: true })
await mkdir(frames, { recursive: true })
const count = Math.round(seconds * 30)
for (let i = 0; i < count; i += 1) {
  await page.evaluate(({ follow, view }) => {
    const d = window.__lobby.debug, b = d.character.body
    while (d.timeline.length && d.timeline[0].at <= d.filmed) d.timeline.shift().run()
    d.character.update(1 / 60, d.S)   // the step between two pictures
    if (follow && view) { const dx = b.root.x - view[1][0], dz = b.root.z - view[1][2]; d.view([view[0][0] + dx, view[0][1], view[0][2] + dz], [view[1][0] + dx, view[1][1], view[1][2] + dz]) }
    d.draw(1 / 60)
    d.filmed += 1 / 30
  }, { follow, view })
  await writeFile(path.join(frames, `${String(i).padStart(5, '0')}.jpg`), await page.screenshot({ type: 'jpeg', quality: 93 }))
}
await browser.close()
const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(frames, '%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', '-movflags', '+faststart', out], { stdio: 'inherit' })
if (made.status === 0) await rm(frames, { recursive: true, force: true })
console.log(`${name}.mp4: ${count} pictures, ${made.status === 0 ? 'ok' : 'FFmpeg failed; the pictures are kept in ' + frames}`)
if (errors.length) console.log('ERRORS', errors.join(' | '))
if (made.status !== 0 || errors.length) process.exitCode = 1
