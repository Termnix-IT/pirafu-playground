// Takes pictures of the resident in the lobby.
//   node tools/look.mjs <name> [--query q] [--size 1920x1080] ["<setup>"]   the lobby's own view, as visitors get it
//   node tools/look.mjs <name> --around [--query q] ["<setup>"]    her alone, from several sides, in one picture
//     [--angles "0,45,90,180,270,315"] [--distance 2.6] [--height 1.0] [--aim 0.85]
//   node tools/look.mjs lobby-view --query "t=12.5&scene=sky&ui=shown"
//   node tools/look.mjs evening --around --query "t=18.2&scene=cloud"
// <setup> is described in lobby.mjs. The picture goes to verification/<name>.jpg.
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { openLobby, option, runSetup, verification } from './lobby.mjs'

const args = process.argv.slice(2)
const flags = ['--query', '--size', '--url', '--angles', '--distance', '--height', '--aim']
const plain = args.filter((a, i) => !a.startsWith('--') && !flags.includes(args[i - 1]))
const [name, setup = ''] = plain
if (!name) throw new Error('usage: node tools/look.mjs <name> [--around] [--query q] ["<setup>"]')
const around = args.includes('--around')
const [width, height] = option(args, '--size', '1920x1080').split('x').map(Number)
const out = path.join(verification, `${name}.jpg`)
await mkdir(verification, { recursive: true })

const { browser, page, errors } = await openLobby({ query: option(args, '--query', 't=12.5&scene=sky'), ...(around ? {} : { width, height }) })
if (!around) {
  await runSetup(page, setup)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: out, type: 'jpeg', quality: 92 })
} else {
  await page.evaluate(() => window.__lobby.stage.pause(true))
  await runSetup(page, setup)
  await page.evaluate(() => { const d = window.__lobby.debug; for (let i = 0; i < 90; i += 1) d.character.update(1 / 60, d.S) })
  const place = { distance: Number(option(args, '--distance', '2.6')), height: Number(option(args, '--height', '1.0')), aim: Number(option(args, '--aim', '0.85')) }
  const shots = []
  for (const angle of option(args, '--angles', '0,45,90,180,270,315').split(',').map(Number)) {
    await page.evaluate(({ angle, distance, height, aim }) => {
      const d = window.__lobby.debug, r = d.character.body.root
      const a = r.yaw + angle * Math.PI / 180   // 0: from the front
      d.view([r.x + Math.sin(a) * distance, height, r.z + Math.cos(a) * distance], [r.x, aim, r.z])
      d.draw(1 / 60)
    }, { angle, ...place })
    shots.push(await page.screenshot({ type: 'png' }))
  }
  const cw = Math.round(2400 / shots.length), ch = Math.round(cw * 1.6)
  const tiles = await Promise.all(shots.map((s) => sharp(s).extract({ left: 640 - 215, top: 16, width: 430, height: 688 }).resize(cw, ch, { fit: 'cover' }).toBuffer()))
  await sharp({ create: { width: cw * shots.length, height: ch, channels: 3, background: '#223' } }).composite(tiles.map((input, i) => ({ input, left: i * cw, top: 0 }))).jpeg({ quality: 90 }).toFile(out)
}
await browser.close()
console.log(`${name}.jpg`, errors.length ? 'ERRORS\n' + errors.join('\n') : 'ok')
if (errors.length) process.exitCode = 1
