// TRIAL (Phase 7.3.1) d: environment initialisation. The room is put up as lines exactly where it will stand
// (the lobby's own camera, kit.js), and then it is filled in bay by bay, from the far end towards the viewer.
// The lines stay on for a moment over the real room, so that what was drawn is seen to be what is there.
// On a phone, where the lobby shows the sky alone, there is no room to draw: only the horizon and the sea.
//
// The lines are not drawn along their length: while they go up the page is busy setting up the room, and a stroke
// being drawn stands still for that half second. Each lies whole on a sheet of its own and is uncovered (kit.js
// wipe), which only moves things: the ribs rise from their feet, the rings come from the side.
import { E, cut, fadeOut, h, roomLines, shown, sv, wipe } from './kit.js'
import { MARK } from '../icons.js'

const LABEL = { game: 'GAME', tool: 'TOOL', experiment: 'LAB', media: 'MEDIA' }

export function build({ el, tl, W, H, cam, hint, lobby, show, short, ui, ready }) {
  const HY = cam.horizon
  const art = cam.room ? roomLines(cam) : null
  const svg = sv('svg', { class: 'd-art', viewBox: `0 0 ${W} ${H}`, width: W, height: H })
  // the veil is one sheet with holes cut into it: the far doorway of the vault first, then each bay towards the viewer
  const holes = art
    ? art.ribPoints.slice(1).reverse().map((pts) => `<path d="${'M' + pts.filter(Boolean).map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L')}Z"/>`)
    : [`<rect width="${W}" height="${HY.toFixed(1)}"/>`]
  holes.push(`<rect width="${W}" height="${H}"/>`)
  svg.innerHTML = `<defs><mask id="d-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><g fill="#000">${holes.join('')}</g></mask></defs>
    <rect class="d-veil" width="${W}" height="${H}" mask="url(#d-mask)"/>`

  const lines = h('div', 'd-lines')
  // a sheet just large enough for its lines (as far as they are on the screen)
  const sheet = (ds, cls = '') => {
    const n = ds.join(' ').match(/-?[\d.]+/g).map(Number), xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2)
    const x = Math.max(0, Math.floor(Math.min(...xs) - 2)), y = Math.max(0, Math.floor(Math.min(...ys) - 2))
    const w = Math.min(W, Math.ceil(Math.max(...xs) + 2)) - x, hh = Math.min(H, Math.ceil(Math.max(...ys) + 2)) - y
    const box = h('div', 'd-sheet bt-wipe', `<svg viewBox="${x} ${y} ${w} ${hh}" width="${w}" height="${hh}">${ds.map((d) => `<path class="d-line ${cls}" d="${d}"/>`).join('')}</svg>`)
    Object.assign(box.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' })
    lines.append(box)
    return box
  }
  const level = (cls, y) => { const bar = h('i', cls); bar.style.top = (y - 0.5).toFixed(1) + 'px'; lines.append(bar); return bar }
  const k = short ? 0.4 : 1   // the brief version puts everything up in less than half the time

  // the horizon, outwards from the middle
  tl.add(level('d-horizon', HY), [{ transform: 'scaleX(0)' }, { transform: 'none' }], { at: 100 * k, dur: 440 * k, ease: E.draw })
  if (art) {
    wipe(tl, sheet(art.floor), 'bottom', { at: 300 * k, dur: 500 * k })
    // each rib rises from its feet to its crown, the nearest first: the eye is led to the far end, where the room begins
    art.ribs.forEach((d, i) => wipe(tl, sheet([d], i < 2 ? 'is-near' : ''), 'bottom', { at: (420 + i * 80) * k, dur: 480 * k, ease: E.arrive }))
    wipe(tl, sheet([art.door]), 'bottom', { at: 900 * k, dur: 320 * k, ease: E.arrive })
    wipe(tl, sheet([art.ring], 'is-strong'), 'left', { at: 860 * k, dur: 400 * k, ease: E.move })
    wipe(tl, sheet([art.dais]), 'right', { at: 960 * k, dur: 360 * k, ease: E.move })
    // the four terminals are named where they stand; the names switch on, one to a beat
    if (!short) {
      Object.entries(art.terminals).forEach(([key, p], i) => {
        if (!p) return
        const tag = h('span', 'd-tag', `<b lang="en">${LABEL[key]}</b><i></i>`)
        Object.assign(tag.style, { left: p[0].toFixed(1) + 'px', top: (p[1] - 30).toFixed(1) + 'px' })
        lines.append(tag)
        cut(tl, tag, 1060 + i * 70)
      })
    }
  } else {
    // the sea: level lines that close up towards the horizon
    for (let i = 1; i <= 5; i++) tl.add(level('d-sea', HY + (H - HY) * Math.pow(i / 5.6, 2.2)), [{ transform: 'scaleX(0)' }, { transform: 'none' }], { at: (260 + i * 70) * k, dur: 420 * k, ease: E.draw })
  }
  el.append(svg, lines)

  // the name stands where the title bar will carry it, so it does not have to travel
  if (ui.mark && ui.bar) {
    const brand = h('p', 'd-brand', `<span class="bt-mark">${MARK}</span><span lang="en">Pirafu2411 Playground</span>`)
    Object.assign(brand.style, { left: ui.mark.left + 'px', top: ui.bar.top + 'px', height: ui.bar.height + 'px' })
    el.append(brand)
  }
  // which lobby is being set up: the hour and the scene it will open on
  const env = h('p', 'd-env', `<span>${lobby.time}</span><span>${lobby.phase.label}</span><span>${lobby.scene.label}</span>`)
  el.append(env)

  // nothing is filled in before there is something of the room to show
  const G = short ? 520 : 1380
  tl.gate(G, ready)
  const steps = art ? [0, 150, 280, 390, 480] : [0, 260]
  const cuts = svg.querySelectorAll('mask g > *')
  cuts.forEach((hole, i) => tl.add(hole, [{ opacity: 0 }, { opacity: 1 }], { at: G + 60 + steps[i], dur: 200, ease: E.arrive }))
  const last = G + 60 + steps[cuts.length - 1]
  shown(tl, hint, Math.min(500, G - 220), G, { rise: 200, fall: 120, to: .85 })
  tl.cue(G + 220, show)
  for (const part of el.querySelectorAll('.d-brand')) shown(tl, part, 60, G + 260, { fall: 180 })
  shown(tl, env, 200 * k, G + 260, { fall: 180 })
  fadeOut(tl, lines, last + 120, 420)
  tl.hold(last + 560)
}
