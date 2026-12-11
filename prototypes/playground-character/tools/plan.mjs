// Draws the plan of the room with the resident's places and paths on it, and checks them against the room as it
// is drawn: the floor is measured from above (scripts/floor.mjs of the lobby), and on it are laid the shapes she
// takes the furniture for, the places she stands at, the points she passes and the links between them
// (src/space/places.js of the lobby).
//   node tools/plan.mjs [--url u] [--try "x,z;x,z"] [--walk seed [--minutes m] [--open terminal]]
// Writes verification/plan.png and says what does not fit:
//   - something stands on the floor that none of her shapes holds
//   - a place is too near something, hides a screen or a signpost from the lobby's view, or lies before a screen
//   - there is no way between two places
// Grey: where nothing stands. Dark: what was measured. Red outlines: her shapes. Green: where she could stand
// without hiding anything; the green dots are larger where the lobby's camera sees more of her (a place where she
// is hidden behind the furniture is allowed, but a room in which she is mostly out of sight is not what is
// wanted). Blue: links. Dots with an arrow: places and the way she faces there. Dotted: the line from each screen
// to where the camera stands when that terminal is opened.
// --try says of each of the given spots whether she could stand there, which is how a new place is found.
// --walk lets her stroll by herself for some minutes of her time (20 unless given), with that seed, and draws where
// she went (orange) into verification/plan-<seed>.png. It fails if she came nearer to anything than her body is
// wide, was stuck, or walked more than she stood. --open keeps a terminal opened meanwhile (game, tool, experiment
// or media): she must then stay out of the line from the camera to its screen (the red band). --open odd opens
// the four terminals in turn at odd moments of her walks, and shuts them again: she must never go over such a line.
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { openLobby, option, verification } from './lobby.mjs'
import { measureFloor, heightAt, sights, hiddenBy, beforeScreen, stroll, onEdge, misfits, judgeStroll, seenAt } from '../../playground-lobby/scripts/floor.mjs'
import { RANGE, SOLIDS, PLACES, WAYS, LINKS, groundAt, clearanceAt, wayBetween, pointOf } from '../../playground-lobby/src/space/places.js'

const seed = option(process.argv, '--walk', null), minutes = Number(option(process.argv, '--minutes', '20')), open = option(process.argv, '--open', null)
const { browser, page } = await openLobby({ query: seed === null ? 't=12.5&scene=sky&roam=off' : `t=12.5&scene=sky&roam=on&seed=${seed}` })
const floor = await measureFloor(page)
const view = await sights(page)
const walk = seed === null ? null : await stroll(page, minutes, open)
await browser.close()

const problems = misfits(floor, view)
const names = Object.keys(PLACES)
const lengths = []
for (const a of names) for (const b of names) {
  if (a >= b) continue
  const way = wayBetween(a, b)
  if (!way) { problems.push(`no way between ${a} and ${b}`); continue }
  let metres = 0
  for (let i = 1; i < way.length; i += 1) metres += Math.hypot(pointOf(way[i]).x - pointOf(way[i - 1]).x, pointOf(way[i]).z - pointOf(way[i - 1]).z)
  lengths.push([metres, `${a} - ${b}`])
}
lengths.sort((a, b) => a[0] - b[0])

const judged = walk ? judgeStroll(floor, walk, minutes) : null
if (judged) problems.push(...judged.problems.map((p) => 'on her stroll ' + p))

for (const spot of (option(process.argv, '--try', '') || '').split(';').filter(Boolean)) {
  const [x, z] = spot.split(',').map(Number)
  const look = seenAt(floor, view, x, z, groundAt(x, z))
  const said = [clearanceAt(x, z).toFixed(2) + ' m clear', `seen ${(look.seen * 100).toFixed(0)}% at ${look.across.toFixed(2)} across`, ...hiddenBy(view, x, z).map((name) => 'hides ' + name), ...beforeScreen(view, x, z).map((name) => 'before ' + name)]
  console.log(`try (${x}, ${z}): ${said.join(', ')}`)
}

