// TRIAL (Phase 7.3.1) g: the Playground system. A fictional computer starts, and the world inside it unfolds:
//   power     a point becomes the horizon, exactly where the sea's horizon will be
//   system    a ring is drawn on it; the name and the hour rise out of the line, the six entries appear
//   world     once there is something of the room to show, the ring opens like an eye: it is a porthole onto it
//   lobby     the porthole grows into the whole screen, and what the system showed becomes the lobby's own:
//             the ring goes up to the ring light, the name and the hour to the title bar, the entries into the dock
// Nothing says "ready" before the room is there: the porthole only opens when it is.
import { E, cut, fadeOut, fly, frameIn, h, letters, roomLines, shown, sv, swapIn, wipe } from './kit.js'
import { MARK } from '../icons.js'

export function build({ el, tl, W, H, cam, hint, lobby, show, short, ui, phone, ready }) {
  const CX = W / 2, HY = cam.horizon
  const R = Math.round(Math.min(W, H) * (phone ? 0.2 : 0.17))
  const art = cam.room ? roomLines(cam) : null
  el.style.setProperty('--g-cx', CX + 'px')
  el.style.setProperty('--g-cy', HY.toFixed(1) + 'px')
  el.style.setProperty('--g-r0', R + 'px')

  // the sheet with the porthole in it, and the two lids that keep the porthole shut until the world is there
  const veil = h('div', 'g-veil')
  const lid = h('div', 'g-lid', '<b></b><b></b>')
  const fig = sv('svg', { class: 'g-fig', viewBox: `0 0 ${W} ${H}`, width: W, height: H })
  // the lines of the room, drawn faintly on the dark sheet just before the porthole passes over them
  const ghost = art ? [...art.ribs.slice(1), ...art.floor].map((d) => `<path class="g-ghost" d="${d}" pathLength="1"/>`).join('') : ''
  fig.innerHTML = `${ghost}<circle class="g-wait" cx="${CX}" cy="${HY.toFixed(1)}" r="${R}" pathLength="1"/>
    <circle class="g-ring" cx="${CX}" cy="${HY.toFixed(1)}" r="${R}"/>`
  const horizon = h('i', 'g-horizon')
  // the ring as it is first seen: the same circle on a sheet of its own, which can be uncovered without drawing
  const B = R + 3
  const first = h('div', 'g-first bt-wipe', `<svg viewBox="${CX - B} ${(HY - B).toFixed(1)} ${2 * B} ${2 * B}" width="${2 * B}" height="${2 * B}"><circle class="g-ring" cx="${CX}" cy="${HY.toFixed(1)}" r="${R}"/></svg>`)
  Object.assign(first.style, { left: CX - B + 'px', top: (HY - B).toFixed(1) + 'px', width: 2 * B + 'px', height: 2 * B + 'px' })
  el.append(veil, lid, horizon, fig, first)
  const ring = fig.querySelector('.g-ring')

  // ---------------------------------------------------------------- what stands on the line
  const riser = (html, cls) => `<span class="g-fly ${cls}"><span class="g-rise">${html}</span></span>`
  const left = h('div', 'g-left', `${riser(`<span class="bt-mark">${MARK}</span>`, 'g-mark')}${riser(`<span lang="en">${letters('Pirafu2411 Playground')}</span>`, 'g-name')}<span class="g-sub" lang="en">Creative Lobby</span>`)
  const right = h('div', 'g-right', `${riser(letters(lobby.time), 'g-time')}<span class="g-sub">${lobby.phase.label}<i></i>${lobby.scene.label}</span>`)
  const icons = h('div', 'g-icons', lobby.areas.map((a, i) => (ui.icons[i] ? `<img src="${a.art}" alt="" width="${ui.icons[i].width}" height="${ui.icons[i].height}">` : '')).join(''))
  if (!short) el.append(left, icons)
  if (!short && !phone) el.append(right)
  const lift = phone ? 56 : 84
  ;[...icons.children].forEach((img, i) => Object.assign(img.style, { left: ui.icons[i].left + 'px', top: ui.icons[i].top - lift + 'px' }))

  // ---------------------------------------------------------------- power, system
  const T = short ? { line: 0, ring: 60, gate: 300 } : { line: 90, ring: 330, gate: 1250 }
  tl.add(horizon, [{ transform: 'scaleX(.004)' }, { transform: 'scaleX(1)' }], { at: T.line, dur: short ? 200 : 440, ease: E.open })
  // The ring comes from the left. The one that can be stretched (in the figure) takes its place later, at the
  // gate: a part of an SVG is switched on by the page itself, and until the gate the page may be busy with the room.
  wipe(tl, first, 'left', { at: T.ring, dur: short ? 220 : 430, ease: E.move })
  cut(tl, first, T.gate, false)
  cut(tl, ring, T.gate)
  if (!short) {
    tl.add(left.querySelector('.g-mark .bt-mark'), [{ transform: 'translateY(108%)' }, { transform: 'none' }], { at: 600, dur: 360, ease: E.arrive })
    left.querySelectorAll('.g-name i').forEach((c, i) => tl.add(c, [{ transform: 'translateY(108%)' }, { transform: 'none' }], { at: 640 + i * 13, dur: 420, ease: E.arrive }))
    right.querySelectorAll('.g-time i').forEach((c, i) => tl.add(c, [{ transform: 'translateY(108%)' }, { transform: 'none' }], { at: 780 + i * 30, dur: 400, ease: E.arrive }))
    // the six entries come up from the middle outwards
    ;[2, 3, 1, 4, 0, 5].forEach((n, i) => { const img = icons.children[n]; if (img) tl.add(img, [{ transform: 'translateY(22px) scale(.4)', opacity: 0 }, { opacity: 1, offset: .3 }, { transform: 'none', opacity: 1 }], { at: 960 + i * 42, dur: 340, ease: E.pop }) })
  }

  // ---------------------------------------------------------------- world: the porthole opens only when there is something to see
  const G = T.gate
  tl.gate(G, ready, { onWait(on) { fig.classList.toggle('is-waiting', on) } })
  const [top, bottom] = lid.children
  tl.add(top, [{ transform: 'none' }, { transform: 'translateY(-101%)' }], { at: G, dur: 340, ease: E.arrive })
  tl.add(bottom, [{ transform: 'none' }, { transform: 'translateY(101%)' }], { at: G, dur: 340, ease: E.arrive })
  if (!short) shown(tl, hint, 520, G + 200, { rise: 200, fall: 150, to: .8 })
  fig.querySelectorAll('.g-ghost').forEach((p, i) => tl.add(p, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { at: G + 60 + i * 40, dur: 380, ease: E.draw }))

  // ---------------------------------------------------------------- lobby: everything goes to its place
  const I = G + (short ? 300 : 480)
  const far = Math.hypot(Math.max(CX, W - CX), Math.max(HY, H - HY)) + 4
  tl.add(veil, [{ '--g-r': R + 'px' }, { '--g-r': far.toFixed(0) + 'px' }], { at: I, dur: 850, ease: E.open })
  if (short) fadeOut(tl, horizon, I + 80, 300); else shown(tl, horizon, 80, I + 80, { fall: 300 })
  fig.querySelectorAll('.g-ghost').forEach((p) => fadeOut(tl, p, I + 500, 400))
  // the ring: up onto the ring light where the room has one, otherwise out with the porthole's edge
  const to = art ? art.ringBox : { cx: CX, cy: HY, rx: far, ry: far }
  tl.add(ring, [{ transform: 'none' }, { transform: `translate(${(to.cx - CX).toFixed(1)}px, ${(to.cy - HY).toFixed(1)}px) scale(${(to.rx / R).toFixed(4)}, ${(to.ry / R).toFixed(4)})` }], { at: I, dur: art ? 720 : 850, ease: art ? E.move : E.open })
  fadeOut(tl, ring, I + (art ? 740 : 300), art ? 260 : 400)

  const S = I + 140
  tl.cue(S, show)
  frameIn(tl, ui, H, S)
  if (!short) {
    for (const sub of el.querySelectorAll('.g-sub')) shown(tl, sub, 930, I)
    // the name and the hour travel to the title bar and are swapped for the bar's own the moment they land
    const land = I + 680
    if (ui.mark) { fly(tl, left.querySelector('.g-mark'), ui.mark, { at: I + 60, dur: 620, anchor: 'center' }); swapIn(tl, document.getElementById('mark'), land) }
    if (ui.name) { fly(tl, left.querySelector('.g-name'), ui.name, { at: I + 60, dur: 620, scale: ui.nameSize / parseFloat(getComputedStyle(left.querySelector('.g-name')).fontSize) }); swapIn(tl, document.querySelector('.bar-name'), land) }
    if (ui.time && !phone) { fly(tl, right.querySelector('.g-time'), ui.time, { at: I + 110, dur: 570, scale: ui.timeSize / parseFloat(getComputedStyle(right.querySelector('.g-time')).fontSize) }); swapIn(tl, document.getElementById('barTime'), land) }
    for (const part of el.querySelectorAll('.g-fly')) cut(tl, part, land, false)
    // the entries settle into the dock as its slab comes up under them
    tl.add(icons, [{ transform: 'none' }, { transform: `translateY(${lift}px)` }], { at: S, dur: 440, ease: E.arrive })
    cut(tl, icons, S + 440, false)
    for (const img of document.querySelectorAll('#dock .dk-art img')) swapIn(tl, img, S + 440)
  }
  tl.hold(I + 1010)
}