// ---- the picture: the part of the room she uses, 60 pixels to the metre
const VIEW = { x0: -8.4, x1: 8.4, z0: -8.6, z1: 6.4, scale: 60 }
const W = Math.round((VIEW.x1 - VIEW.x0) * VIEW.scale), H = Math.round((VIEW.z1 - VIEW.z0) * VIEW.scale)
const rgb = Buffer.alloc(W * H * 3)
for (let py = 0; py < H; py += 1) {
  for (let px = 0; px < W; px += 1) {
    const x = VIEW.x0 + (px + 0.5) / VIEW.scale, z = VIEW.z0 + (py + 0.5) / VIEW.scale
    const h = heightAt(floor, x, z), ground = groundAt(x, z)
    let c
    if (h < -0.4) c = [24, 32, 58]
    else if (Math.abs(h - ground) > 0.05 && !onEdge(x, z)) c = [70, 74, 92]
    else {
      const inside = x >= RANGE.x[0] && x <= RANGE.x[1] && z >= RANGE.z[0] && z <= RANGE.z[1]
      const free = inside && clearanceAt(x, z) >= 0.38 && !hiddenBy(view, x, z).length && !beforeScreen(view, x, z).length
      c = free ? [214, 236, 220] : inside ? [236, 232, 226] : [214, 214, 220]
      if (ground > 0) c = c.map((v) => v - (ground > 0.2 ? 26 : 13))
    }
    rgb.set(c, (py * W + px) * 3)
  }
}
const X = (x) => ((x - VIEW.x0) * VIEW.scale).toFixed(1), Z = (z) => ((z - VIEW.z0) * VIEW.scale).toFixed(1)
const svg = []
for (let m = Math.ceil(VIEW.x0); m <= VIEW.x1; m += 1) svg.push(`<line x1="${X(m)}" y1="0" x2="${X(m)}" y2="${H}" stroke="#000" stroke-opacity="${m === 0 ? 0.35 : 0.08}"/><text x="${X(m)}" y="12" font-size="11" fill="#445" text-anchor="middle">${m}</text>`)
for (let m = Math.ceil(VIEW.z0); m <= VIEW.z1; m += 1) svg.push(`<line x1="0" y1="${Z(m)}" x2="${W}" y2="${Z(m)}" stroke="#000" stroke-opacity="${m === 0 ? 0.35 : 0.08}"/><text x="4" y="${(+Z(m) + 4).toFixed(1)}" font-size="11" fill="#445">${m}</text>`)
for (let z = RANGE.z[0] + 0.25; z < RANGE.z[1]; z += 0.25) {
  for (let x = RANGE.x[0] + 0.25; x < RANGE.x[1]; x += 0.25) {
    if (clearanceAt(x, z) < 0.38 || hiddenBy(view, x, z).length || beforeScreen(view, x, z).length) continue
    const look = seenAt(floor, view, x, z, groundAt(x, z))
    if (look.seen > 0.05 && Math.abs(look.across) < 1) svg.push(`<circle cx="${X(x)}" cy="${Z(z)}" r="${(1 + look.seen * 4.5).toFixed(1)}" fill="#1f9d63" fill-opacity="0.5"/>`)
  }
}
for (const solid of SOLIDS) {
  if (solid.r !== undefined) svg.push(`<circle cx="${X(solid.x)}" cy="${Z(solid.z)}" r="${(solid.r * VIEW.scale).toFixed(1)}" fill="none" stroke="#d2443c" stroke-width="1.5"/>`)
  else svg.push(`<rect x="${(-solid.a * VIEW.scale).toFixed(1)}" y="${(-solid.b * VIEW.scale).toFixed(1)}" width="${(solid.a * 2 * VIEW.scale).toFixed(1)}" height="${(solid.b * 2 * VIEW.scale).toFixed(1)}" fill="none" stroke="#d2443c" stroke-width="1.5" transform="translate(${X(solid.x)} ${Z(solid.z)}) rotate(${solid.turn})"/>`)
}
svg.push(`<rect x="${X(RANGE.x[0])}" y="${Z(RANGE.z[0])}" width="${((RANGE.x[1] - RANGE.x[0]) * VIEW.scale).toFixed(1)}" height="${((RANGE.z[1] - RANGE.z[0]) * VIEW.scale).toFixed(1)}" fill="none" stroke="#667" stroke-dasharray="6 5"/>`)
for (const target of view.targets) if (target.before) svg.push(`<line x1="${X(target.before[0][0])}" y1="${Z(target.before[0][1])}" x2="${X(target.before[1][0])}" y2="${Z(target.before[1][1])}" stroke="#c08a2e" stroke-width="2" stroke-dasharray="3 4"/>`)
for (const [a, b] of LINKS) svg.push(`<line x1="${X(pointOf(a).x)}" y1="${Z(pointOf(a).z)}" x2="${X(pointOf(b).x)}" y2="${Z(pointOf(b).z)}" stroke="#2f6fd0" stroke-opacity="0.55" stroke-width="1.5"/>`)
for (const [name, p] of Object.entries(WAYS)) svg.push(`<circle cx="${X(p.x)}" cy="${Z(p.z)}" r="4" fill="#2f6fd0"/><text x="${(+X(p.x) + 7).toFixed(1)}" y="${(+Z(p.z) - 6).toFixed(1)}" font-size="10" fill="#2f4f90">${name}</text>`)
if (walk) {
  svg.push(`<polyline points="${walk.trail.map(([x, z]) => X(x) + ',' + Z(z)).join(' ')}" fill="none" stroke="#e8641a" stroke-width="2" stroke-opacity="0.75"/>`)
  if (walk.sight) svg.push(`<line x1="${X(walk.sight.ax)}" y1="${Z(walk.sight.az)}" x2="${X(walk.sight.bx)}" y2="${Z(walk.sight.bz)}" stroke="#d2203c" stroke-width="${(0.85 * 2 * VIEW.scale).toFixed(0)}" stroke-opacity="0.18" stroke-linecap="round"/>`)
}
for (const [name, p] of Object.entries(PLACES)) {
  const yaw = p.face * Math.PI / 180
  svg.push(`<circle cx="${X(p.x)}" cy="${Z(p.z)}" r="${(0.25 * VIEW.scale).toFixed(1)}" fill="#1f9d63" fill-opacity="0.3" stroke="#127a49" stroke-width="2"/>`
    + `<line x1="${X(p.x)}" y1="${Z(p.z)}" x2="${X(p.x + Math.sin(yaw) * 0.6)}" y2="${Z(p.z + Math.cos(yaw) * 0.6)}" stroke="#127a49" stroke-width="3"/>`
    + `<text x="${(+X(p.x) + 18).toFixed(1)}" y="${(+Z(p.z) + 4).toFixed(1)}" font-size="13" font-weight="bold" fill="#0d4f31">${name}</text>`)
}
svg.push(`<text x="${X(view.camera[0])}" y="${H - 8}" font-size="12" fill="#445" text-anchor="middle">the lobby's camera is ${(view.camera[2] - VIEW.z1).toFixed(1)} m below, at x ${view.camera[0].toFixed(1)}</text>`)
await mkdir(verification, { recursive: true })
const file = walk ? `plan-${seed}${open ? '-' + open : ''}.png` : 'plan.png'
await sharp(rgb, { raw: { width: W, height: H, channels: 3 } })
  .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="sans-serif">${svg.join('')}</svg>`) }])
  .png().toFile(path.join(verification, file))

console.log(`${names.length} places, ${Object.keys(WAYS).length} points to pass, ${LINKS.length} links`)
for (const line of judged?.told ?? []) console.log(line)
for (const [name, p] of Object.entries(PLACES)) {
  const look = seenAt(floor, view, p.x, p.z, groundAt(p.x, p.z))
  console.log(`  ${name.padEnd(9)} seen ${(look.seen * 100).toFixed(0).padStart(3)}%, ${look.across.toFixed(2).padStart(5)} across the picture`)
}
console.log(`ways between places: ${lengths[0][0].toFixed(1)} m (${lengths[0][1]}) to ${lengths.at(-1)[0].toFixed(1)} m (${lengths.at(-1)[1]})`)
if (problems.length) { console.log('DOES NOT FIT\n' + problems.join('\n')); process.exitCode = 1 } else console.log(`${file} ok: everything fits`)
